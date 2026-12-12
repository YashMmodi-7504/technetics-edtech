"""Integration-test fixtures: real PostgreSQL (technetics_test), no mocks.

- The test database is migrated to head once per session (downgrade base → upgrade head),
  using the migrator role exactly as production would.
- Integrity tests connect as the **app role** (technetics_app) so grants are exercised for
  real. Each test runs inside a transaction that is rolled back, leaving no data behind.
- Engines use NullPool: migration tests recreate enum types, and pooled asyncpg
  connections would otherwise hold stale type caches.
- If the database is unreachable or not configured, these tests are skipped with a reason
  (they are never silently replaced by mocks).
"""

import asyncio
import socket
import uuid
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from datetime import date
from typing import Any

import pytest
from alembic.config import Config
from sqlalchemy import pool, text
from sqlalchemy.engine import URL
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine, create_async_engine

from alembic import command
from app.core.config import REPO_ROOT, Settings

pytestmark = pytest.mark.db


def _db_settings() -> Settings | None:
    s = Settings()
    if s.db_app_password is None or s.db_migrator_password is None:
        return None
    try:
        with socket.create_connection((s.db_host, s.db_port), timeout=3):
            pass
    except OSError:
        return None
    return s


_SETTINGS = _db_settings()


def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    if _SETTINGS is None:
        skip = pytest.mark.skip(reason="PostgreSQL test database not reachable/configured")
        for item in items:
            if "integration" in str(item.fspath):
                item.add_marker(skip)


@pytest.fixture(scope="session")
def anyio_backend() -> str:
    return "asyncio"


@pytest.fixture(scope="session")
def db_settings() -> Settings:
    assert _SETTINGS is not None
    return _SETTINGS


@pytest.fixture(scope="session")
def migrator_url(db_settings: Settings) -> URL:
    return db_settings.migrator_database_url(db_settings.db_test_name)


@pytest.fixture(scope="session")
def app_url(db_settings: Settings) -> URL:
    return db_settings.app_database_url(db_settings.db_test_name)


def make_alembic_config(url: URL) -> Config:
    cfg = Config(str(REPO_ROOT / "backend" / "alembic.ini"))
    cfg.attributes["database_url"] = url
    cfg.attributes["configure_logger"] = False
    return cfg


@pytest.fixture(scope="session")
def alembic_cfg(migrator_url: URL) -> Config:
    return make_alembic_config(migrator_url)


@pytest.fixture(scope="session", autouse=True)
def migrated_test_db(alembic_cfg: Config) -> Iterator[None]:
    """Start every session from a clean, fully migrated test database."""
    if _SETTINGS is None:
        yield
        return
    command.downgrade(alembic_cfg, "base")
    command.upgrade(alembic_cfg, "head")
    yield


def run_async(coro: Any) -> Any:
    return asyncio.run(coro)


@pytest.fixture
async def app_conn(app_url: URL) -> AsyncIterator[AsyncConnection]:
    """Connection as technetics_app inside a transaction that is always rolled back."""
    engine: AsyncEngine = create_async_engine(app_url, poolclass=pool.NullPool)
    try:
        async with engine.connect() as conn:
            trans = await conn.begin()
            try:
                yield conn
            finally:
                await trans.rollback()
    finally:
        await engine.dispose()


@pytest.fixture
async def migrator_conn(migrator_url: URL) -> AsyncIterator[AsyncConnection]:
    """Connection as the schema owner (to prove triggers bind even the owner). Rolled back."""
    engine: AsyncEngine = create_async_engine(migrator_url, poolclass=pool.NullPool)
    try:
        async with engine.connect() as conn:
            trans = await conn.begin()
            try:
                yield conn
            finally:
                await trans.rollback()
    finally:
        await engine.dispose()


def _sqlstate(exc: DBAPIError) -> str | None:
    orig = exc.orig
    return getattr(orig, "sqlstate", None) or getattr(orig, "pgcode", None)


@asynccontextmanager
async def expect_db_error(conn: AsyncConnection, sqlstate: str) -> AsyncIterator[None]:
    """Run the block in a savepoint and assert it fails with the given SQLSTATE."""
    savepoint = await conn.begin_nested()
    try:
        yield
    except DBAPIError as exc:
        await savepoint.rollback()
        actual = _sqlstate(exc)
        assert actual == sqlstate, f"expected SQLSTATE {sqlstate}, got {actual}: {exc.orig}"
        return
    await savepoint.rollback()
    raise AssertionError(f"expected SQLSTATE {sqlstate}, but the statement succeeded")


# SQLSTATE codes used by the tests.
FK_VIOLATION = "23503"
UNIQUE_VIOLATION = "23505"
CHECK_VIOLATION = "23514"
INSUFFICIENT_PRIVILEGE = "42501"


# --- data builders (plain SQL, as the app role) ---------------------------------------------


async def create_user(conn: AsyncConnection, role: str, **kw: Any) -> uuid.UUID:
    uid = uuid.uuid4()
    await conn.execute(
        text(
            "INSERT INTO users (id, email, role, full_name, created_via, status) "
            "VALUES (:id, :email, CAST(:role AS user_role), :name, 'admin_created', 'active')"
        ),
        {
            "id": uid,
            "email": f"{uid.hex[:12]}@example.test",
            "role": role,
            "name": kw.get("name", "[SYNTHETIC] User"),
        },
    )
    return uid


async def create_student(conn: AsyncConnection, dob: str = "2000-01-01") -> uuid.UUID:
    uid = await create_user(conn, "student")
    await conn.execute(
        text("INSERT INTO student_profiles (user_id, date_of_birth) VALUES (:id, :dob)"),
        {"id": uid, "dob": date.fromisoformat(dob)},  # asyncpg requires real date objects
    )
    return uid


async def create_mentor(conn: AsyncConnection) -> uuid.UUID:
    uid = await create_user(conn, "mentor")
    await conn.execute(text("INSERT INTO mentor_profiles (user_id) VALUES (:id)"), {"id": uid})
    return uid


async def create_enrolment(
    conn: AsyncConnection,
    student_id: uuid.UUID,
    status: str = "applied",
    decided_by: uuid.UUID | None = None,
) -> uuid.UUID:
    eid = uuid.uuid4()
    await conn.execute(
        text(
            "INSERT INTO enrolments (id, student_id, status, decided_by, decided_at) "
            "VALUES (:id, :sid, CAST(:status AS enrolment_status), :by, "
            "CASE WHEN CAST(:by AS uuid) IS NULL THEN NULL ELSE now() END)"
        ),
        {"id": eid, "sid": student_id, "status": status, "by": decided_by},
    )
    return eid


async def set_phase_engine(conn: AsyncConnection, on: bool) -> None:
    await conn.execute(
        text("SELECT set_config('app.phase_engine', :v, true)"), {"v": "on" if on else ""}
    )
