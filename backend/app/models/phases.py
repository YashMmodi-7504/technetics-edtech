"""Phase framework: phase_settings, phase_requirements, student_phase_progress, phase_reviews
(doc 03 §F, doc 05 §1, checklist §2).

Status changes on student_phase_progress are guarded by a database trigger: only
transactions that set `app.phase_engine = 'on'` (done exclusively by PhaseService) may insert
rows or change `status`. phase_reviews is append-only.
"""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAtMixin, TimestampMixin, uuid_pk
from app.models.enums import (
    CompletionMode,
    DeadlinePolicy,
    PhaseReviewAction,
    PhaseStatus,
    UserRole,
    pg_enum,
)

PHASE_RANGE = "phase_number BETWEEN 1 AND 4"


class PhaseSetting(TimestampMixin, Base):
    """Duration and deadline policy, global (career_role_id NULL) or per role.

    The FK on career_role_id is added by migration 0007 together with career_roles.
    """

    __tablename__ = "phase_settings"

    id: Mapped[uuid.UUID] = uuid_pk()
    phase_number: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    career_role_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("career_roles.id")
    )
    duration_days: Mapped[int | None] = mapped_column(SmallInteger)
    deadline_policy: Mapped[DeadlinePolicy] = mapped_column(
        pg_enum(DeadlinePolicy), nullable=False, server_default=DeadlinePolicy.SOFT.value
    )
    grace_days: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    allow_early_completion: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="true"
    )
    max_extension_days: Mapped[int] = mapped_column(
        SmallInteger, nullable=False, server_default="30"
    )
    updated_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))

    __table_args__ = (
        CheckConstraint(PHASE_RANGE, name="phase_number_range"),
        CheckConstraint(
            "duration_days IS NULL OR duration_days BETWEEN 1 AND 730", name="duration_range"
        ),
        CheckConstraint("grace_days BETWEEN 0 AND 60", name="grace_range"),
        CheckConstraint("max_extension_days BETWEEN 0 AND 365", name="max_extension_range"),
        Index(
            "uq_phase_settings_global",
            "phase_number",
            unique=True,
            postgresql_where=text("career_role_id IS NULL"),
        ),
        Index(
            "uq_phase_settings_role",
            "phase_number",
            "career_role_id",
            unique=True,
            postgresql_where=text("career_role_id IS NOT NULL"),
        ),
    )


class PhaseRequirement(TimestampMixin, Base):
    """Configurable completion requirements. Created empty in M1; populated in M2."""

    __tablename__ = "phase_requirements"

    id: Mapped[uuid.UUID] = uuid_pk()
    phase_number: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    code: Mapped[str] = mapped_column(String(60), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    evaluator: Mapped[str] = mapped_column(String(60), nullable=False)
    params: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    is_mandatory: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    weight: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, server_default="1")
    sort_order: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    is_system: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    updated_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))

    __table_args__ = (
        UniqueConstraint("phase_number", "code"),
        CheckConstraint(PHASE_RANGE, name="phase_number_range"),
        CheckConstraint("weight > 0", name="weight_positive"),
        CheckConstraint("NOT is_system OR (is_active AND is_mandatory)", name="system_locked"),
    )


class StudentPhaseProgress(TimestampMixin, Base):
    __tablename__ = "student_phase_progress"

    id: Mapped[uuid.UUID] = uuid_pk()
    enrolment_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    phase_number: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    status: Mapped[PhaseStatus] = mapped_column(pg_enum(PhaseStatus), nullable=False)
    completion_mode: Mapped[CompletionMode | None] = mapped_column(pg_enum(CompletionMode))
    progress_pct: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, server_default="0")
    unlocked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    settings_snapshot: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id")
    )
    last_evaluated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    row_version: Mapped[int] = mapped_column(Integer, nullable=False, server_default="1")

    __table_args__ = (
        # Consistency: the student must be the enrolment's student.
        ForeignKeyConstraint(
            ["enrolment_id", "student_id"], ["enrolments.id", "enrolments.student_id"]
        ),
        UniqueConstraint("enrolment_id", "phase_number"),
        CheckConstraint(PHASE_RANGE, name="phase_number_range"),
        CheckConstraint("progress_pct BETWEEN 0 AND 100", name="progress_range"),
        CheckConstraint(
            "status <> 'completed' OR (completed_at IS NOT NULL AND completion_mode IS NOT NULL "
            "AND (completed_by IS NOT NULL OR completion_mode = 'automated_validation'))",
            name="completion_recorded",
        ),
        CheckConstraint("status = 'locked' OR unlocked_at IS NOT NULL", name="unlock_recorded"),
        Index("ix_student_phase_progress_student_id", "student_id"),
        Index("ix_student_phase_progress_phase_status", "phase_number", "status"),
        Index(
            "ix_student_phase_progress_due_open",
            "due_at",
            postgresql_where=text("status IN ('in_progress', 'changes_requested')"),
        ),
    )


class PhaseReview(CreatedAtMixin, Base):
    """Append-only history of every phase transition and override."""

    __tablename__ = "phase_reviews"

    id: Mapped[uuid.UUID] = uuid_pk()
    progress_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("student_phase_progress.id"), nullable=False
    )
    action: Mapped[PhaseReviewAction] = mapped_column(pg_enum(PhaseReviewAction), nullable=False)
    from_status: Mapped[PhaseStatus | None] = mapped_column(pg_enum(PhaseStatus))
    to_status: Mapped[PhaseStatus] = mapped_column(pg_enum(PhaseStatus), nullable=False)
    actor_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    actor_role: Mapped[UserRole | None] = mapped_column(pg_enum(UserRole))
    comment: Mapped[str | None] = mapped_column(Text)
    requirement_snapshot: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )

    __table_args__ = (
        CheckConstraint(
            "action NOT IN ('changes_requested', 'override_completed', 'reopened') "
            "OR length(comment) >= 20",
            name="comment_required",
        ),
        Index("ix_phase_reviews_progress_created", "progress_id", "created_at"),
    )
