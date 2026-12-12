"""M1 0005: system — notifications, background_jobs, email_deliveries, audit_logs,
system_settings.

audit_logs is append-only: INSERT/SELECT for the app role, and a trigger blocks UPDATE/DELETE
for everyone (including the table owner). system_settings rows are seeded by 0006; the app
role may read and update them, never insert or delete.

Revision ID: 0005_system
Revises: 0004_phase_framework
Create Date: 2026-11-21
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0005_system"
down_revision: str | None = "0004_phase_framework"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = "technetics_app"


def _enum(name: str) -> postgresql.ENUM:
    return postgresql.ENUM(name=name, create_type=False)


def _uuid_pk() -> sa.Column:  # type: ignore[type-arg]
    return sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False)


def _ts(name: str) -> sa.Column:  # type: ignore[type-arg]
    return sa.Column(
        name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
    )


def _jsonb() -> postgresql.JSONB:
    return postgresql.JSONB(astext_type=sa.Text())


def upgrade() -> None:
    op.create_table(
        "notifications",
        _uuid_pk(),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("type", sa.String(60), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("body", sa.String(1000), nullable=True),
        sa.Column("link_path", sa.String(300), nullable=True),
        sa.Column("data", _jsonb(), server_default=sa.text("'{}'::jsonb"), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        _ts("created_at"),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name="fk_notifications_user_id_users", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_notifications"),
    )
    op.create_index(
        "ix_notifications_user_created", "notifications", ["user_id", sa.text("created_at DESC")]
    )
    op.create_index(
        "ix_notifications_user_unread",
        "notifications",
        ["user_id"],
        postgresql_where=sa.text("read_at IS NULL"),
    )

    op.create_table(
        "background_jobs",
        _uuid_pk(),
        sa.Column("kind", sa.String(60), nullable=False),
        sa.Column("payload", _jsonb(), server_default=sa.text("'{}'::jsonb"), nullable=False),
        sa.Column("status", _enum("job_status"), server_default="queued", nullable=False),
        sa.Column("priority", sa.SmallInteger(), server_default="5", nullable=False),
        sa.Column("attempts", sa.SmallInteger(), server_default="0", nullable=False),
        sa.Column("max_attempts", sa.SmallInteger(), server_default="5", nullable=False),
        _ts("run_after"),
        sa.Column("lease_expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("locked_by", sa.String(100), nullable=True),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("last_error_class", sa.String(40), nullable=True),
        sa.Column("dedupe_key", sa.String(200), nullable=True),
        sa.Column("correlation_id", sa.String(64), nullable=True),
        sa.Column("created_by", sa.UUID(), nullable=True),
        _ts("created_at"),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "attempts >= 0 AND max_attempts >= 1", name=op.f("ck_background_jobs_attempts_range")
        ),
        sa.CheckConstraint(
            "jsonb_typeof(payload) = 'object'", name=op.f("ck_background_jobs_payload_is_object")
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_background_jobs_created_by_users"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_background_jobs"),
    )
    op.create_index(
        "ix_background_jobs_queued",
        "background_jobs",
        ["priority", "run_after"],
        postgresql_where=sa.text("status = 'queued'"),
    )
    op.create_index(
        "ix_background_jobs_running_lease",
        "background_jobs",
        ["lease_expires_at"],
        postgresql_where=sa.text("status = 'running'"),
    )
    op.create_index(
        "uq_background_jobs_kind_dedupe_open",
        "background_jobs",
        ["kind", "dedupe_key"],
        unique=True,
        postgresql_where=sa.text("dedupe_key IS NOT NULL AND status IN ('queued', 'running')"),
    )
    op.create_index(
        "ix_background_jobs_kind_status_finished",
        "background_jobs",
        ["kind", "status", "finished_at"],
    )

    op.create_table(
        "email_deliveries",
        _uuid_pk(),
        sa.Column("user_id", sa.UUID(), nullable=True),
        sa.Column("template", sa.String(60), nullable=False),
        sa.Column("recipient_hash", sa.String(64), nullable=False),
        sa.Column("provider", sa.String(30), nullable=False),
        sa.Column("provider_message_id", sa.String(200), nullable=True),
        sa.Column("status", _enum("email_status"), nullable=False),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("job_id", sa.UUID(), nullable=True),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        _ts("created_at"),
        sa.CheckConstraint(
            "length(recipient_hash) = 64", name=op.f("ck_email_deliveries_recipient_hash_length")
        ),
        sa.ForeignKeyConstraint(
            ["job_id"],
            ["background_jobs.id"],
            name="fk_email_deliveries_job_id_background_jobs",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name="fk_email_deliveries_user_id_users", ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_email_deliveries"),
    )
    op.create_index(
        "ix_email_deliveries_user_created",
        "email_deliveries",
        ["user_id", sa.text("created_at DESC")],
    )

    op.create_table(
        "audit_logs",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        _ts("occurred_at"),
        sa.Column("actor_id", sa.UUID(), nullable=True),
        sa.Column("actor_role", _enum("user_role"), nullable=True),
        sa.Column("action", sa.String(80), nullable=False),
        sa.Column("entity_type", sa.String(60), nullable=False),
        sa.Column("entity_id", sa.UUID(), nullable=True),
        sa.Column("before", _jsonb(), nullable=True),
        sa.Column("after", _jsonb(), nullable=True),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("request_id", sa.String(64), nullable=True),
        sa.Column("ip_address", postgresql.INET(), nullable=True),
        sa.Column("user_agent", sa.String(300), nullable=True),
        sa.ForeignKeyConstraint(["actor_id"], ["users.id"], name="fk_audit_logs_actor_id_users"),
        sa.PrimaryKeyConstraint("id", name="pk_audit_logs"),
    )
    op.create_index("ix_audit_logs_actor", "audit_logs", ["actor_id", "occurred_at"])
    op.create_index(
        "ix_audit_logs_entity", "audit_logs", ["entity_type", "entity_id", "occurred_at"]
    )
    op.create_index(
        "ix_audit_logs_occurred_brin", "audit_logs", ["occurred_at"], postgresql_using="brin"
    )
    op.execute(
        "CREATE TRIGGER trg_audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs "
        "FOR EACH ROW EXECUTE FUNCTION app_forbid_update_delete()"
    )

    op.create_table(
        "system_settings",
        sa.Column("key", sa.String(100), nullable=False),
        sa.Column("value", _jsonb(), nullable=False),
        sa.Column("value_schema", _jsonb(), nullable=False),
        sa.Column("is_sensitive", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("updated_by", sa.UUID(), nullable=True),
        _ts("updated_at"),
        sa.ForeignKeyConstraint(
            ["updated_by"], ["users.id"], name="fk_system_settings_updated_by_users"
        ),
        sa.PrimaryKeyConstraint("key", name="pk_system_settings"),
    )

    op.execute(
        f"GRANT SELECT, INSERT, UPDATE, DELETE ON notifications, background_jobs TO {APP_ROLE}"
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE ON email_deliveries TO {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT ON audit_logs TO {APP_ROLE}")
    op.execute(f"GRANT SELECT, UPDATE ON system_settings TO {APP_ROLE}")


def downgrade() -> None:
    op.drop_table("system_settings")
    op.drop_table("audit_logs")
    op.drop_table("email_deliveries")
    op.drop_table("background_jobs")
    op.drop_table("notifications")
