"""Phase 1 Core Skills, part 1: enum values (own transaction).

PostgreSQL cannot use an enum value in the same transaction that adds it, so the new values
are added here and used by 0009.
- completion_mode += 'automated_validation'  (Phase 1 completed by server-side PDF validation)
- phase_review_action += 'auto_approved'
- new type pdf_submission_status

Downgrade: PostgreSQL cannot remove enum values; the two added values are left in place
(harmless and unused once 0009 is downgraded). The new type is dropped.

Revision ID: 0008_phase1_core_enums
Revises: 0007_phase1_discovery
Create Date: 2026-11-21
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0008_phase1_core_enums"
down_revision: str | None = "0007_phase1_discovery"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TYPE completion_mode ADD VALUE IF NOT EXISTS 'automated_validation'")
    op.execute("ALTER TYPE phase_review_action ADD VALUE IF NOT EXISTS 'auto_approved'")
    op.execute(
        "CREATE TYPE pdf_submission_status AS ENUM ('under_validation', 'rejected', 'approved')"
    )


def downgrade() -> None:
    op.execute("DROP TYPE pdf_submission_status")
