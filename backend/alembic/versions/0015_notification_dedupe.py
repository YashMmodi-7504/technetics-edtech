"""Student notifications: event de-duplication key.

Revision ID: 0015_notification_dedupe
Revises: 0014_phase2_completion

The `notifications` table already exists (0005). This adds one nullable column, `dedupe_key`,
and a partial unique index on (user_id, dedupe_key), so a retried request can never create a
second notification for the same business event. Existing rows are untouched (the column is
NULL for them). Downgrade drops the index and the column only.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0015_notification_dedupe"
down_revision: str | None = "0014_phase2_completion"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("notifications", sa.Column("dedupe_key", sa.String(160), nullable=True))
    op.create_index(
        "uq_notifications_user_dedupe",
        "notifications",
        ["user_id", "dedupe_key"],
        unique=True,
        postgresql_where=sa.text("dedupe_key IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_notifications_user_dedupe", table_name="notifications")
    op.drop_column("notifications", "dedupe_key")
