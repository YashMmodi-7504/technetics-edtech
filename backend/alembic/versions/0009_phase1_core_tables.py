"""Phase 1 Core Skills, part 2: tables, completion rule, requirements, settings, grants.

Additive only (documentation/phase-1-implementation-plan.md §4):
- 4 new tables: phase1_student_roles, phase1_role_findings, phase1_step_progress,
  phase1_pdf_submissions.
- ck_student_phase_progress_completion_recorded: completed_by may be NULL only when
  completion_mode = 'automated_validation' (the system completes Phase 1 after validation).
- The earlier Phase 1 requirement rows are DEACTIVATED (not deleted); five new Phase 1 system
  requirements are added. Downgrade restores the previous rows' state.

Revision ID: 0009_phase1_core_tables
Revises: 0008_phase1_core_enums
Create Date: 2026-11-21
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0009_phase1_core_tables"
down_revision: str | None = "0008_phase1_core_enums"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = "technetics_app"
OLD_P1_CODES = [
    "profile_complete",
    "recommendations_generated",
    "role_selected",
    "roadmap_accepted",
]
NEW_P1 = [
    ("roles_recorded", "20 career roles recorded", "phase1_roles_recorded", 1),
    (
        "findings_recorded",
        "Top 5 skills and top 5 tools recorded for every role",
        "phase1_findings_recorded",
        2,
    ),
    ("preferred_role_selected", "Preferred role selected", "phase1_preferred_role", 3),
    ("core_skills_selected", "Core skills selected", "phase1_core_skills", 4),
    (
        "research_pdf_approved",
        "Consolidated research PDF approved by automated validation",
        "phase1_pdf_approved",
        5,
    ),
]
NEW_SETTINGS = [
    (
        "phase1.pdf_max_mb",
        20,
        {"type": "integer", "minimum": 1, "maximum": 50},
        "Maximum size of the Phase 1 research PDF (MB).",
    ),
    (
        "phase1.pdf_max_pages",
        500,
        {"type": "integer", "minimum": 1, "maximum": 2000},
        "Maximum pages in the Phase 1 research PDF.",
    ),
    (
        "phase1.min_records_per_role",
        1,
        {"type": "integer", "minimum": 1, "maximum": 50},
        "Minimum complete company/job records per role in the PDF.",
    ),
    (
        "phase1.min_description_chars",
        30,
        {"type": "integer", "minimum": 10, "maximum": 500},
        "Minimum characters for a job description to count as present.",
    ),
    (
        "phase1.min_core_skills",
        1,
        {"type": "integer", "minimum": 1, "maximum": 10},
        "Minimum core skills the student must select.",
    ),
]
CK_NAME = "ck_student_phase_progress_completion_recorded"
CK_OLD = (
    "status <> 'completed' OR (completed_at IS NOT NULL "
    "AND completion_mode IS NOT NULL AND completed_by IS NOT NULL)"
)
CK_NEW = (
    "status <> 'completed' OR (completed_at IS NOT NULL AND completion_mode IS NOT NULL "
    "AND (completed_by IS NOT NULL OR completion_mode = 'automated_validation'))"
)

_reqs = sa.table(
    "phase_requirements",
    sa.column("phase_number", sa.SmallInteger),
    sa.column("code", sa.String),
    sa.column("title", sa.String),
    sa.column("evaluator", sa.String),
    sa.column("sort_order", sa.SmallInteger),
    sa.column("is_system", sa.Boolean),
    sa.column("is_mandatory", sa.Boolean),
    sa.column("is_active", sa.Boolean),
)
_settings = sa.table(
    "system_settings",
    sa.column("key", sa.String),
    sa.column("value", postgresql.JSONB),
    sa.column("value_schema", postgresql.JSONB),
    sa.column("description", sa.Text),
)


def upgrade() -> None:
    op.create_table(
        "phase1_pdf_submissions",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("enrolment_id", sa.UUID(), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("attempt_no", sa.Integer(), nullable=False),
        sa.Column(
            "status",
            postgresql.ENUM(name="pdf_submission_status", create_type=False),
            nullable=False,
        ),
        sa.Column("storage_key", sa.String(length=300), nullable=False),
        sa.Column("original_name", sa.String(length=255), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("page_count", sa.Integer(), nullable=True),
        sa.Column(
            "submitted_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("validated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("validation_report", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column(
            "errors",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "warnings",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column("validator_version", sa.String(length=20), nullable=True),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "status <> 'approved' OR jsonb_array_length(errors) = 0",
            name=op.f("ck_phase1_pdf_submissions_approved_has_no_errors"),
        ),
        sa.CheckConstraint(
            "status = 'under_validation' OR (validated_at IS NOT NULL "
            "AND validation_report IS NOT NULL AND validator_version IS NOT NULL)",
            name=op.f("ck_phase1_pdf_submissions_validation_recorded"),
        ),
        sa.CheckConstraint(
            "attempt_no >= 1", name=op.f("ck_phase1_pdf_submissions_attempt_positive")
        ),
        sa.CheckConstraint("size_bytes > 0", name=op.f("ck_phase1_pdf_submissions_size_positive")),
        sa.ForeignKeyConstraint(
            ["enrolment_id", "student_id"],
            ["enrolments.id", "enrolments.student_id"],
            name=op.f("fk_phase1_pdf_submissions_enrolment_id_enrolments"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_phase1_pdf_submissions")),
        sa.UniqueConstraint(
            "enrolment_id",
            "attempt_no",
            name=op.f("uq_phase1_pdf_submissions_enrolment_id_attempt_no"),
        ),
        sa.UniqueConstraint("storage_key", name=op.f("uq_phase1_pdf_submissions_storage_key")),
    )
    op.create_index(
        "ix_phase1_pdf_submissions_student",
        "phase1_pdf_submissions",
        ["student_id", sa.literal_column("submitted_at DESC")],
        unique=False,
    )
    op.create_index(
        "uq_phase1_pdf_submissions_approved",
        "phase1_pdf_submissions",
        ["enrolment_id"],
        unique=True,
        postgresql_where=sa.text("status = 'approved'"),
    )
    op.create_table(
        "phase1_step_progress",
        sa.Column("enrolment_id", sa.UUID(), nullable=False),
        sa.Column("step_key", sa.String(length=40), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column(
            "completed_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "step_key IN ('academic_background', 'roles_discovered', 'job_portal_profile', "
            "'research_started', 'listings_collected', 'documents_prepared', "
            "'all_roles_researched', 'roles_analysed')",
            name=op.f("ck_phase1_step_progress_step_key_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["enrolment_id", "student_id"],
            ["enrolments.id", "enrolments.student_id"],
            name=op.f("fk_phase1_step_progress_enrolment_id_enrolments"),
        ),
        sa.PrimaryKeyConstraint("enrolment_id", "step_key", name=op.f("pk_phase1_step_progress")),
    )
    op.create_table(
        "phase1_student_roles",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("enrolment_id", sa.UUID(), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("sequence", sa.SmallInteger(), nullable=False),
        sa.Column("title", sa.String(length=150), nullable=False),
        sa.Column("eligibility", sa.String(length=30), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("research_completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("is_preferred", sa.Boolean(), server_default="false", nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "eligibility IS NULL OR eligibility IN ('direct', 'additional_qualification')",
            name=op.f("ck_phase1_student_roles_eligibility_valid"),
        ),
        sa.CheckConstraint(
            "length(btrim(title)) >= 2", name=op.f("ck_phase1_student_roles_title_not_blank")
        ),
        sa.CheckConstraint(
            "sequence BETWEEN 1 AND 20", name=op.f("ck_phase1_student_roles_sequence_range")
        ),
        sa.ForeignKeyConstraint(
            ["enrolment_id", "student_id"],
            ["enrolments.id", "enrolments.student_id"],
            name=op.f("fk_phase1_student_roles_enrolment_id_enrolments"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_phase1_student_roles")),
        sa.UniqueConstraint(
            "enrolment_id", "sequence", name=op.f("uq_phase1_student_roles_enrolment_id_sequence")
        ),
    )
    op.create_index(
        "ix_phase1_student_roles_student_id", "phase1_student_roles", ["student_id"], unique=False
    )
    op.create_index(
        "uq_phase1_student_roles_preferred",
        "phase1_student_roles",
        ["enrolment_id"],
        unique=True,
        postgresql_where=sa.text("is_preferred"),
    )
    op.create_index(
        "uq_phase1_student_roles_title",
        "phase1_student_roles",
        ["enrolment_id", sa.literal_column("lower(btrim(title))")],
        unique=True,
    )
    op.create_table(
        "phase1_role_findings",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("student_role_id", sa.UUID(), nullable=False),
        sa.Column("kind", postgresql.ENUM(name="skill_kind", create_type=False), nullable=False),
        sa.Column("rank", sa.SmallInteger(), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("is_core", sa.Boolean(), server_default="false", nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "length(btrim(name)) >= 1", name=op.f("ck_phase1_role_findings_name_not_blank")
        ),
        sa.CheckConstraint("rank BETWEEN 1 AND 5", name=op.f("ck_phase1_role_findings_rank_range")),
        sa.ForeignKeyConstraint(
            ["student_role_id"],
            ["phase1_student_roles.id"],
            name=op.f("fk_phase1_role_findings_student_role_id_phase1_student_roles"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_phase1_role_findings")),
        sa.UniqueConstraint(
            "student_role_id",
            "kind",
            "rank",
            name=op.f("uq_phase1_role_findings_student_role_id_kind_rank"),
        ),
    )
    op.create_index(
        "uq_phase1_role_findings_name",
        "phase1_role_findings",
        ["student_role_id", "kind", sa.literal_column("lower(btrim(name))")],
        unique=True,
    )

    op.drop_constraint(op.f(CK_NAME), "student_phase_progress", type_="check")
    op.create_check_constraint(op.f(CK_NAME), "student_phase_progress", CK_NEW)

    # Old Phase 1 (discovery) requirements: deactivated, not deleted.
    op.execute(
        _reqs.update()
        .where(_reqs.c.phase_number == 1, _reqs.c.code.in_(OLD_P1_CODES))
        .values(is_system=False, is_active=False)
    )
    op.bulk_insert(
        _reqs,
        [
            {
                "phase_number": 1,
                "code": c,
                "title": t,
                "evaluator": e,
                "sort_order": 10 + o,
                "is_system": True,
                "is_mandatory": True,
                "is_active": True,
            }
            for c, t, e, o in NEW_P1
        ],
    )
    op.bulk_insert(
        _settings,
        [
            {"key": k, "value": v, "value_schema": sch, "description": d}
            for k, v, sch, d in NEW_SETTINGS
        ],
    )

    op.execute(
        "GRANT SELECT, INSERT, UPDATE, DELETE ON phase1_student_roles, phase1_role_findings, "
        f"phase1_step_progress TO {APP_ROLE}"
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE ON phase1_pdf_submissions TO {APP_ROLE}")


def downgrade() -> None:
    op.execute(_settings.delete().where(_settings.c.key.in_([k for k, *_ in NEW_SETTINGS])))
    op.execute(
        _reqs.delete().where(_reqs.c.phase_number == 1, _reqs.c.code.in_([c for c, *_ in NEW_P1]))
    )
    op.execute(
        _reqs.update()
        .where(_reqs.c.phase_number == 1, _reqs.c.code.in_(OLD_P1_CODES))
        .values(is_system=True, is_active=True)
    )
    op.drop_constraint(op.f(CK_NAME), "student_phase_progress", type_="check")
    # NOT VALID: rows already completed by automated validation (completed_by NULL) are kept as
    # they are; the old rule applies to new writes. A downgrade must not invent a completer.
    op.execute(
        f"ALTER TABLE student_phase_progress ADD CONSTRAINT {CK_NAME} CHECK ({CK_OLD}) NOT VALID"
    )
    op.drop_index("uq_phase1_role_findings_name", table_name="phase1_role_findings")
    op.drop_table("phase1_role_findings")
    op.drop_index("uq_phase1_student_roles_title", table_name="phase1_student_roles")
    op.drop_index(
        "uq_phase1_student_roles_preferred",
        table_name="phase1_student_roles",
        postgresql_where=sa.text("is_preferred"),
    )
    op.drop_index("ix_phase1_student_roles_student_id", table_name="phase1_student_roles")
    op.drop_table("phase1_student_roles")
    op.drop_table("phase1_step_progress")
    op.drop_index(
        "uq_phase1_pdf_submissions_approved",
        table_name="phase1_pdf_submissions",
        postgresql_where=sa.text("status = 'approved'"),
    )
    op.drop_index("ix_phase1_pdf_submissions_student", table_name="phase1_pdf_submissions")
    op.drop_table("phase1_pdf_submissions")
