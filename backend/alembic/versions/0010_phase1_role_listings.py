"""Phase 1: persist job listings extracted from the consolidated PDF; Step 9 checkbox.

Revision ID: 0010_phase1_role_listings
Revises: 0009_phase1_core_tables

Additive and reversible. No existing rows are changed or deleted.
- phase1_step_progress: the step-key check also allows 'findings' (Step 9 becomes a
  self-reported checkbox; 'roles_analysed' already belongs to Step 8).
- phase1_student_roles: UNIQUE (id, student_id) so a listing's student must be its role's student.
- phase1_role_listings: one row per company/job record extracted from an approved PDF. The app
  role may only read and insert (extracted evidence is immutable); rows go with their role.
  Duplicates are refused by UNIQUE (student_role_id, content_hash).
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0010_phase1_role_listings"
down_revision: str | None = "0009_phase1_core_tables"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = "technetics_app"
STEP_CK = "ck_phase1_step_progress_step_key_valid"
OLD_KEYS = (
    "academic_background",
    "roles_discovered",
    "job_portal_profile",
    "research_started",
    "listings_collected",
    "documents_prepared",
    "all_roles_researched",
    "roles_analysed",
)
NEW_KEYS = (*OLD_KEYS, "findings")
ROLE_UQ = "uq_phase1_student_roles_id_student_id"


def _keys_check(keys: tuple[str, ...]) -> str:
    return "step_key IN (" + ", ".join(f"'{k}'" for k in keys) + ")"


def upgrade() -> None:
    op.drop_constraint(op.f(STEP_CK), "phase1_step_progress", type_="check")
    op.execute(
        f"ALTER TABLE phase1_step_progress ADD CONSTRAINT {STEP_CK} CHECK ({_keys_check(NEW_KEYS)})"
    )

    op.create_unique_constraint(op.f(ROLE_UQ), "phase1_student_roles", ["id", "student_id"])

    op.create_table(
        "phase1_role_listings",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("student_role_id", sa.UUID(), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("submission_id", sa.UUID(), nullable=False),
        sa.Column("listing_no", sa.SmallInteger(), nullable=False),
        sa.Column("company_name", sa.String(length=200), nullable=False),
        sa.Column("job_title", sa.String(length=200), nullable=False),
        sa.Column("job_description", sa.Text(), nullable=False),
        sa.Column("key_skills", sa.Text(), nullable=False),
        sa.Column("page_number", sa.Integer(), nullable=False),
        sa.Column("content_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "listing_no BETWEEN 1 AND 100", name=op.f("ck_phase1_role_listings_listing_no_range")
        ),
        sa.CheckConstraint(
            "length(btrim(company_name)) >= 1",
            name=op.f("ck_phase1_role_listings_company_not_blank"),
        ),
        sa.CheckConstraint(
            "length(btrim(job_title)) >= 1",
            name=op.f("ck_phase1_role_listings_job_title_not_blank"),
        ),
        sa.CheckConstraint(
            "length(btrim(job_description)) BETWEEN 1 AND 20000",
            name=op.f("ck_phase1_role_listings_description_length"),
        ),
        sa.CheckConstraint(
            "length(btrim(key_skills)) BETWEEN 1 AND 4000",
            name=op.f("ck_phase1_role_listings_key_skills_length"),
        ),
        sa.CheckConstraint("page_number >= 1", name=op.f("ck_phase1_role_listings_page_positive")),
        sa.CheckConstraint(
            "content_hash ~ '^[0-9a-f]{64}$'", name=op.f("ck_phase1_role_listings_content_hash_hex")
        ),
        sa.ForeignKeyConstraint(
            ["student_role_id", "student_id"],
            ["phase1_student_roles.id", "phase1_student_roles.student_id"],
            name=op.f("fk_phase1_role_listings_student_role_id_phase1_student_roles"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["submission_id"],
            ["phase1_pdf_submissions.id"],
            name=op.f("fk_phase1_role_listings_submission_id_phase1_pdf_submissions"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_phase1_role_listings")),
        sa.UniqueConstraint(
            "student_role_id",
            "listing_no",
            name=op.f("uq_phase1_role_listings_student_role_id_listing_no"),
        ),
        # Duplicate listings: SHA-256 of the normalised company | job title | description
        # (the PDF validator's duplicate rule), unique per role.
        sa.UniqueConstraint(
            "student_role_id",
            "content_hash",
            name=op.f("uq_phase1_role_listings_student_role_id_content_hash"),
        ),
    )
    op.create_index("ix_phase1_role_listings_student_id", "phase1_role_listings", ["student_id"])
    op.create_index(
        "ix_phase1_role_listings_submission_id", "phase1_role_listings", ["submission_id"]
    )
    op.execute(f"GRANT SELECT, INSERT ON phase1_role_listings TO {APP_ROLE}")


def downgrade() -> None:
    op.drop_index("ix_phase1_role_listings_submission_id", table_name="phase1_role_listings")
    op.drop_index("ix_phase1_role_listings_student_id", table_name="phase1_role_listings")
    op.drop_table("phase1_role_listings")
    op.drop_constraint(op.f(ROLE_UQ), "phase1_student_roles", type_="unique")
    op.drop_constraint(op.f(STEP_CK), "phase1_step_progress", type_="check")
    # NOT VALID: Step 9 checkbox rows recorded after the upgrade are kept, not deleted; the old
    # rule applies to new writes only.
    op.execute(
        f"ALTER TABLE phase1_step_progress ADD CONSTRAINT {STEP_CK} "
        f"CHECK ({_keys_check(OLD_KEYS)}) NOT VALID"
    )
