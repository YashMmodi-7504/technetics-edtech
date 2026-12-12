"""M1 0001: extensions, enum types, shared trigger function.

- Extensions (pgcrypto, citext, pg_trgm) are "trusted": the database owner (migrator) may
  create them. They are not dropped on downgrade (shared, may pre-exist from database init).
- All Milestone 1 enum types. Values are fixed here (not imported from app code) so this
  migration never changes after release.
- app_forbid_update_delete(): trigger function used to make tables append-only.

Revision ID: 0001_extensions_roles_enums
Revises:
Create Date: 2026-11-21
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0001_extensions_roles_enums"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ENUMS: dict[str, tuple[str, ...]] = {
    "user_role": ("super_admin", "admin", "mentor", "student"),
    "user_status": (
        "pending_verification",
        "pending_guardian_consent",
        "active",
        "invited",
        "suspended",
        "deactivated",
    ),
    "account_origin": ("self_registration", "admin_created", "invitation"),
    "auth_token_purpose": ("email_verification", "password_reset", "invitation"),
    "cohort_status": ("active", "archived"),
    "sector_preference": ("private", "government", "both"),
    "enrolment_status": ("applied", "admitted", "on_hold", "rejected", "completed", "withdrawn"),
    "guardian_consent_status": ("requested", "granted", "declined", "expired", "revoked"),
    "deadline_policy": ("soft", "hard"),
    "phase_status": ("locked", "in_progress", "pending_review", "changes_requested", "completed"),
    "completion_mode": ("approved", "admin_override"),
    "phase_review_action": (
        "initialized",
        "unlocked",
        "submitted",
        "approved",
        "changes_requested",
        "override_completed",
        "reopened",
    ),
    "email_status": ("queued", "sent", "failed", "bounced"),
    "job_status": ("queued", "running", "succeeded", "failed", "dead", "cancelled"),
}


def upgrade() -> None:
    for ext in ("pgcrypto", "citext", "pg_trgm"):
        op.execute(f"CREATE EXTENSION IF NOT EXISTS {ext}")

    for name, values in ENUMS.items():
        labels = ", ".join(f"'{v}'" for v in values)
        op.execute(f"CREATE TYPE {name} AS ENUM ({labels})")

    op.execute(
        """
        CREATE FUNCTION app_forbid_update_delete() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog AS $$
        BEGIN
            RAISE EXCEPTION '% is append-only: % is not permitted', TG_TABLE_NAME, TG_OP
                USING ERRCODE = 'insufficient_privilege';
        END
        $$
        """
    )


def downgrade() -> None:
    op.execute("DROP FUNCTION app_forbid_update_delete()")
    for name in reversed(ENUMS):
        op.execute(f"DROP TYPE {name}")
