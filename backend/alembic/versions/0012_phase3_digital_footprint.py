"""Phase 3 (Digital Footprint): instruction-step progress and GitHub repository links.

Revision ID: 0012_phase3_digital_footprint
Revises: 0011_phase2_process_management

Additive and reversible. New: enum phase3_repo_category, tables phase3_step_progress and
phase3_repositories. Reference data only (same approach as 0009 for Phase 1): the superseded
Phase 3 requirement `portfolio_targets_met` is deactivated (kept, not deleted) and the new system
requirement `github_repositories_submitted` is added. No existing table structure is altered.
See documentation/phase-3-implementation-plan.md §5.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0012_phase3_digital_footprint"
down_revision: str | None = "0011_phase2_process_management"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = "technetics_app"
STEP_KEYS = (
    "footprint_why",
    "github_profile",
    "sql_projects",
    "python_projects",
    "power_bi_projects",
    "linkedin_sharing",
)
CANONICAL_RE = r"^https://github\.com/[A-Za-z0-9-]{1,39}/[A-Za-z0-9._-]{1,100}$"
OLD_CODE = "portfolio_targets_met"
NEW_CODE = "github_repositories_submitted"

_reqs = sa.table(
    "phase_requirements",
    sa.column("phase_number", sa.SmallInteger),
    sa.column("code", sa.String),
    sa.column("title", sa.String),
    sa.column("evaluator", sa.String),
    sa.column("params", postgresql.JSONB),
    sa.column("sort_order", sa.SmallInteger),
    sa.column("is_system", sa.Boolean),
    sa.column("is_mandatory", sa.Boolean),
    sa.column("is_active", sa.Boolean),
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


def upgrade() -> None:
    postgresql.ENUM("sql", "python", "power_bi", name="phase3_repo_category").create(op.get_bind())

    op.create_table(
        "phase3_step_progress",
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
            "step_key IN (" + ", ".join(f"'{k}'" for k in STEP_KEYS) + ")",
            name=op.f("ck_phase3_step_progress_step_key_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["enrolment_id", "student_id"],
            ["enrolments.id", "enrolments.student_id"],
            name=op.f("fk_phase3_step_progress_enrolment_id_enrolments"),
        ),
        sa.PrimaryKeyConstraint("enrolment_id", "step_key", name=op.f("pk_phase3_step_progress")),
    )

    op.create_table(
        "phase3_repositories",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("enrolment_id", sa.UUID(), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column(
            "category",
            postgresql.ENUM(name="phase3_repo_category", create_type=False),
            nullable=False,
        ),
        sa.Column("slot", sa.SmallInteger(), nullable=False),
        sa.Column("title", sa.String(length=150), nullable=False),
        sa.Column("url", sa.String(length=200), nullable=False),
        sa.Column("repo_key", sa.String(length=141), nullable=False),
        sa.Column("validator_version", sa.String(length=20), nullable=False),
        *_timestamps(),
        sa.CheckConstraint("slot BETWEEN 1 AND 10", name=op.f("ck_phase3_repositories_slot_range")),
        sa.CheckConstraint(
            "length(btrim(title)) BETWEEN 3 AND 150",
            name=op.f("ck_phase3_repositories_title_length"),
        ),
        sa.CheckConstraint(
            f"url ~ '{CANONICAL_RE}'", name=op.f("ck_phase3_repositories_url_canonical")
        ),
        sa.CheckConstraint(
            "repo_key = lower(repo_key) AND repo_key LIKE '%/%'",
            name=op.f("ck_phase3_repositories_repo_key_form"),
        ),
        sa.ForeignKeyConstraint(
            ["enrolment_id", "student_id"],
            ["enrolments.id", "enrolments.student_id"],
            name=op.f("fk_phase3_repositories_enrolment_id_enrolments"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_phase3_repositories")),
        sa.UniqueConstraint(
            "enrolment_id",
            "category",
            "slot",
            name=op.f("uq_phase3_repositories_enrolment_id_category_slot"),
        ),
        sa.UniqueConstraint(
            "enrolment_id", "repo_key", name=op.f("uq_phase3_repositories_enrolment_id_repo_key")
        ),
    )
    op.create_index("ix_phase3_repositories_student_id", "phase3_repositories", ["student_id"])

    # Superseded portfolio requirement: deactivated, not deleted.
    op.execute(
        _reqs.update()
        .where(_reqs.c.phase_number == 3, _reqs.c.code == OLD_CODE)
        .values(is_system=False, is_active=False)
    )
    op.bulk_insert(
        _reqs,
        [
            {
                "phase_number": 3,
                "code": NEW_CODE,
                "title": "30 GitHub repository links submitted and validated "
                "(10 SQL, 10 Python, 10 Power BI)",
                "evaluator": "phase3_github_repositories",
                "params": {"per_category": 10},
                "sort_order": 10,
                "is_system": True,
                "is_mandatory": True,
                "is_active": True,
            }
        ],
    )

    op.execute(f"GRANT SELECT, INSERT, DELETE ON phase3_step_progress TO {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON phase3_repositories TO {APP_ROLE}")


def downgrade() -> None:
    op.execute(_reqs.delete().where(_reqs.c.phase_number == 3, _reqs.c.code == NEW_CODE))
    op.execute(
        _reqs.update()
        .where(_reqs.c.phase_number == 3, _reqs.c.code == OLD_CODE)
        .values(is_system=True, is_active=True)
    )
    op.drop_index("ix_phase3_repositories_student_id", table_name="phase3_repositories")
    op.drop_table("phase3_repositories")
    op.drop_table("phase3_step_progress")
    postgresql.ENUM(name="phase3_repo_category").drop(op.get_bind())
