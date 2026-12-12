"""Runtime DB layer against real PostgreSQL: readiness probe, app role, phase-engine flag."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.config import Environment, Settings
from app.db.session import create_engine, create_sessionmaker, enable_phase_engine
from app.main import create_app

pytestmark = pytest.mark.db


def _test_settings(db_settings: Settings, **overrides: object) -> Settings:
    data = db_settings.model_dump()
    data.update(environment=Environment.TEST, db_name=db_settings.db_test_name, **overrides)
    return Settings(_env_file=None, **data)


def test_readiness_reports_database_ok(db_settings: Settings) -> None:
    app = create_app(_test_settings(db_settings))
    with TestClient(app) as client:
        r = client.get("/api/v1/health/ready")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


def test_readiness_503_when_database_rejects_credentials(db_settings: Settings) -> None:
    app = create_app(_test_settings(db_settings, db_app_password="wrong-password-for-test"))
    with TestClient(app) as client:
        r = client.get("/api/v1/health/ready")
    assert r.status_code == 503
    assert r.json() == {"status": "unavailable"}  # no credential or host details leak
    assert "wrong-password" not in r.text


def test_readiness_ignores_unwritable_ssl_keylog_file(
    db_settings: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Antivirus software can point SSLKEYLOGFILE at a device that later rejects writes; asyncpg
    # would then fail every new connection with PermissionError (HTTP 500 on every DB route).
    monkeypatch.setenv("SSLKEYLOGFILE", str(tmp_path))  # a directory: opening it always fails
    app = create_app(_test_settings(db_settings))
    with TestClient(app) as client:
        r = client.get("/api/v1/health/ready")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


@pytest.mark.anyio
async def test_runtime_engine_uses_app_role_and_engine_flag_is_scoped(
    db_settings: Settings,
) -> None:
    settings = _test_settings(db_settings)
    engine = create_engine(settings)
    factory = create_sessionmaker(engine)
    try:
        async with factory() as session:
            assert (await session.execute(text("SELECT current_user"))).scalar() == "technetics_app"
            await enable_phase_engine(session)
            flag = text("SELECT current_setting('app.phase_engine', true)")
            assert (await session.execute(flag)).scalar() == "on"
            await session.rollback()  # end the transaction
            assert (await session.execute(flag)).scalar() in (None, "")
    finally:
        await engine.dispose()
