"""M1 0006: reference data — global phase settings and bounded system settings.

Real configuration only (no fabricated business data):
- Four global phase_settings rows with duration_days = NULL (no deadline until an admin sets
  one; decision 11 — no universal fixed duration) and the soft deadline policy.
- system_settings keys with JSON Schema bounds. `registration.minimum_age` is 16, bounded
  16-21 (2026-11-21 decision). `legal.guardian_consent_method_approved` is false: production
  launch is blocked until Technetics' legal review sets it.

Downgrade removes exactly these rows.

Revision ID: 0006_reference_data
Revises: 0005_system
Create Date: 2026-11-21
"""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0006_reference_data"
down_revision: str | None = "0005_system"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SETTINGS: list[dict[str, Any]] = [
    {
        "key": "registration.self_signup_enabled",
        "value": True,
        "value_schema": {"type": "boolean"},
        "description": "Allow students to register themselves (decision 9).",
    },
    {
        "key": "registration.minimum_age",
        "value": 16,
        "value_schema": {"type": "integer", "minimum": 16, "maximum": 21},
        "description": "Minimum age to register. Protected: super admin only. Lowering below "
        "16 requires a code change and legal review.",
    },
    {
        "key": "legal.guardian_consent_method_approved",
        "value": False,
        "value_schema": {"type": "boolean"},
        "description": "Pre-launch gate: set true only after Technetics' legal review confirms "
        "the guardian-consent verification method. Production launch is blocked while false.",
    },
    {
        "key": "auth.lockout_threshold",
        "value": 5,
        "value_schema": {"type": "integer", "minimum": 3, "maximum": 10},
        "description": "Failed logins before the account is temporarily locked.",
    },
    {
        "key": "auth.lockout_minutes",
        "value": 15,
        "value_schema": {"type": "integer", "minimum": 5, "maximum": 1440},
        "description": "Lock duration after too many failed logins.",
    },
    {
        "key": "guardian_consent.link_expiry_days",
        "value": 7,
        "value_schema": {"type": "integer", "minimum": 1, "maximum": 30},
        "description": "Validity of the guardian consent link.",
    },
    {
        "key": "files.max_upload_mb",
        "value": 25,
        "value_schema": {"type": "integer", "minimum": 1, "maximum": 200},
        "description": "Maximum upload size (used from Milestone 3).",
    },
]

_settings = sa.table(
    "system_settings",
    sa.column("key", sa.String),
    sa.column("value", postgresql.JSONB),
    sa.column("value_schema", postgresql.JSONB),
    sa.column("description", sa.Text),
)
_phase_settings = sa.table(
    "phase_settings",
    sa.column("phase_number", sa.SmallInteger),
    sa.column("duration_days", sa.SmallInteger),
    sa.column("career_role_id", sa.UUID),
)


def upgrade() -> None:
    op.bulk_insert(
        _phase_settings, [{"phase_number": n, "duration_days": None} for n in (1, 2, 3, 4)]
    )
    op.bulk_insert(_settings, SETTINGS)


def downgrade() -> None:
    op.execute(_settings.delete().where(_settings.c.key.in_([s["key"] for s in SETTINGS])))
    op.execute(
        _phase_settings.delete().where(
            _phase_settings.c.career_role_id.is_(None),
            _phase_settings.c.phase_number.in_([1, 2, 3, 4]),
        )
    )
