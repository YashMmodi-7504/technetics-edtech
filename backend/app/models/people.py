"""People, admission & minors: institutions, cohorts, student/mentor profiles, mentor
assignments, enrolments, guardian consents (doc 03 §B, checklist §2).

Role-typed integrity: profile tables carry a generated constant `role` column and a composite
FK to users(id, role), so Postgres itself guarantees a student profile belongs to a student
user (and a mentor profile to a mentor). Student-owned rows reference student_profiles.
"""

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Computed,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, CITEXT, INET, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAtMixin, TimestampMixin, uuid_pk
from app.models.enums import (
    CohortStatus,
    EnrolmentStatus,
    GuardianConsentStatus,
    SectorPreference,
    UserRole,
    pg_enum,
)


class Institution(TimestampMixin, Base):
    __tablename__ = "institutions"

    id: Mapped[uuid.UUID] = uuid_pk()
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    normalized_name: Mapped[str] = mapped_column(String(255), nullable=False)
    city: Mapped[str | None] = mapped_column(String(100))
    state: Mapped[str | None] = mapped_column(String(100))
    country: Mapped[str] = mapped_column(String(2), nullable=False, server_default="IN")
    is_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")

    __table_args__ = (
        UniqueConstraint("normalized_name"),
        Index(
            "ix_institutions_normalized_name_trgm",
            "normalized_name",
            postgresql_using="gin",
            postgresql_ops={"normalized_name": "gin_trgm_ops"},
        ),
    )


class Cohort(TimestampMixin, Base):
    __tablename__ = "cohorts"

    id: Mapped[uuid.UUID] = uuid_pk()
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    start_date: Mapped[date | None] = mapped_column(Date)
    end_date: Mapped[date | None] = mapped_column(Date)
    status: Mapped[CohortStatus] = mapped_column(
        pg_enum(CohortStatus), nullable=False, server_default=CohortStatus.ACTIVE.value
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))

    __table_args__ = (
        UniqueConstraint("name"),
        CheckConstraint(
            "end_date IS NULL OR start_date IS NULL OR end_date >= start_date", name="dates_order"
        ),
    )


class StudentProfile(TimestampMixin, Base):
    __tablename__ = "student_profiles"

    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    role: Mapped[UserRole] = mapped_column(
        pg_enum(UserRole), Computed("'student'::user_role", persisted=True)
    )
    date_of_birth: Mapped[date] = mapped_column(Date, nullable=False)
    institution_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("institutions.id")
    )
    institution_name_other: Mapped[str | None] = mapped_column(String(255))
    qualification: Mapped[str | None] = mapped_column(String(80))
    specialization: Mapped[str | None] = mapped_column(String(150))
    passing_year: Mapped[int | None] = mapped_column(SmallInteger)
    preferred_sector: Mapped[SectorPreference | None] = mapped_column(pg_enum(SectorPreference))
    career_interests: Mapped[list[str]] = mapped_column(
        ARRAY(String(80)), nullable=False, server_default=text("'{}'::varchar[]")
    )
    career_interests_note: Mapped[str | None] = mapped_column(String(500))
    onboarding_step: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="1")
    onboarding_completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        ForeignKeyConstraint(["user_id", "role"], ["users.id", "users.role"], ondelete="CASCADE"),
        CheckConstraint("passing_year BETWEEN 1980 AND 2100", name="passing_year_range"),
        CheckConstraint("cardinality(career_interests) <= 10", name="career_interests_max"),
        CheckConstraint("onboarding_step BETWEEN 1 AND 3", name="onboarding_step_range"),
        CheckConstraint(
            "onboarding_completed_at IS NULL OR ("
            "num_nonnulls(institution_id, institution_name_other) = 1 "
            "AND qualification IS NOT NULL AND specialization IS NOT NULL "
            "AND passing_year IS NOT NULL AND preferred_sector IS NOT NULL)",
            name="onboarding_complete_fields",
        ),
    )


class MentorProfile(TimestampMixin, Base):
    __tablename__ = "mentor_profiles"

    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    role: Mapped[UserRole] = mapped_column(
        pg_enum(UserRole), Computed("'mentor'::user_role", persisted=True)
    )
    designation: Mapped[str | None] = mapped_column(String(120))
    expertise_summary: Mapped[str | None] = mapped_column(Text)
    max_students: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="40")

    __table_args__ = (
        ForeignKeyConstraint(["user_id", "role"], ["users.id", "users.role"], ondelete="CASCADE"),
        CheckConstraint("max_students > 0", name="max_students_positive"),
    )


class MentorAssignment(Base):
    __tablename__ = "mentor_assignments"

    id: Mapped[uuid.UUID] = uuid_pk()
    mentor_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("mentor_profiles.user_id"), nullable=False
    )
    student_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("student_profiles.user_id"), nullable=False
    )
    assigned_by: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    assigned_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    end_reason: Mapped[str | None] = mapped_column(String(200))

    __table_args__ = (
        Index(
            "uq_mentor_assignments_student_active",
            "student_id",
            unique=True,
            postgresql_where=text("ended_at IS NULL"),
        ),
        Index(
            "ix_mentor_assignments_mentor_active",
            "mentor_id",
            postgresql_where=text("ended_at IS NULL"),
        ),
        CheckConstraint("ended_at IS NULL OR ended_at >= assigned_at", name="ended_after_assigned"),
    )


class Enrolment(TimestampMixin, Base):
    """A programme run: application → admission decision → completion. Owns phase progress."""

    __tablename__ = "enrolments"

    id: Mapped[uuid.UUID] = uuid_pk()
    student_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("student_profiles.user_id"), nullable=False
    )
    cohort_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("cohorts.id")
    )
    status: Mapped[EnrolmentStatus] = mapped_column(pg_enum(EnrolmentStatus), nullable=False)
    applied_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    decided_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decision_note: Mapped[str | None] = mapped_column(Text)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    withdrawn_reason: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (
        # Target of composite consistency FKs (enrolment_id, student_id) from child rows.
        UniqueConstraint("id", "student_id"),
        Index(
            "uq_enrolments_student_open",
            "student_id",
            unique=True,
            postgresql_where=text("status IN ('applied', 'admitted', 'on_hold')"),
        ),
        CheckConstraint(
            "status NOT IN ('admitted', 'rejected', 'on_hold') "
            "OR (decided_by IS NOT NULL AND decided_at IS NOT NULL)",
            name="decision_recorded",
        ),
        CheckConstraint(
            "status <> 'completed' OR completed_at IS NOT NULL", name="completion_recorded"
        ),
    )


class GuardianConsent(CreatedAtMixin, Base):
    """Parent/guardian consent for a student under 18, with scopes.

    `verification_method='email_link'` is NOT treated as legally sufficient on its own:
    production launch is gated on `legal.guardian_consent_method_approved` (doc 14 §0).
    """

    __tablename__ = "guardian_consents"

    id: Mapped[uuid.UUID] = uuid_pk()
    student_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("student_profiles.user_id"), nullable=False
    )
    guardian_name: Mapped[str | None] = mapped_column(String(150))
    guardian_email: Mapped[str] = mapped_column(CITEXT, nullable=False)
    relationship: Mapped[str | None] = mapped_column(String(40))
    token_hash: Mapped[str | None] = mapped_column(String(64))
    revocation_token_hash: Mapped[str | None] = mapped_column(String(64))
    status: Mapped[GuardianConsentStatus] = mapped_column(
        pg_enum(GuardianConsentStatus), nullable=False
    )
    scopes: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    declarations: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    notice_version: Mapped[str] = mapped_column(String(20), nullable=False)
    verification_method: Mapped[str] = mapped_column(
        String(40), nullable=False, server_default="email_link"
    )
    requested_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoke_reason: Mapped[str | None] = mapped_column(Text)
    ip_address: Mapped[str | None] = mapped_column(INET)

    __table_args__ = (
        UniqueConstraint("token_hash"),
        UniqueConstraint("revocation_token_hash"),
        Index(
            "uq_guardian_consents_student_open",
            "student_id",
            unique=True,
            postgresql_where=text("status IN ('requested', 'granted')"),
        ),
        CheckConstraint(
            "status <> 'granted' OR (decided_at IS NOT NULL AND guardian_name IS NOT NULL)",
            name="granted_recorded",
        ),
        CheckConstraint(
            "status <> 'revoked' OR revoked_at IS NOT NULL", name="revocation_recorded"
        ),
        CheckConstraint("jsonb_typeof(scopes) = 'object'", name="scopes_is_object"),
        CheckConstraint("expires_at > requested_at", name="expiry_after_request"),
    )
