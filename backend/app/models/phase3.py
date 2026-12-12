"""Phase 3 — Digital Footprint (doc phase-3-implementation-plan.md §5).

- phase3_step_progress: optional progress checkboxes for the six instruction steps.
- phase3_repositories: the student's GitHub repository links (10 SQL, 10 Python, 10 Power BI):
  a project title and the canonical repository URL only. No files, screenshots, LinkedIn URLs or
  project outputs are stored.
"""

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKeyConstraint,
    Index,
    SmallInteger,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, uuid_pk
from app.engines.github_links import CANONICAL_RE, TITLE_MAX, TITLE_MIN

SLOTS_PER_CATEGORY = 10
STEP_KEYS = (
    "footprint_why",
    "github_profile",
    "sql_projects",
    "python_projects",
    "power_bi_projects",
    "linkedin_sharing",
)


class RepoCategory(StrEnum):
    SQL = "sql"
    PYTHON = "python"
    POWER_BI = "power_bi"


def p3_category_enum() -> Enum:
    return Enum(
        RepoCategory,
        name="phase3_repo_category",
        values_callable=lambda e: [m.value for m in e],
        create_type=False,
        validate_strings=True,
    )


class Phase3StepProgress(Base):
    __tablename__ = "phase3_step_progress"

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


class Phase3Repository(TimestampMixin, Base):
    __tablename__ = "phase3_repositories"

    id: Mapped[uuid.UUID] = uuid_pk()
    enrolment_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    category: Mapped[RepoCategory] = mapped_column(p3_category_enum(), nullable=False)
    slot: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    title: Mapped[str] = mapped_column(String(TITLE_MAX), nullable=False)
    url: Mapped[str] = mapped_column(String(200), nullable=False)
    repo_key: Mapped[str] = mapped_column(String(141), nullable=False)
    validator_version: Mapped[str] = mapped_column(String(20), nullable=False)

    __table_args__ = (
        ForeignKeyConstraint(
            ["enrolment_id", "student_id"], ["enrolments.id", "enrolments.student_id"]
        ),
        UniqueConstraint("enrolment_id", "category", "slot"),
        # The same repository cannot be used twice within one student's 30 links.
        UniqueConstraint("enrolment_id", "repo_key"),
        CheckConstraint(f"slot BETWEEN 1 AND {SLOTS_PER_CATEGORY}", name="slot_range"),
        CheckConstraint(
            f"length(btrim(title)) BETWEEN {TITLE_MIN} AND {TITLE_MAX}", name="title_length"
        ),
        CheckConstraint(f"url ~ '{CANONICAL_RE}'", name="url_canonical"),
        CheckConstraint("repo_key = lower(repo_key) AND repo_key LIKE '%/%'", name="repo_key_form"),
        Index("ix_phase3_repositories_student_id", "student_id"),
    )


__all__ = [
    "SLOTS_PER_CATEGORY",
    "STEP_KEYS",
    "Phase3Repository",
    "Phase3StepProgress",
    "RepoCategory",
]
