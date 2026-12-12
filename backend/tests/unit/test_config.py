"""Settings: root .env discovery, secret masking, DB URL construction. No secrets are printed."""

import os
from pathlib import Path

import pytest

from app.core.config import REPO_ROOT, ROOT_ENV_FILE, Settings


def test_root_env_path_is_repository_root() -> None:
    assert (REPO_ROOT / "backend" / "pyproject.toml").is_file()
    assert (REPO_ROOT / "documentation").is_dir()
    assert ROOT_ENV_FILE == REPO_ROOT / ".env"


@pytest.mark.skipif(not ROOT_ENV_FILE.is_file(), reason="root .env not present")
def test_root_env_loads_from_any_working_directory(tmp_path: Path) -> None:
    cwd = os.getcwd()
    try:
        os.chdir(tmp_path)  # a directory with no .env of its own
        s = Settings()
    finally:
        os.chdir(cwd)
    assert s.db_app_password is not None
    assert s.db_migrator_password is not None
    assert s.jwt_signing_keys


@pytest.mark.skipif(not ROOT_ENV_FILE.is_file(), reason="root .env not present")
def test_superuser_password_is_never_loaded() -> None:
    s = Settings()
    dumped = s.model_dump()
    assert not any("superuser" in k.lower() for k in dumped)
    assert "postgres_superuser_password" not in dumped


def test_database_urls_mask_passwords_and_use_least_privilege_roles() -> None:
    s = Settings(
        _env_file=None,
        db_app_password="app-secret-value-123",  # type: ignore[arg-type]
        db_migrator_password="migrator-secret-456",  # type: ignore[arg-type]
    )
    app_url, mig_url = s.app_database_url(), s.migrator_database_url("technetics_test")
    assert app_url.username == "technetics_app"
    assert mig_url.username == "technetics_migrator"
    assert mig_url.database == "technetics_test"
    assert app_url.drivername == "postgresql+asyncpg"
    for url in (app_url, mig_url):
        rendered = str(url)
        assert "secret" not in rendered and "***" in rendered
    assert "app-secret-value-123" not in repr(s)


def test_missing_password_fails_clearly() -> None:
    s = Settings(_env_file=None)
    with pytest.raises(RuntimeError, match="not configured"):
        s.app_database_url()


def test_environment_variables_override_env_file(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DB_NAME", "from_env_var")
    assert Settings().db_name == "from_env_var"
