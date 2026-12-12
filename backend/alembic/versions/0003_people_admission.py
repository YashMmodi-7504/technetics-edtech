"""M1 0003: people, admission & minors — institutions, cohorts, student_profiles,
mentor_profiles, mentor_assignments, enrolments, guardian_consents.

Role-typed integrity: profile tables have a generated constant role column and a composite
FK to users(id, role). Student-owned rows reference student_profiles; mentor rows reference
mentor_profiles.

Revision ID: 0003_people_admission
Revises: 0002_identity
Create Date: 2026-11-21
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0003_people_admission"
down_revision: str | None = "0002_identity"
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


def upgrade() -> None:
    op.create_table(
        "institutions",
        _uuid_pk(),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("normalized_name", sa.String(255), nullable=False),
        sa.Column("city", sa.String(100), nullable=True),
        sa.Column("state", sa.String(100), nullable=True),
        sa.Column("country", sa.String(2), server_default="IN", nullable=False),
        sa.Column("is_verified", sa.Boolean(), server_default="false", nullable=False),
        _ts("updated_at"),
        _ts("created_at"),
        sa.PrimaryKeyConstraint("id", name="pk_institutions"),
        sa.UniqueConstraint("normalized_name", name="uq_institutions_normalized_name"),
    )
    op.create_index(
        "ix_institutions_normalized_name_trgm",
        "institutions",
        ["normalized_name"],
        postgresql_using="gin",
        postgresql_ops={"normalized_name": "gin_trgm_ops"},
    )

    op.create_table(
        "cohorts",
        _uuid_pk(),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("start_date", sa.Date(), nullable=True),
        sa.Column("end_date", sa.Date(), nullable=True),
        sa.Column("status", _enum("cohort_status"), server_default="active", nullable=False),
        sa.Column("created_by", sa.UUID(), nullable=True),
        _ts("updated_at"),
        _ts("created_at"),
        sa.CheckConstraint(
            "end_date IS NULL OR start_date IS NULL OR end_date >= start_date",
            name=op.f("ck_cohorts_dates_order"),
        ),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], name="fk_cohorts_created_by_users"),
        sa.PrimaryKeyConstraint("id", name="pk_cohorts"),
        sa.UniqueConstraint("name", name="uq_cohorts_name"),
    )

    op.create_table(
        "student_profiles",
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column(
            "role",
            _enum("user_role"),
            sa.Computed("'student'::user_role", persisted=True),
            nullable=False,
        ),
        sa.Column("date_of_birth", sa.Date(), nullable=False),
        sa.Column("institution_id", sa.UUID(), nullable=True),
        sa.Column("institution_name_other", sa.String(255), nullable=True),
        sa.Column("qualification", sa.String(80), nullable=True),
        sa.Column("specialization", sa.String(150), nullable=True),
        sa.Column("passing_year", sa.SmallInteger(), nullable=True),
        sa.Column("preferred_sector", _enum("sector_preference"), nullable=True),
        sa.Column(
            "career_interests",
            postgresql.ARRAY(sa.String(80)),
            server_default=sa.text("'{}'::varchar[]"),
            nullable=False,
        ),
        sa.Column("career_interests_note", sa.String(500), nullable=True),
        sa.Column("onboarding_step", sa.SmallInteger(), server_default="1", nullable=False),
        sa.Column("onboarding_completed_at", sa.DateTime(timezone=True), nullable=True),
        _ts("updated_at"),
        _ts("created_at"),
        sa.CheckConstraint(
            "passing_year BETWEEN 1980 AND 2100",
            name=op.f("ck_student_profiles_passing_year_range"),
        ),
        sa.CheckConstraint(
            "cardinality(career_interests) <= 10",
            name=op.f("ck_student_profiles_career_interests_max"),
        ),
        sa.CheckConstraint(
            "onboarding_step BETWEEN 1 AND 3",
            name=op.f("ck_student_profiles_onboarding_step_range"),
        ),
        sa.CheckConstraint(
            "onboarding_completed_at IS NULL OR ("
            "num_nonnulls(institution_id, institution_name_other) = 1 "
            "AND qualification IS NOT NULL AND specialization IS NOT NULL "
            "AND passing_year IS NOT NULL AND preferred_sector IS NOT NULL)",
            name=op.f("ck_student_profiles_onboarding_complete_fields"),
        ),
        sa.ForeignKeyConstraint(
            ["institution_id"],
            ["institutions.id"],
            name="fk_student_profiles_institution_id_institutions",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "role"],
            ["users.id", "users.role"],
            name="fk_student_profiles_user_id_users",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", name="pk_student_profiles"),
    )

    op.create_table(
        "mentor_profiles",
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column(
            "role",
            _enum("user_role"),
            sa.Computed("'mentor'::user_role", persisted=True),
            nullable=False,
        ),
        sa.Column("designation", sa.String(120), nullable=True),
        sa.Column("expertise_summary", sa.Text(), nullable=True),
        sa.Column("max_students", sa.SmallInteger(), server_default="40", nullable=False),
        _ts("updated_at"),
        _ts("created_at"),
        sa.CheckConstraint(
            "max_students > 0", name=op.f("ck_mentor_profiles_max_students_positive")
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "role"],
            ["users.id", "users.role"],
            name="fk_mentor_profiles_user_id_users",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", name="pk_mentor_profiles"),
    )

    op.create_table(
        "mentor_assignments",
        _uuid_pk(),
        sa.Column("mentor_id", sa.UUID(), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("assigned_by", sa.UUID(), nullable=False),
        _ts("assigned_at"),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("end_reason", sa.String(200), nullable=True),
        sa.CheckConstraint(
            "ended_at IS NULL OR ended_at >= assigned_at",
            name=op.f("ck_mentor_assignments_ended_after_assigned"),
        ),
        sa.ForeignKeyConstraint(
            ["assigned_by"], ["users.id"], name="fk_mentor_assignments_assigned_by_users"
        ),
        sa.ForeignKeyConstraint(
            ["mentor_id"],
            ["mentor_profiles.user_id"],
            name="fk_mentor_assignments_mentor_id_mentor_profiles",
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["student_profiles.user_id"],
            name="fk_mentor_assignments_student_id_student_profiles",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_mentor_assignments"),
    )
    op.create_index(
        "uq_mentor_assignments_student_active",
        "mentor_assignments",
        ["student_id"],
        unique=True,
        postgresql_where=sa.text("ended_at IS NULL"),
    )
    op.create_index(
        "ix_mentor_assignments_mentor_active",
        "mentor_assignments",
        ["mentor_id"],
        postgresql_where=sa.text("ended_at IS NULL"),
    )

    op.create_table(
        "enrolments",
        _uuid_pk(),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("cohort_id", sa.UUID(), nullable=True),
        sa.Column("status", _enum("enrolment_status"), nullable=False),
        _ts("applied_at"),
        sa.Column("decided_by", sa.UUID(), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decision_note", sa.Text(), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("withdrawn_reason", sa.Text(), nullable=True),
        _ts("updated_at"),
        _ts("created_at"),
        sa.CheckConstraint(
            "status NOT IN ('admitted', 'rejected', 'on_hold') "
            "OR (decided_by IS NOT NULL AND decided_at IS NOT NULL)",
            name=op.f("ck_enrolments_decision_recorded"),
        ),
        sa.CheckConstraint(
            "status <> 'completed' OR completed_at IS NOT NULL",
            name=op.f("ck_enrolments_completion_recorded"),
        ),
        sa.ForeignKeyConstraint(
            ["cohort_id"], ["cohorts.id"], name="fk_enrolments_cohort_id_cohorts"
        ),
        sa.ForeignKeyConstraint(
            ["decided_by"], ["users.id"], name="fk_enrolments_decided_by_users"
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["student_profiles.user_id"],
            name="fk_enrolments_student_id_student_profiles",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_enrolments"),
        sa.UniqueConstraint("id", "student_id", name="uq_enrolments_id_student_id"),
    )
    op.create_index(
        "uq_enrolments_student_open",
        "enrolments",
        ["student_id"],
        unique=True,
        postgresql_where=sa.text("status IN ('applied', 'admitted', 'on_hold')"),
    )

    op.create_table(
        "guardian_consents",
        _uuid_pk(),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("guardian_name", sa.String(150), nullable=True),
        sa.Column("guardian_email", postgresql.CITEXT(), nullable=False),
        sa.Column("relationship", sa.String(40), nullable=True),
        sa.Column("token_hash", sa.String(64), nullable=True),
        sa.Column("revocation_token_hash", sa.String(64), nullable=True),
        sa.Column("status", _enum("guardian_consent_status"), nullable=False),
        sa.Column(
            "scopes",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column("declarations", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("notice_version", sa.String(20), nullable=False),
        sa.Column(
            "verification_method", sa.String(40), server_default="email_link", nullable=False
        ),
        _ts("requested_at"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoke_reason", sa.Text(), nullable=True),
        sa.Column("ip_address", postgresql.INET(), nullable=True),
        _ts("created_at"),
        sa.CheckConstraint(
            "status <> 'granted' OR (decided_at IS NOT NULL AND guardian_name IS NOT NULL)",
            name=op.f("ck_guardian_consents_granted_recorded"),
        ),
        sa.CheckConstraint(
            "status <> 'revoked' OR revoked_at IS NOT NULL",
            name=op.f("ck_guardian_consents_revocation_recorded"),
        ),
        sa.CheckConstraint(
            "jsonb_typeof(scopes) = 'object'", name=op.f("ck_guardian_consents_scopes_is_object")
        ),
        sa.CheckConstraint(
            "expires_at > requested_at", name=op.f("ck_guardian_consents_expiry_after_request")
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["student_profiles.user_id"],
            name="fk_guardian_consents_student_id_student_profiles",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_guardian_consents"),
        sa.UniqueConstraint("token_hash", name="uq_guardian_consents_token_hash"),
        sa.UniqueConstraint(
            "revocation_token_hash", name="uq_guardian_consents_revocation_token_hash"
        ),
    )
    op.create_index(
        "uq_guardian_consents_student_open",
        "guardian_consents",
        ["student_id"],
        unique=True,
        postgresql_where=sa.text("status IN ('requested', 'granted')"),
    )

    op.execute(
        "GRANT SELECT, INSERT, UPDATE ON institutions, cohorts, student_profiles, "
        f"mentor_profiles, mentor_assignments, enrolments, guardian_consents TO {APP_ROLE}"
    )


def downgrade() -> None:
    op.drop_table("guardian_consents")
    op.drop_table("enrolments")
    op.drop_table("mentor_assignments")
    op.drop_table("mentor_profiles")
    op.drop_table("student_profiles")
    op.drop_table("cohorts")
    op.drop_table("institutions")
