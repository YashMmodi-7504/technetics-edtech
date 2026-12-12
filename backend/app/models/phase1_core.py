"""Phase 1 — Core Skills (corrected requirements, 2026-11-21): the student's own research
journey. See documentation/phase-1-implementation-plan.md §4.

- phase1_student_roles: the 20 roles, extracted from the student's approved consolidated PDF.
- phase1_role_findings: top 5 skills + top 5 tools per role (the student's Master Prompt 2
  analysis, extracted from the PDF); the student marks core skills of the preferred role.
- phase1_role_listings: every company/job record extracted from the approved PDF (evidence).
- phase1_step_progress: self-reported completion of external activities (checkboxes only).
- phase1_pdf_submissions: consolidated research PDF + deterministic validation result.
"""

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAtMixin, TimestampMixin, uuid_pk
from app.models.enums_p1 import SkillKind, p1_enum

ROLE_LIMIT = 20
FINDINGS_PER_KIND = 5
LISTINGS_PER_ROLE_MAX = 100
COMPANY_MAX = 200
JOB_TITLE_MAX = 200
DESCRIPTION_MAX = 20000
KEY_SKILLS_MAX = 4000
STEP_KEYS = (
    "academic_background",
    "roles_discovered",
    "job_portal_profile",
    "research_started",
    "listings_collected",
    "documents_prepared",
    "all_roles_researched",
    "roles_analysed",
    "findings",
)


class PdfSubmissionStatus(StrEnum):
    UNDER_VALIDATION = "under_validation"
    REJECTED = "rejected"
    APPROVED = "approved"


def _status_enum() -> Enum:
    return Enum(
        PdfSubmissionStatus,
        name="pdf_submission_status",
        values_callable=lambda e: [m.value for m in e],
        create_type=False,
        validate_strings=True,
    )


class Phase1StudentRole(TimestampMixin, Base):
    __tablename__ = "phase1_student_roles"

    id: Mapped[uuid.UUID] = uuid_pk()
    enrolment_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    sequence: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    title: Mapped[str] = mapped_column(String(150), nullable=False)
    eligibility: Mapped[str | None] = mapped_column(String(30))
    notes: Mapped[str | None] = mapped_column(Text)
    research_completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_preferred: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")

    __table_args__ = (
        ForeignKeyConstraint(
            ["enrolment_id", "student_id"], ["enrolments.id", "enrolments.student_id"]
        ),
        UniqueConstraint("enrolment_id", "sequence"),
        UniqueConstraint("id", "student_id"),  # target of phase1_role_listings' ownership FK
        CheckConstraint(f"sequence BETWEEN 1 AND {ROLE_LIMIT}", name="sequence_range"),
        CheckConstraint("length(btrim(title)) >= 2", name="title_not_blank"),
        CheckConstraint(
            "eligibility IS NULL OR eligibility IN ('direct', 'additional_qualification')",
            name="eligibility_valid",
        ),
        Index(
            "uq_phase1_student_roles_title",
            "enrolment_id",
            text("lower(btrim(title))"),
            unique=True,
        ),
        Index(
            "uq_phase1_student_roles_preferred",
            "enrolment_id",
            unique=True,
            postgresql_where=text("is_preferred"),
        ),
        Index("ix_phase1_student_roles_student_id", "student_id"),
    )


class Phase1RoleFinding(CreatedAtMixin, Base):
    __tablename__ = "phase1_role_findings"

    id: Mapped[uuid.UUID] = uuid_pk()
    student_role_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("phase1_student_roles.id", ondelete="CASCADE"),
        nullable=False,
    )
    kind: Mapped[SkillKind] = mapped_column(p1_enum(SkillKind), nullable=False)
    rank: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    is_core: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")

    __table_args__ = (
        UniqueConstraint("student_role_id", "kind", "rank"),
        CheckConstraint(f"rank BETWEEN 1 AND {FINDINGS_PER_KIND}", name="rank_range"),
        CheckConstraint("length(btrim(name)) >= 1", name="name_not_blank"),
        Index(
            "uq_phase1_role_findings_name",
            "student_role_id",
            "kind",
            text("lower(btrim(name))"),
            unique=True,
        ),
    )


class Phase1RoleListing(CreatedAtMixin, Base):
    """A company/job record extracted from an approved consolidated PDF. Insert-only."""

    __tablename__ = "phase1_role_listings"

    id: Mapped[uuid.UUID] = uuid_pk()
    student_role_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    submission_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("phase1_pdf_submissions.id"), nullable=False
    )
    listing_no: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    company_name: Mapped[str] = mapped_column(String(COMPANY_MAX), nullable=False)
    job_title: Mapped[str] = mapped_column(String(JOB_TITLE_MAX), nullable=False)
    job_description: Mapped[str] = mapped_column(Text, nullable=False)
    key_skills: Mapped[str] = mapped_column(Text, nullable=False)
    page_number: Mapped[int] = mapped_column(Integer, nullable=False)
    # SHA-256 of the normalised "company|job title|description" (the validator's duplicate rule).
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)

    __table_args__ = (
        # The listing's student must be its role's student.
        ForeignKeyConstraint(
            ["student_role_id", "student_id"],
            ["phase1_student_roles.id", "phase1_student_roles.student_id"],
            ondelete="CASCADE",
        ),
        UniqueConstraint("student_role_id", "listing_no"),
        UniqueConstraint("student_role_id", "content_hash"),
        CheckConstraint(
            f"listing_no BETWEEN 1 AND {LISTINGS_PER_ROLE_MAX}", name="listing_no_range"
        ),
        CheckConstraint("length(btrim(company_name)) >= 1", name="company_not_blank"),
        CheckConstraint("length(btrim(job_title)) >= 1", name="job_title_not_blank"),
        CheckConstraint(
            f"length(btrim(job_description)) BETWEEN 1 AND {DESCRIPTION_MAX}",
            name="description_length",
        ),
        CheckConstraint(
            f"length(btrim(key_skills)) BETWEEN 1 AND {KEY_SKILLS_MAX}", name="key_skills_length"
        ),
        CheckConstraint("page_number >= 1", name="page_positive"),
        CheckConstraint("content_hash ~ '^[0-9a-f]{64}$'", name="content_hash_hex"),
        Index("ix_phase1_role_listings_student_id", "student_id"),
        Index("ix_phase1_role_listings_submission_id", "submission_id"),
    )


class Phase1StepProgress(Base):
    __tablename__ = "phase1_step_progress"

    enrolment_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    step_key: Mapped[str] = mapped_column(String(40), primary_key=True)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    completed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    __table_args__ = (
        ForeignKeyConstraint(
            ["enrolment_id", "student_id"], ["enrolments.id", "enrolments.student_id"]
        ),
        CheckConstraint(
            "step_key IN (" + ", ".join(f"'{k}'" for k in STEP_KEYS) + ")", name="step_key_valid"
        ),
    )


class Phase1PdfSubmission(TimestampMixin, Base):
    __tablename__ = "phase1_pdf_submissions"

    id: Mapped[uuid.UUID] = uuid_pk()
    enrolment_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    attempt_no: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[PdfSubmissionStatus] = mapped_column(_status_enum(), nullable=False)
    storage_key: Mapped[str] = mapped_column(String(300), nullable=False)
    original_name: Mapped[str] = mapped_column(String(255), nullable=False)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    page_count: Mapped[int | None] = mapped_column(Integer)
    submitted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    validated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    validation_report: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    errors: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )
    warnings: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )
    validator_version: Mapped[str | None] = mapped_column(String(20))

    __table_args__ = (
        ForeignKeyConstraint(
            ["enrolment_id", "student_id"], ["enrolments.id", "enrolments.student_id"]
        ),
        UniqueConstraint("enrolment_id", "attempt_no"),
        UniqueConstraint("storage_key"),
        CheckConstraint("size_bytes > 0", name="size_positive"),
        CheckConstraint("attempt_no >= 1", name="attempt_positive"),
        CheckConstraint(
            "status = 'under_validation' OR (validated_at IS NOT NULL "
            "AND validation_report IS NOT NULL AND validator_version IS NOT NULL)",
            name="validation_recorded",
        ),
        CheckConstraint(
            "status <> 'approved' OR jsonb_array_length(errors) = 0", name="approved_has_no_errors"
        ),
        Index(
            "uq_phase1_pdf_submissions_approved",
            "enrolment_id",
            unique=True,
            postgresql_where=text("status = 'approved'"),
        ),
        Index("ix_phase1_pdf_submissions_student", "student_id", text("submitted_at DESC")),
    )
