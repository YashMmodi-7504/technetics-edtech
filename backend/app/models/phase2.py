"""Phase 2 — Process Management (doc phase-2-implementation-plan.md §6): a student-defined
industry simulation project with milestones, recurring daily/weekly/quarterly tasks, per-period
completion records and evidence files.

Every table carries `student_id`, and composite foreign keys tie each row to its parent's owner,
so the database refuses cross-student references. Completion history is never rewritten:
archiving a task or project leaves completions and windows in place.
"""

import uuid
from datetime import date, datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKeyConstraint,
    Index,
    PrimaryKeyConstraint,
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
from app.engines.periods import Cadence

LIST_MAX = 20  # skills / tools per project
MILESTONES_MAX = 50


class ProjectStatus(StrEnum):
    ACTIVE = "active"
    ARCHIVED = "archived"


class EvidenceKind(StrEnum):
    REPORT = "report"
    IMAGE = "image"
    DASHBOARD_SCREENSHOT = "dashboard_screenshot"
    APP_SCREENSHOT = "app_screenshot"
    NOTEBOOK = "notebook"
    DATA_FILE = "data_file"
    DOCUMENT = "document"
    PRESENTATION = "presentation"
    OTHER = "other"


P2_ENUMS: tuple[tuple[type[StrEnum], str], ...] = (
    (ProjectStatus, "phase2_project_status"),
    (Cadence, "phase2_task_cadence"),
    (EvidenceKind, "phase2_evidence_kind"),
)


def p2_enum(py_enum: type[StrEnum]) -> Enum:
    return Enum(
        py_enum,
        name=dict(P2_ENUMS)[py_enum],
        values_callable=lambda e: [m.value for m in e],
        create_type=False,
        validate_strings=True,
    )


def _aligned(column: str) -> str:
    """CHECK: a date column is the start of a period of the row's cadence."""
    return (
        f"cadence = 'daily' "
        f"OR (cadence = 'weekly' AND extract(isodow from {column}) = 1) "
        f"OR (cadence = 'quarterly' AND extract(day from {column}) = 1 "
        f"AND extract(month from {column}) IN (1, 4, 7, 10))"
    )


class Phase2Project(TimestampMixin, Base):
    __tablename__ = "phase2_projects"

    id: Mapped[uuid.UUID] = uuid_pk()
    enrolment_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    source_role_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    target_role: Mapped[str] = mapped_column(String(150), nullable=False)
    title: Mapped[str] = mapped_column(String(150), nullable=False)
    problem_statement: Mapped[str | None] = mapped_column(Text)
    industry: Mapped[str | None] = mapped_column(String(100))
    dataset_source: Mapped[str | None] = mapped_column(Text)
    skills: Mapped[list[Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )
    tools: Mapped[list[Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )
    status: Mapped[ProjectStatus] = mapped_column(
        p2_enum(ProjectStatus), nullable=False, server_default="active"
    )
    started_on: Mapped[date] = mapped_column(Date, nullable=False)
    target_end_on: Mapped[date | None] = mapped_column(Date)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        ForeignKeyConstraint(
            ["enrolment_id", "student_id"], ["enrolments.id", "enrolments.student_id"]
        ),
        # The Phase 1 preferred role, when chosen (a suggestion; never required).
        ForeignKeyConstraint(
            ["source_role_id", "student_id"],
            ["phase1_student_roles.id", "phase1_student_roles.student_id"],
        ),
        UniqueConstraint("id", "student_id"),
        CheckConstraint("length(btrim(target_role)) >= 2", name="target_role_not_blank"),
        CheckConstraint("length(btrim(title)) >= 3", name="title_not_blank"),
        CheckConstraint(
            "problem_statement IS NULL OR length(problem_statement) <= 4000",
            name="problem_statement_length",
        ),
        CheckConstraint(
            "dataset_source IS NULL OR length(dataset_source) <= 1000",
            name="dataset_source_length",
        ),
        CheckConstraint(
            f"jsonb_typeof(skills) = 'array' AND jsonb_array_length(skills) <= {LIST_MAX}",
            name="skills_list",
        ),
        CheckConstraint(
            f"jsonb_typeof(tools) = 'array' AND jsonb_array_length(tools) <= {LIST_MAX}",
            name="tools_list",
        ),
        CheckConstraint(
            "target_end_on IS NULL OR target_end_on >= started_on", name="dates_ordered"
        ),
        CheckConstraint(
            "(status = 'archived') = (archived_at IS NOT NULL)", name="archived_consistent"
        ),
        Index(
            "uq_phase2_projects_one_active",
            "enrolment_id",
            unique=True,
            postgresql_where=text("status = 'active'"),
        ),
        Index("ix_phase2_projects_student_id", "student_id"),
    )


class Phase2Milestone(TimestampMixin, Base):
    __tablename__ = "phase2_milestones"

    id: Mapped[uuid.UUID] = uuid_pk()
    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    title: Mapped[str] = mapped_column(String(150), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    due_on: Mapped[date | None] = mapped_column(Date)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        ForeignKeyConstraint(
            ["project_id", "student_id"],
            ["phase2_projects.id", "phase2_projects.student_id"],
            ondelete="CASCADE",
        ),
        UniqueConstraint("project_id", "position", deferrable=True, initially="DEFERRED"),
        UniqueConstraint("id", "project_id"),
        CheckConstraint(f"position BETWEEN 1 AND {MILESTONES_MAX}", name="position_range"),
        CheckConstraint("length(btrim(title)) >= 1", name="title_not_blank"),
        CheckConstraint(
            "description IS NULL OR length(description) <= 2000", name="description_length"
        ),
    )


class Phase2Task(TimestampMixin, Base):
    """A recurring task definition (daily, weekly or quarterly)."""

    __tablename__ = "phase2_tasks"

    id: Mapped[uuid.UUID] = uuid_pk()
    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    milestone_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    cadence: Mapped[Cadence] = mapped_column(p2_enum(Cadence), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    active_from: Mapped[date] = mapped_column(Date, nullable=False)  # creation period
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        ForeignKeyConstraint(
            ["project_id", "student_id"],
            ["phase2_projects.id", "phase2_projects.student_id"],
            ondelete="CASCADE",
        ),
        # A milestone of the same project (unlinked by the API before a milestone is deleted).
        ForeignKeyConstraint(
            ["milestone_id", "project_id"],
            ["phase2_milestones.id", "phase2_milestones.project_id"],
        ),
        UniqueConstraint("id", "student_id"),
        UniqueConstraint("id", "cadence"),
        UniqueConstraint("id", "project_id"),
        CheckConstraint("length(btrim(title)) >= 1", name="title_not_blank"),
        CheckConstraint("notes IS NULL OR length(notes) <= 2000", name="notes_length"),
        CheckConstraint(_aligned("active_from"), name="active_from_aligned"),
        Index(
            "ix_phase2_tasks_project_cadence_active",
            "project_id",
            "cadence",
            postgresql_where=text("archived_at IS NULL"),
        ),
    )


class Phase2TaskWindow(Base):
    """A stretch during which a task recurs. Archiving closes the open window; restoring opens a
    new one, so earlier missed periods stay in history (doc §5.1, approved 2026-11-21)."""

    __tablename__ = "phase2_task_windows"

    id: Mapped[uuid.UUID] = uuid_pk()
    task_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    cadence: Mapped[Cadence] = mapped_column(p2_enum(Cadence), nullable=False)
    starts_on: Mapped[date] = mapped_column(Date, nullable=False)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        ForeignKeyConstraint(
            ["task_id", "student_id"],
            ["phase2_tasks.id", "phase2_tasks.student_id"],
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["task_id", "cadence"],
            ["phase2_tasks.id", "phase2_tasks.cadence"],
            name="fk_phase2_task_windows_task_id_phase2_tasks_cadence",
            ondelete="CASCADE",
        ),
        CheckConstraint(_aligned("starts_on"), name="starts_on_aligned"),
        Index(
            "uq_phase2_task_windows_one_open",
            "task_id",
            unique=True,
            postgresql_where=text("closed_at IS NULL"),
        ),
        Index("ix_phase2_task_windows_task_id", "task_id"),
    )


class Phase2TaskCompletion(Base):
    """One row per task per completed period. Tick inserts, untick deletes; never updated."""

    __tablename__ = "phase2_task_completions"

    task_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    period_start: Mapped[date] = mapped_column(Date, nullable=False)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    cadence: Mapped[Cadence] = mapped_column(p2_enum(Cadence), nullable=False)
    completed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    note: Mapped[str | None] = mapped_column(String(500))

    __table_args__ = (
        PrimaryKeyConstraint("task_id", "period_start"),
        ForeignKeyConstraint(
            ["task_id", "student_id"],
            ["phase2_tasks.id", "phase2_tasks.student_id"],
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["task_id", "cadence"],
            ["phase2_tasks.id", "phase2_tasks.cadence"],
            name="fk_phase2_task_completions_task_id_phase2_tasks_cadence",
            ondelete="CASCADE",
        ),
        CheckConstraint(_aligned("period_start"), name="period_start_aligned"),
        Index("ix_phase2_task_completions_student", "student_id", "cadence", "period_start"),
    )


class Phase2Evidence(CreatedAtMixin, Base):
    __tablename__ = "phase2_evidence"

    id: Mapped[uuid.UUID] = uuid_pk()
    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    milestone_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    task_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    kind: Mapped[EvidenceKind] = mapped_column(p2_enum(EvidenceKind), nullable=False)
    title: Mapped[str] = mapped_column(String(150), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    storage_key: Mapped[str] = mapped_column(String(300), nullable=False)
    original_name: Mapped[str] = mapped_column(String(255), nullable=False)
    detected_type: Mapped[str] = mapped_column(String(100), nullable=False)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        ForeignKeyConstraint(
            ["project_id", "student_id"],
            ["phase2_projects.id", "phase2_projects.student_id"],
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["milestone_id", "project_id"],
            ["phase2_milestones.id", "phase2_milestones.project_id"],
        ),
        ForeignKeyConstraint(
            ["task_id", "project_id"], ["phase2_tasks.id", "phase2_tasks.project_id"]
        ),
        UniqueConstraint("storage_key"),
        CheckConstraint("length(btrim(title)) >= 1", name="title_not_blank"),
        CheckConstraint(
            "description IS NULL OR length(description) <= 2000", name="description_length"
        ),
        CheckConstraint("size_bytes > 0", name="size_positive"),
        CheckConstraint("sha256 ~ '^[0-9a-f]{64}$'", name="sha256_hex"),
        Index("ix_phase2_evidence_project_created", "project_id", "created_at"),
    )


__all__ = [
    "P2_ENUMS",
    "EvidenceKind",
    "Phase2Evidence",
    "Phase2Milestone",
    "Phase2Project",
    "Phase2Task",
    "Phase2TaskCompletion",
    "Phase2TaskWindow",
    "ProjectStatus",
]
