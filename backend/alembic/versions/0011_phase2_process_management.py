"""Phase 2 (Process Management): student projects, milestones, recurring tasks with activity
windows and per-period completions, and evidence files.

Revision ID: 0011_phase2_process_management
Revises: 0010_phase1_role_listings

Additive and reversible: six new tables and three new enum types. No existing table is altered.
See documentation/phase-2-implementation-plan.md §6.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0011_phase2_process_management"
down_revision: str | None = "0010_phase1_role_listings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = "technetics_app"
ENUMS = {
    "phase2_project_status": ("active", "archived"),
    "phase2_task_cadence": ("daily", "weekly", "quarterly"),
    "phase2_evidence_kind": (
        "report",
        "image",
        "dashboard_screenshot",
        "app_screenshot",
        "notebook",
        "data_file",
        "document",
        "presentation",
        "other",
    ),
}


def _enum(name: str) -> postgresql.ENUM:
    return postgresql.ENUM(name=name, create_type=False)


def _aligned(column: str) -> str:
    return (
        f"cadence = 'daily' "
        f"OR (cadence = 'weekly' AND extract(isodow from {column}) = 1) "
        f"OR (cadence = 'quarterly' AND extract(day from {column}) = 1 "
        f"AND extract(month from {column}) IN (1, 4, 7, 10))"
    )


def _timestamps() -> list[sa.Column]:  # type: ignore[type-arg]
    return [
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    ]


def _uuid_pk() -> sa.Column:  # type: ignore[type-arg]
    return sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False)


def upgrade() -> None:
    for name, values in ENUMS.items():
        postgresql.ENUM(*values, name=name).create(op.get_bind())

    op.create_table(
        "phase2_projects",
        _uuid_pk(),
        sa.Column("enrolment_id", sa.UUID(), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("source_role_id", sa.UUID(), nullable=True),
        sa.Column("target_role", sa.String(length=150), nullable=False),
        sa.Column("title", sa.String(length=150), nullable=False),
        sa.Column("problem_statement", sa.Text(), nullable=True),
        sa.Column("industry", sa.String(length=100), nullable=True),
        sa.Column("dataset_source", sa.Text(), nullable=True),
        sa.Column(
            "skills",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "tools",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "status", _enum("phase2_project_status"), server_default="active", nullable=False
        ),
        sa.Column("started_on", sa.Date(), nullable=False),
        sa.Column("target_end_on", sa.Date(), nullable=True),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamps(),
        sa.CheckConstraint(
            "length(btrim(target_role)) >= 2",
            name=op.f("ck_phase2_projects_target_role_not_blank"),
        ),
        sa.CheckConstraint(
            "length(btrim(title)) >= 3", name=op.f("ck_phase2_projects_title_not_blank")
        ),
        sa.CheckConstraint(
            "problem_statement IS NULL OR length(problem_statement) <= 4000",
            name=op.f("ck_phase2_projects_problem_statement_length"),
        ),
        sa.CheckConstraint(
            "dataset_source IS NULL OR length(dataset_source) <= 1000",
            name=op.f("ck_phase2_projects_dataset_source_length"),
        ),
        sa.CheckConstraint(
            "jsonb_typeof(skills) = 'array' AND jsonb_array_length(skills) <= 20",
            name=op.f("ck_phase2_projects_skills_list"),
        ),
        sa.CheckConstraint(
            "jsonb_typeof(tools) = 'array' AND jsonb_array_length(tools) <= 20",
            name=op.f("ck_phase2_projects_tools_list"),
        ),
        sa.CheckConstraint(
            "target_end_on IS NULL OR target_end_on >= started_on",
            name=op.f("ck_phase2_projects_dates_ordered"),
        ),
        sa.CheckConstraint(
            "(status = 'archived') = (archived_at IS NOT NULL)",
            name=op.f("ck_phase2_projects_archived_consistent"),
        ),
        sa.ForeignKeyConstraint(
            ["enrolment_id", "student_id"],
            ["enrolments.id", "enrolments.student_id"],
            name=op.f("fk_phase2_projects_enrolment_id_enrolments"),
        ),
        sa.ForeignKeyConstraint(
            ["source_role_id", "student_id"],
            ["phase1_student_roles.id", "phase1_student_roles.student_id"],
            name=op.f("fk_phase2_projects_source_role_id_phase1_student_roles"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_phase2_projects")),
        sa.UniqueConstraint("id", "student_id", name=op.f("uq_phase2_projects_id_student_id")),
    )
    op.create_index(
        "uq_phase2_projects_one_active",
        "phase2_projects",
        ["enrolment_id"],
        unique=True,
        postgresql_where=sa.text("status = 'active'"),
    )
    op.create_index("ix_phase2_projects_student_id", "phase2_projects", ["student_id"])

    op.create_table(
        "phase2_milestones",
        _uuid_pk(),
        sa.Column("project_id", sa.UUID(), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        sa.Column("title", sa.String(length=150), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("due_on", sa.Date(), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamps(),
        sa.CheckConstraint(
            "position BETWEEN 1 AND 50", name=op.f("ck_phase2_milestones_position_range")
        ),
        sa.CheckConstraint(
            "length(btrim(title)) >= 1", name=op.f("ck_phase2_milestones_title_not_blank")
        ),
        sa.CheckConstraint(
            "description IS NULL OR length(description) <= 2000",
            name=op.f("ck_phase2_milestones_description_length"),
        ),
        sa.ForeignKeyConstraint(
            ["project_id", "student_id"],
            ["phase2_projects.id", "phase2_projects.student_id"],
            name=op.f("fk_phase2_milestones_project_id_phase2_projects"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_phase2_milestones")),
        sa.UniqueConstraint(
            "project_id",
            "position",
            name=op.f("uq_phase2_milestones_project_id_position"),
            deferrable=True,
            initially="DEFERRED",
        ),
        sa.UniqueConstraint("id", "project_id", name=op.f("uq_phase2_milestones_id_project_id")),
    )

    op.create_table(
        "phase2_tasks",
        _uuid_pk(),
        sa.Column("project_id", sa.UUID(), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("milestone_id", sa.UUID(), nullable=True),
        sa.Column("cadence", _enum("phase2_task_cadence"), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("position", sa.SmallInteger(), server_default="0", nullable=False),
        sa.Column("active_from", sa.Date(), nullable=False),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamps(),
        sa.CheckConstraint(
            "length(btrim(title)) >= 1", name=op.f("ck_phase2_tasks_title_not_blank")
        ),
        sa.CheckConstraint(
            "notes IS NULL OR length(notes) <= 2000", name=op.f("ck_phase2_tasks_notes_length")
        ),
        sa.CheckConstraint(
            _aligned("active_from"), name=op.f("ck_phase2_tasks_active_from_aligned")
        ),
        sa.ForeignKeyConstraint(
            ["project_id", "student_id"],
            ["phase2_projects.id", "phase2_projects.student_id"],
            name=op.f("fk_phase2_tasks_project_id_phase2_projects"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["milestone_id", "project_id"],
            ["phase2_milestones.id", "phase2_milestones.project_id"],
            name=op.f("fk_phase2_tasks_milestone_id_phase2_milestones"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_phase2_tasks")),
        sa.UniqueConstraint("id", "student_id", name=op.f("uq_phase2_tasks_id_student_id")),
        sa.UniqueConstraint("id", "cadence", name=op.f("uq_phase2_tasks_id_cadence")),
        sa.UniqueConstraint("id", "project_id", name=op.f("uq_phase2_tasks_id_project_id")),
    )
    op.create_index(
        "ix_phase2_tasks_project_cadence_active",
        "phase2_tasks",
        ["project_id", "cadence"],
        postgresql_where=sa.text("archived_at IS NULL"),
    )

    op.create_table(
        "phase2_task_windows",
        _uuid_pk(),
        sa.Column("task_id", sa.UUID(), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("cadence", _enum("phase2_task_cadence"), nullable=False),
        sa.Column("starts_on", sa.Date(), nullable=False),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            _aligned("starts_on"), name=op.f("ck_phase2_task_windows_starts_on_aligned")
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "student_id"],
            ["phase2_tasks.id", "phase2_tasks.student_id"],
            name=op.f("fk_phase2_task_windows_task_id_phase2_tasks"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "cadence"],
            ["phase2_tasks.id", "phase2_tasks.cadence"],
            name=op.f("fk_phase2_task_windows_task_id_phase2_tasks_cadence"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_phase2_task_windows")),
    )
    op.create_index(
        "uq_phase2_task_windows_one_open",
        "phase2_task_windows",
        ["task_id"],
        unique=True,
        postgresql_where=sa.text("closed_at IS NULL"),
    )
    op.create_index("ix_phase2_task_windows_task_id", "phase2_task_windows", ["task_id"])

    op.create_table(
        "phase2_task_completions",
        sa.Column("task_id", sa.UUID(), nullable=False),
        sa.Column("period_start", sa.Date(), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("cadence", _enum("phase2_task_cadence"), nullable=False),
        sa.Column(
            "completed_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("note", sa.String(length=500), nullable=True),
        sa.CheckConstraint(
            _aligned("period_start"),
            name=op.f("ck_phase2_task_completions_period_start_aligned"),
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "student_id"],
            ["phase2_tasks.id", "phase2_tasks.student_id"],
            name=op.f("fk_phase2_task_completions_task_id_phase2_tasks"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "cadence"],
            ["phase2_tasks.id", "phase2_tasks.cadence"],
            name=op.f("fk_phase2_task_completions_task_id_phase2_tasks_cadence"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("task_id", "period_start", name=op.f("pk_phase2_task_completions")),
    )
    op.create_index(
        "ix_phase2_task_completions_student",
        "phase2_task_completions",
        ["student_id", "cadence", "period_start"],
    )

    op.create_table(
        "phase2_evidence",
        _uuid_pk(),
        sa.Column("project_id", sa.UUID(), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("milestone_id", sa.UUID(), nullable=True),
        sa.Column("task_id", sa.UUID(), nullable=True),
        sa.Column("kind", _enum("phase2_evidence_kind"), nullable=False),
        sa.Column("title", sa.String(length=150), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("storage_key", sa.String(length=300), nullable=False),
        sa.Column("original_name", sa.String(length=255), nullable=False),
        sa.Column("detected_type", sa.String(length=100), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "length(btrim(title)) >= 1", name=op.f("ck_phase2_evidence_title_not_blank")
        ),
        sa.CheckConstraint(
            "description IS NULL OR length(description) <= 2000",
            name=op.f("ck_phase2_evidence_description_length"),
        ),
        sa.CheckConstraint("size_bytes > 0", name=op.f("ck_phase2_evidence_size_positive")),
        sa.CheckConstraint("sha256 ~ '^[0-9a-f]{64}$'", name=op.f("ck_phase2_evidence_sha256_hex")),
        sa.ForeignKeyConstraint(
            ["project_id", "student_id"],
            ["phase2_projects.id", "phase2_projects.student_id"],
            name=op.f("fk_phase2_evidence_project_id_phase2_projects"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["milestone_id", "project_id"],
            ["phase2_milestones.id", "phase2_milestones.project_id"],
            name=op.f("fk_phase2_evidence_milestone_id_phase2_milestones"),
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "project_id"],
            ["phase2_tasks.id", "phase2_tasks.project_id"],
            name=op.f("fk_phase2_evidence_task_id_phase2_tasks"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_phase2_evidence")),
        sa.UniqueConstraint("storage_key", name=op.f("uq_phase2_evidence_storage_key")),
    )
    op.create_index(
        "ix_phase2_evidence_project_created", "phase2_evidence", ["project_id", "created_at"]
    )

    op.execute(f"GRANT SELECT, INSERT, UPDATE ON phase2_projects TO {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON phase2_milestones TO {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON phase2_tasks TO {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT, UPDATE ON phase2_task_windows TO {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT, DELETE ON phase2_task_completions TO {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT, UPDATE ON phase2_evidence TO {APP_ROLE}")


def downgrade() -> None:
    op.drop_index("ix_phase2_evidence_project_created", table_name="phase2_evidence")
    op.drop_table("phase2_evidence")
    op.drop_index("ix_phase2_task_completions_student", table_name="phase2_task_completions")
    op.drop_table("phase2_task_completions")
    op.drop_index("ix_phase2_task_windows_task_id", table_name="phase2_task_windows")
    op.drop_index(
        "uq_phase2_task_windows_one_open",
        table_name="phase2_task_windows",
        postgresql_where=sa.text("closed_at IS NULL"),
    )
    op.drop_table("phase2_task_windows")
    op.drop_index(
        "ix_phase2_tasks_project_cadence_active",
        table_name="phase2_tasks",
        postgresql_where=sa.text("archived_at IS NULL"),
    )
    op.drop_table("phase2_tasks")
    op.drop_table("phase2_milestones")
    op.drop_index("ix_phase2_projects_student_id", table_name="phase2_projects")
    op.drop_index(
        "uq_phase2_projects_one_active",
        table_name="phase2_projects",
        postgresql_where=sa.text("status = 'active'"),
    )
    op.drop_table("phase2_projects")
    for name in reversed(ENUMS):
        postgresql.ENUM(name=name).drop(op.get_bind())
