"""API test fixtures: the real app against the real test database (no mocks).

Each test starts from a clean database (data truncated, schema and reference data kept).
Emails go to an in-memory sender; the real worker code processes the queue (`drain_jobs`).
"""

import asyncio
import re
import uuid
from collections.abc import Iterator
from datetime import date, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import pool, text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import Environment, Settings
from app.core.security import hash_password
from app.db.session import create_engine, create_sessionmaker
from app.integrations.email import MemoryEmailSender
from app.main import create_app
from app.workers.runner import build_handlers, run_once

# Reuse the session-scoped DB fixtures (settings, migration to head) from the integration suite.
from tests.integration.conftest import (  # noqa: F401
    _SETTINGS,
    alembic_cfg,
    anyio_backend,
    app_url,
    db_settings,
    migrated_test_db,
    migrator_url,
)

pytestmark = pytest.mark.db
PASSWORD = "Correct-Horse-42!"


def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    if _SETTINGS is None:
        skip = pytest.mark.skip(reason="PostgreSQL test database not reachable/configured")
        for item in items:
            if "tests\\api" in str(item.fspath) or "tests/api" in str(item.fspath):
                item.add_marker(skip)


@pytest.fixture(scope="session")
def api_settings(db_settings: Settings, tmp_path_factory: pytest.TempPathFactory) -> Settings:  # noqa: F811
    data = db_settings.model_dump()
    data.update(environment=Environment.TEST, db_name=db_settings.db_test_name,
                email_provider="memory", log_json=False,
                admission_mode="manual", dev_relaxed_auth=False, phase_access_policy="sequential",  # admin path; never inherit local .env switches
                upload_dir=tmp_path_factory.mktemp("uploads"))  # fmt: skip
    return Settings(_env_file=None, **data)


REFERENCE_TABLES = ("system_settings", "phase_settings", "phase_requirements", "research_sources")
SNAPSHOT_SCHEMA = "test_reference_snapshot"
_snapshot_taken: list[bool] = []


def _truncate(url: Any) -> None:
    """Remove all data, then restore the reference rows exactly as migrations created them.

    TRUNCATE ... CASCADE also empties reference tables (their updated_by columns reference
    users), so the reference rows are copied once per session into a test-only schema and
    restored verbatim after every truncate (JSON nulls, timestamps and ids preserved).
    """

    async def go() -> None:
        engine = create_async_engine(url, poolclass=pool.NullPool)
        try:
            async with engine.begin() as conn:
                if not _snapshot_taken:
                    # Rows are kept as composite-record text: no dependency on enum types, and
                    # casting back restores every value exactly (incl. JSON null vs SQL NULL).
                    await conn.execute(text(f"DROP SCHEMA IF EXISTS {SNAPSHOT_SCHEMA} CASCADE"))
                    await conn.execute(text(f"CREATE SCHEMA {SNAPSHOT_SCHEMA}"))
                    await conn.execute(
                        text(f"CREATE TABLE {SNAPSHOT_SCHEMA}.rows (tbl text, rec text)")
                    )
                    for t in REFERENCE_TABLES:
                        snap = f"INSERT INTO {SNAPSHOT_SCHEMA}.rows SELECT '{t}', r::text FROM public.{t} r"  # noqa: S608
                        await conn.execute(text(snap))
                    _snapshot_taken.append(True)
                tables = [
                    r[0]
                    for r in (
                        await conn.execute(
                            text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
                        )
                    ).all()
                ]
                victims = ", ".join(f"public.{t}" for t in tables if t != "alembic_version")
                await conn.execute(text(f"TRUNCATE {victims} RESTART IDENTITY CASCADE"))
                for t in REFERENCE_TABLES:
                    restore = (
                        f"INSERT INTO public.{t} SELECT (CAST(rec AS public.{t})).* "  # noqa: S608
                        f"FROM {SNAPSHOT_SCHEMA}.rows WHERE tbl = :t"
                    )
                    await conn.execute(text(restore), {"t": t})
        finally:
            await engine.dispose()

    asyncio.run(go())


def _drop_snapshot(url: Any) -> None:
    async def go() -> None:
        engine = create_async_engine(url, poolclass=pool.NullPool)
        try:
            async with engine.begin() as conn:
                await conn.execute(text(f"DROP SCHEMA IF EXISTS {SNAPSHOT_SCHEMA} CASCADE"))
        finally:
            await engine.dispose()

    asyncio.run(go())


@pytest.fixture(scope="session", autouse=True)
def _snapshot_cleanup(migrator_url: Any) -> Iterator[None]:  # noqa: F811
    yield
    if _snapshot_taken:
        _drop_snapshot(migrator_url)


@pytest.fixture
def clean_db(migrator_url: Any) -> None:  # noqa: F811
    _truncate(migrator_url)


@pytest.fixture
def outbox() -> MemoryEmailSender:
    return MemoryEmailSender()


@pytest.fixture
def client(api_settings: Settings, clean_db: None) -> Iterator[TestClient]:
    app = create_app(api_settings)
    with TestClient(app, raise_server_exceptions=True) as c:
        yield c


class Harness:
    """Helpers bound to one test: DB access, job draining, users, auth headers."""

    def __init__(self, settings: Settings, outbox: MemoryEmailSender) -> None:
        self.settings = settings
        self.outbox = outbox

    def run(self, coro: Any) -> Any:
        return asyncio.run(coro)

    async def _with_session(self, fn: Any) -> Any:
        engine = create_engine(self.settings)
        try:
            factory = create_sessionmaker(engine)
            async with factory() as session:
                result = await fn(session)
                await session.commit()
                return result
        finally:
            await engine.dispose()

    def sql_as_migrator(self, statement: str) -> None:
        """Test-only reference-data changes (the app role cannot write configuration tables).
        Reference tables are restored from the snapshot before every test."""

        async def go() -> None:
            url = self.settings.migrator_database_url(self.settings.db_name)
            engine = create_async_engine(url, poolclass=pool.NullPool)
            try:
                async with engine.begin() as conn:
                    await conn.execute(text(statement))
            finally:
                await engine.dispose()

        self.run(go())

    def sql(self, statement: str, params: dict[str, Any] | None = None) -> list[Any]:
        async def fn(session: Any) -> list[Any]:
            res = await session.execute(text(statement), params or {})
            return list(res.all()) if res.returns_rows else []

        return self.run(self._with_session(fn))  # type: ignore[no-any-return]

    def drain_jobs(self) -> int:
        async def go() -> int:
            engine = create_engine(self.settings)
            try:
                factory = create_sessionmaker(engine)
                handlers = build_handlers(self.outbox, self.settings)
                total = 0
                while (n := await run_once(factory, handlers, worker_id="test")) > 0:
                    total += n
                return total
            finally:
                await engine.dispose()

        return self.run(go())  # type: ignore[no-any-return]

    # How each emailed page receives its token, matching the frontend route that serves it:
    # `/guardian-consent/[token]` reads the path; reset-password and accept-invitation read `?token=`.
    PATH_TOKEN_PAGES = ("/guardian-consent",)

    def token_from_last_email(self, to: str, path: str) -> str:
        sep = "/" if path in self.PATH_TOKEN_PAGES else r"\?token="
        for msg in reversed(self.outbox.outbox):
            if msg.to.lower() == to.lower() and path in msg.body:
                match = re.search(re.escape(path) + sep + r"([A-Za-z0-9_\-]+)", msg.body)
                if match:
                    return match.group(1)
        raise AssertionError(f"no email to {to} containing {path}")

    def create_staff(
        self, role: str, email: str | None = None, name: str = "[SYNTHETIC] Staff"
    ) -> tuple[uuid.UUID, str]:
        uid, email = uuid.uuid4(), email or f"{role}-{uuid.uuid4().hex[:6]}@example.com"
        self.sql(
            "INSERT INTO users (id, email, password_hash, role, full_name, status, created_via, email_verified_at) "
            "VALUES (:id, :e, :h, CAST(:r AS user_role), :n, 'active', 'admin_created', now())",
            {"id": uid, "e": email, "h": hash_password(PASSWORD), "r": role, "n": name},
        )
        if role == "mentor":
            self.sql("INSERT INTO mentor_profiles (user_id) VALUES (:id)", {"id": uid})
        return uid, email


@pytest.fixture
def h(api_settings: Settings, outbox: MemoryEmailSender) -> Harness:
    return Harness(api_settings, outbox)


def csrf(client: TestClient) -> dict[str, str]:
    return {"X-CSRF-Token": client.cookies.get("csrf_token") or ""}


def login(client: TestClient, email: str, password: str = PASSWORD) -> dict[str, Any]:
    client.cookies.clear()
    r = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return r.json()  # type: ignore[no-any-return]


def dob_years_ago(years: int, days: int = 0) -> str:
    today = date.today()
    try:
        d = today.replace(year=today.year - years)
    except ValueError:
        d = today.replace(year=today.year - years, day=28)
    return (d - timedelta(days=days)).isoformat()


def register_payload(
    email: str, dob: str, guardian: dict[str, str] | None = None
) -> dict[str, Any]:
    body: dict[str, Any] = {
        "email": email, "password": PASSWORD, "full_name": "[SYNTHETIC] Student Example",
        "date_of_birth": dob, "consents": {"terms": True, "privacy": True, "ai_processing": True},
    }  # fmt: skip
    if guardian:
        body["guardian"] = guardian
    return body


def register_student(client: TestClient, h: Harness, email: str, dob: str | None = None,
                     guardian: dict[str, str] | None = None) -> str:  # fmt: skip
    """Register through the API (no email verification step) and return the account status:
    'active', or 'pending_guardian_consent' for a minor."""
    r = client.post(
        "/api/v1/auth/register", json=register_payload(email, dob or dob_years_ago(20), guardian)
    )
    assert r.status_code == 201, r.text
    return h.sql("SELECT status::text FROM users WHERE email = :e", {"e": email})[0][0]  # type: ignore[no-any-return]


def complete_onboarding(client: TestClient) -> None:
    r = client.patch("/api/v1/student/profile", headers=csrf(client), json={
        "institution_name_other": "[SYNTHETIC] Example College", "qualification": "btech",
        "specialization": "Computer Science", "passing_year": 2026, "preferred_sector": "private",
        "career_interests": ["data_analytics"],
    })  # fmt: skip
    assert r.status_code == 200, r.text
    r = client.post("/api/v1/student/onboarding/complete", headers=csrf(client))
    assert r.status_code == 200, r.text
