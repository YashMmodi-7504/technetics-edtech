"""M1 0004: phase framework — phase_settings, phase_requirements, student_phase_progress,
phase_reviews, plus the phase-engine status guard.

Guard: a trigger rejects INSERT, and any UPDATE that changes `status`, on
student_phase_progress unless the transaction has set `app.phase_engine = 'on'` (done only
by PhaseService via SET LOCAL). phase_reviews is append-only.

phase_settings.career_role_id gets its FK in Milestone 2 (career_roles does not exist yet).
phase_requirements is created empty; requirements and evaluators arrive in Milestone 2.

Revision ID: 0004_phase_framework
Revises: 0003_people_admission
Create Date: 2026-11-21
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0004_phase_framework"
down_revision: str | None = "0003_people_admission"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = "technetics_app"
PHASE_RANGE = "phase_number BETWEEN 1 AND 4"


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
        "phase_settings",
        _uuid_pk(),
        sa.Column("phase_number", sa.SmallInteger(), nullable=False),
        sa.Column("career_role_id", sa.UUID(), nullable=True),
        sa.Column("duration_days", sa.SmallInteger(), nullable=True),
        sa.Column(
            "deadline_policy", _enum("deadline_policy"), server_default="soft", nullable=False
        ),
        sa.Column("grace_days", sa.SmallInteger(), server_default="0", nullable=False),
        sa.Column("allow_early_completion", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("max_extension_days", sa.SmallInteger(), server_default="30", nullable=False),
        sa.Column("updated_by", sa.UUID(), nullable=True),
        _ts("updated_at"),
        _ts("created_at"),
        sa.CheckConstraint(PHASE_RANGE, name=op.f("ck_phase_settings_phase_number_range")),
        sa.CheckConstraint(
            "duration_days IS NULL OR duration_days BETWEEN 1 AND 730",
            name=op.f("ck_phase_settings_duration_range"),
        ),
        sa.CheckConstraint(
            "grace_days BETWEEN 0 AND 60", name=op.f("ck_phase_settings_grace_range")
        ),
        sa.CheckConstraint(
            "max_extension_days BETWEEN 0 AND 365",
            name=op.f("ck_phase_settings_max_extension_range"),
        ),
        sa.ForeignKeyConstraint(
            ["updated_by"], ["users.id"], name="fk_phase_settings_updated_by_users"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_phase_settings"),
    )
    op.create_index(
        "uq_phase_settings_global",
        "phase_settings",
        ["phase_number"],
        unique=True,
        postgresql_where=sa.text("career_role_id IS NULL"),
    )
    op.create_index(
        "uq_phase_settings_role",
        "phase_settings",
        ["phase_number", "career_role_id"],
        unique=True,
        postgresql_where=sa.text("career_role_id IS NOT NULL"),
    )

    op.create_table(
        "phase_requirements",
        _uuid_pk(),
        sa.Column("phase_number", sa.SmallInteger(), nullable=False),
        sa.Column("code", sa.String(60), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("evaluator", sa.String(60), nullable=False),
        sa.Column("params", _jsonb(), server_default=sa.text("'{}'::jsonb"), nullable=False),
        sa.Column("is_mandatory", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("weight", sa.Numeric(5, 2), server_default="1", nullable=False),
        sa.Column("sort_order", sa.SmallInteger(), server_default="0", nullable=False),
        sa.Column("is_system", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("updated_by", sa.UUID(), nullable=True),
        _ts("updated_at"),
        _ts("created_at"),
        sa.CheckConstraint(PHASE_RANGE, name=op.f("ck_phase_requirements_phase_number_range")),
        sa.CheckConstraint("weight > 0", name=op.f("ck_phase_requirements_weight_positive")),
        sa.CheckConstraint(
            "NOT is_system OR (is_active AND is_mandatory)",
            name=op.f("ck_phase_requirements_system_locked"),
        ),
        sa.ForeignKeyConstraint(
            ["updated_by"], ["users.id"], name="fk_phase_requirements_updated_by_users"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_phase_requirements"),
        sa.UniqueConstraint("phase_number", "code", name="uq_phase_requirements_phase_number_code"),
    )

    op.create_table(
        "student_phase_progress",
        _uuid_pk(),
        sa.Column("enrolment_id", sa.UUID(), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("phase_number", sa.SmallInteger(), nullable=False),
        sa.Column("status", _enum("phase_status"), nullable=False),
        sa.Column("completion_mode", _enum("completion_mode"), nullable=True),
        sa.Column("progress_pct", sa.Numeric(5, 2), server_default="0", nullable=False),
        sa.Column("unlocked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("settings_snapshot", _jsonb(), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_by", sa.UUID(), nullable=True),
        sa.Column("last_evaluated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("row_version", sa.Integer(), server_default="1", nullable=False),
        _ts("updated_at"),
        _ts("created_at"),
        sa.CheckConstraint(PHASE_RANGE, name=op.f("ck_student_phase_progress_phase_number_range")),
        sa.CheckConstraint(
            "progress_pct BETWEEN 0 AND 100", name=op.f("ck_student_phase_progress_progress_range")
        ),
        sa.CheckConstraint(
            "status <> 'completed' OR (completed_at IS NOT NULL "
            "AND completion_mode IS NOT NULL AND completed_by IS NOT NULL)",
            name=op.f("ck_student_phase_progress_completion_recorded"),
        ),
        sa.CheckConstraint(
            "status = 'locked' OR unlocked_at IS NOT NULL",
            name=op.f("ck_student_phase_progress_unlock_recorded"),
        ),
        sa.ForeignKeyConstraint(
            ["completed_by"], ["users.id"], name="fk_student_phase_progress_completed_by_users"
        ),
        sa.ForeignKeyConstraint(
            ["enrolment_id", "student_id"],
            ["enrolments.id", "enrolments.student_id"],
            name="fk_student_phase_progress_enrolment_id_enrolments",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_student_phase_progress"),
        sa.UniqueConstraint(
            "enrolment_id",
            "phase_number",
            name="uq_student_phase_progress_enrolment_id_phase_number",
        ),
    )
    op.create_index(
        "ix_student_phase_progress_student_id", "student_phase_progress", ["student_id"]
    )
    op.create_index(
        "ix_student_phase_progress_phase_status",
        "student_phase_progress",
        ["phase_number", "status"],
    )
    op.create_index(
        "ix_student_phase_progress_due_open",
        "student_phase_progress",
        ["due_at"],
        postgresql_where=sa.text("status IN ('in_progress', 'changes_requested')"),
    )

    op.execute(
        """
        CREATE FUNCTION app_guard_phase_status() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog AS $$
        BEGIN
            IF coalesce(current_setting('app.phase_engine', true), '') <> 'on'
               AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status) THEN
                RAISE EXCEPTION
                    'student_phase_progress.status may only be changed by the phase engine'
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
            RETURN NEW;
        END
        $$
        """
    )
    op.execute(
        "CREATE TRIGGER trg_student_phase_progress_guard "
        "BEFORE INSERT OR UPDATE ON student_phase_progress "
        "FOR EACH ROW EXECUTE FUNCTION app_guard_phase_status()"
    )

    op.create_table(
        "phase_reviews",
        _uuid_pk(),
        sa.Column("progress_id", sa.UUID(), nullable=False),
        sa.Column("action", _enum("phase_review_action"), nullable=False),
        sa.Column("from_status", _enum("phase_status"), nullable=True),
        sa.Column("to_status", _enum("phase_status"), nullable=False),
        sa.Column("actor_id", sa.UUID(), nullable=True),
        sa.Column("actor_role", _enum("user_role"), nullable=True),
        sa.Column("comment", sa.Text(), nullable=True),
        sa.Column(
            "requirement_snapshot", _jsonb(), server_default=sa.text("'{}'::jsonb"), nullable=False
        ),
        _ts("created_at"),
        sa.CheckConstraint(
            "action NOT IN ('changes_requested', 'override_completed', 'reopened') "
            "OR length(comment) >= 20",
            name=op.f("ck_phase_reviews_comment_required"),
        ),
        sa.ForeignKeyConstraint(["actor_id"], ["users.id"], name="fk_phase_reviews_actor_id_users"),
        sa.ForeignKeyConstraint(
            ["progress_id"],
            ["student_phase_progress.id"],
            name="fk_phase_reviews_progress_id_student_phase_progress",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_phase_reviews"),
    )
    op.create_index(
        "ix_phase_reviews_progress_created", "phase_reviews", ["progress_id", "created_at"]
    )
    op.execute(
        "CREATE TRIGGER trg_phase_reviews_append_only BEFORE UPDATE OR DELETE ON phase_reviews "
        "FOR EACH ROW EXECUTE FUNCTION app_forbid_update_delete()"
    )

    # M1 needs: read/update global phase settings; read requirements; engine-managed progress.
    op.execute(f"GRANT SELECT, UPDATE ON phase_settings TO {APP_ROLE}")
    op.execute(f"GRANT SELECT ON phase_requirements TO {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT, UPDATE ON student_phase_progress TO {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT ON phase_reviews TO {APP_ROLE}")


def downgrade() -> None:
    op.drop_table("phase_reviews")
    op.drop_table("student_phase_progress")
    op.execute("DROP FUNCTION app_guard_phase_status()")
    op.drop_table("phase_requirements")
    op.drop_table("phase_settings")
