"""Application settings, loaded from environment variables and the repository-root `.env`.

- The `.env` file is located by absolute path (repository root), so it is found regardless
  of the working directory (backend/, repo root, IDE, test runner). Real environment variables
  always take precedence over the file. In staging/production there is no `.env`; values come
  from Secret Manager via environment variables.
- Secrets are `SecretStr`: they never appear in logs, reprs or error messages. Database URLs
  are built as SQLAlchemy `URL` objects, whose string form masks the password.
- Only the keys declared here are read. Unrelated keys in `.env` (e.g. the local PostgreSQL
  superuser password used by Docker) are ignored and never loaded into the application.
"""

import logging
from enum import StrEnum
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL

MIN_JWT_KEY_BYTES = 32

_log = logging.getLogger(__name__)

# PHASE_ACCESS_POLICY values. "all_open" is accepted as another name for "open".
_PHASE_ACCESS_ALIASES = {"sequential": "sequential", "open": "open", "all_open": "open"}

# backend/app/core/config.py -> parents[3] is the repository root.
REPO_ROOT = Path(__file__).resolve().parents[3]
ROOT_ENV_FILE = REPO_ROOT / ".env"


class Environment(StrEnum):
    LOCAL = "local"
    TEST = "test"
    STAGING = "staging"
    PRODUCTION = "production"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ROOT_ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
        # A start-up error must never echo the raw settings (passwords and keys) into logs.
        hide_input_in_errors=True,
    )

    environment: Environment = Environment.LOCAL
    app_name: str = "Technetics Career Platform API"
    api_prefix: str = "/api/v1"
    log_level: str = "INFO"
    log_json: bool = True
    # Browser origins allowed to call the API (the Next.js frontend). JSON list in env,
    # e.g. ALLOWED_ORIGINS='["https://app.example"]'.
    allowed_origins: list[str] = Field(default_factory=lambda: ["http://localhost:3000"])

    # --- Database ---------------------------------------------------------------------------
    # Two least-privilege roles: the app role (DML only) for runtime, the migrator role
    # (schema owner) for Alembic. The PostgreSQL superuser is never used by the application.
    db_host: str = "127.0.0.1"
    db_port: int = Field(default=5432, ge=1, le=65535)
    db_name: str = "technetics"
    db_test_name: str = "technetics_test"
    db_app_user: str = "technetics_app"
    db_app_password: SecretStr | None = None
    db_migrator_user: str = "technetics_migrator"
    db_migrator_password: SecretStr | None = None
    db_pool_size: int = Field(default=5, ge=1, le=50)

    # --- Authentication -------------------------------------------------------------------
    # Signing keys by key ID (kid), JSON object in env: JWT_SIGNING_KEYS='{"k1": "..."}'.
    # Several keys may be present during rotation; only `jwt_active_kid` signs new tokens.
    jwt_signing_keys: dict[str, SecretStr] = Field(default_factory=dict)
    jwt_active_kid: str = ""
    access_token_ttl_seconds: int = Field(default=15 * 60, ge=60, le=60 * 60)
    refresh_token_ttl_seconds: int = Field(default=14 * 24 * 3600, ge=3600, le=30 * 24 * 3600)

    # --- AI (server-side only; never sent to the frontend) --------------------------------
    anthropic_api_key: SecretStr | None = None

    # --- Email & links ------------------------------------------------------------------
    # "smtp" (local Mailpit / any SMTP relay) or "memory" (tests: messages kept in-process).
    email_provider: str = Field(default="smtp", pattern="^(smtp|memory)$")
    smtp_host: str = "127.0.0.1"
    smtp_port: int = 1025
    smtp_username: str | None = None
    smtp_password: SecretStr | None = None
    smtp_use_tls: bool = False
    email_from: str = "Technetics Careers <no-reply@technetics.invalid>"
    # Base URL of the web app, used to build links in emails (password reset, guardian
    # consent, invitations).
    public_app_url: str = "http://localhost:3000"

    # --- File storage -----------------------------------------------------------------------
    # Local disk for development (gitignored). Paths below it are always server-generated.
    upload_dir: Path = REPO_ROOT / "storage" / "uploads"
    # Seconds allowed for the deterministic PDF validator before the attempt is rejected.
    pdf_validation_timeout_seconds: int = Field(default=90, ge=5, le=600)

    # --- Admission ----------------------------------------------------------------------------
    # "automatic": completing the required profile admits the student and opens Phase 1 at once
    # (no staff decision, no mentor; see app/services/admission.py). "manual": the student waits
    # for an admin's admission decision (POST /admin/students/{id}/admission). Account status,
    # guardian consent for minors and every API permission apply in both modes.
    admission_mode: Literal["automatic", "manual"] = "automatic"

    # --- Development only -------------------------------------------------------------------
    # LOCAL DEVELOPMENT ONLY. Register, login and forgot-password accept any
    # address containing one "@" (reserved domains such as .test included), and every
    # password-setting route (register, reset, change, accept invitation) accepts any non-empty
    # password: the password policy is skipped. Hashing, sessions, CSRF and
    # permissions are unchanged. Refused at start-up outside local/test.
    dev_relaxed_auth: bool = False
    # Which phases an admitted student may open (doc phase-2-implementation-plan.md §3).
    # "sequential" (the default): only unlocked phases (status != locked). "open" (alias
    # "all_open"): all four phases. Fail-safe rules: a missing or unrecognised value means
    # sequential; "open" also falls back to sequential unless ENVIRONMENT is set explicitly;
    # production refuses to start with "open" unless PHASE_ACCESS_ALLOW_OPEN_IN_PRODUCTION=true
    # acknowledges it (a deliberate, temporary owner decision, with no expiry: it stays until the
    # policy is set back to sequential). The policy never changes phase status, completion logic
    # or data, and never relaxes authentication, ownership or role checks.
    phase_access_policy: Literal["sequential", "open"] = "sequential"
    phase_access_allow_open_in_production: bool = False

    @field_validator("phase_access_policy", mode="before")
    @classmethod
    def _normalise_phase_access_policy(cls, value: Any) -> str:
        key = value.strip().lower() if isinstance(value, str) else None
        if key in _PHASE_ACCESS_ALIASES:
            return _PHASE_ACCESS_ALIASES[key]
        _log.warning("PHASE_ACCESS_POLICY is not recognised; using sequential phase access")
        return "sequential"

    @model_validator(mode="after")
    def _forbid_dev_flags_outside_local(self) -> "Settings":
        local = self.environment in (Environment.LOCAL, Environment.TEST)
        if self.dev_relaxed_auth and not local:
            raise ValueError("DEV_RELAXED_AUTH is only allowed when ENVIRONMENT is local or test")
        if (
            self.phase_access_policy == "open"
            and self.environment is Environment.PRODUCTION
            and not self.phase_access_allow_open_in_production
        ):
            raise ValueError(
                "PHASE_ACCESS_POLICY=open in production also needs "
                "PHASE_ACCESS_ALLOW_OPEN_IN_PRODUCTION=true (otherwise phases stay sequential)"
            )
        if self.phase_access_policy == "open" and "environment" not in self.model_fields_set:
            # ENVIRONMENT defaults to local, so an unset value cannot tell staging from
            # production: keep the safe sequential policy.
            _log.warning("PHASE_ACCESS_POLICY=open ignored (ENVIRONMENT not set); using sequential")
            self.phase_access_policy = "sequential"
        return self

    @property
    def dev_relaxed_auth_enabled(self) -> bool:
        return self.dev_relaxed_auth and self.environment in (Environment.LOCAL, Environment.TEST)

    @model_validator(mode="after")
    def _validate_jwt_keys(self) -> "Settings":
        if self.jwt_signing_keys:
            if self.jwt_active_kid not in self.jwt_signing_keys:
                raise ValueError("jwt_active_kid must name one of jwt_signing_keys")
            for kid, key in self.jwt_signing_keys.items():
                if len(key.get_secret_value().encode()) < MIN_JWT_KEY_BYTES:
                    raise ValueError(f"JWT key {kid!r} must be at least {MIN_JWT_KEY_BYTES} bytes")
        elif self.environment in (Environment.STAGING, Environment.PRODUCTION):
            raise ValueError("JWT signing keys are required outside local/test environments")
        return self

    @property
    def is_production_like(self) -> bool:
        return self.environment in (Environment.STAGING, Environment.PRODUCTION)

    def _url(self, user: str, password: SecretStr | None, database: str | None) -> URL:
        if password is None:
            raise RuntimeError(f"Database password for {user!r} is not configured")
        return URL.create(
            "postgresql+asyncpg",
            username=user,
            password=password.get_secret_value(),
            host=self.db_host,
            port=self.db_port,
            database=database or self.db_name,
        )

    def app_database_url(self, database: str | None = None) -> URL:
        """Runtime connection (technetics_app: DML only)."""
        return self._url(self.db_app_user, self.db_app_password, database)

    def migrator_database_url(self, database: str | None = None) -> URL:
        """Migration connection (technetics_migrator: schema owner)."""
        return self._url(self.db_migrator_user, self.db_migrator_password, database)


@lru_cache
def get_settings() -> Settings:
    return Settings()
