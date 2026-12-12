"""Phase 4 (Communication Skills) tables (migration 0013; doc phase-4-implementation-plan.md §3).

Plain structured text, ratings and timestamps only: no files, media, binary or base64 columns.
Every table is scoped to one enrolment through the composite key
(enrolment_id, student_id) -> enrolments(id, student_id).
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
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAtMixin, TimestampMixin, uuid_pk
from app.models.phase3 import RepoCategory, p3_category_enum

ITEM_KEY_RE = r"^(intro|pc|iq|sc)\.[a-z0-9_.]{1,50}$"
CHECK_KEY_RE = r"^[a-z0-9_.]{1,60}$"
EXERCISE_KEYS = (
    "intro_30",
    "intro_60",
    "intro_120",
    "project_story",
    "interview_answer",
    "showcase",
    "free",
)
RESPONSE_MAX = 4000
QUESTION_MAX = 300
REFLECTION_MAX = 1500
SESSION_REFLECTION_MAX = 800
STORY_5W1H_MAX = 1500
STORY_DETAIL_MAX = 2000
SPEAKING_COLUMNS = ("pace", "tone", "clarity", "pauses", "confidence", "body_language")
ASSESSMENT_COLUMNS = (
    "introduce_self",
    "explain_projects",
    "speak_confidently",
    "explain_simply",
    "answer_questions",
    "present_honestly",
)
_ENROLMENT_FK = (["enrolment_id", "student_id"], ["enrolments.id", "enrolments.student_id"])


class AssessmentKind(StrEnum):
    BASELINE = "baseline"
    FINAL = "final"


def p4_assessment_kind_enum() -> Enum:
    return Enum(
        AssessmentKind,
        name="phase4_assessment_kind",
        values_callable=lambda e: [m.value for m in e],
        create_type=False,
        validate_strings=True,
    )


def _rating(name: str) -> CheckConstraint:
    return CheckConstraint(f"{name} BETWEEN 1 AND 5", name=f"{name}_range")


class Phase4Response(TimestampMixin, Base):
    __tablename__ = "phase4_responses"

    enrolment_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    item_key: Mapped[str] = mapped_column(String(60), primary_key=True)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    question: Mapped[str | None] = mapped_column(String(QUESTION_MAX))
    response: Mapped[str] = mapped_column(Text, nullable=False)
    reflection: Mapped[str | None] = mapped_column(String(REFLECTION_MAX))

    __table_args__ = (
        ForeignKeyConstraint(*_ENROLMENT_FK),
        CheckConstraint(f"item_key ~ '{ITEM_KEY_RE}'", name="item_key_form"),
        CheckConstraint(
            f"length(btrim(response)) BETWEEN 1 AND {RESPONSE_MAX}", name="response_length"
        ),
        Index("ix_phase4_responses_student_id", "student_id"),
    )


class Phase4ProjectStory(TimestampMixin, Base):
    __tablename__ = "phase4_project_stories"

    id: Mapped[uuid.UUID] = uuid_pk()
    enrolment_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    category: Mapped[RepoCategory] = mapped_column(p3_category_enum(), nullable=False)
    # NULL after the Phase 3 slot is cleared (ON DELETE SET NULL (repo_slot)): needs review.
    repo_slot: Mapped[int | None] = mapped_column(SmallInteger)
    repo_key: Mapped[str] = mapped_column(String(141), nullable=False)
    what: Mapped[str] = mapped_column(String(STORY_5W1H_MAX), nullable=False, server_default="")
    why: Mapped[str] = mapped_column(String(STORY_5W1H_MAX), nullable=False, server_default="")
    who: Mapped[str] = mapped_column(String(STORY_5W1H_MAX), nullable=False, server_default="")
    when_text: Mapped[str] = mapped_column(
        String(STORY_5W1H_MAX), nullable=False, server_default=""
    )
    where_text: Mapped[str] = mapped_column(
        String(STORY_5W1H_MAX), nullable=False, server_default=""
    )
    how: Mapped[str] = mapped_column(String(STORY_5W1H_MAX), nullable=False, server_default="")
    problem: Mapped[str] = mapped_column(
        String(STORY_DETAIL_MAX), nullable=False, server_default=""
    )
    dataset_source: Mapped[str] = mapped_column(
        String(STORY_DETAIL_MAX), nullable=False, server_default=""
    )
    tools: Mapped[str] = mapped_column(String(STORY_DETAIL_MAX), nullable=False, server_default="")
    methodology: Mapped[str] = mapped_column(
        String(STORY_DETAIL_MAX), nullable=False, server_default=""
    )
    challenges: Mapped[str] = mapped_column(
        String(STORY_DETAIL_MAX), nullable=False, server_default=""
    )
    solutions: Mapped[str] = mapped_column(
        String(STORY_DETAIL_MAX), nullable=False, server_default=""
    )
    results: Mapped[str] = mapped_column(
        String(STORY_DETAIL_MAX), nullable=False, server_default=""
    )
    limitations: Mapped[str] = mapped_column(
        String(STORY_DETAIL_MAX), nullable=False, server_default=""
    )
    improvements: Mapped[str] = mapped_column(
        String(STORY_DETAIL_MAX), nullable=False, server_default=""
    )
    honesty_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        ForeignKeyConstraint(*_ENROLMENT_FK),
        # Same student AND same category as the Phase 3 repository (no Phase 3 table change).
        # Clearing the Phase 3 slot nulls only repo_slot (PostgreSQL 15+ column list).
        ForeignKeyConstraint(
            ["enrolment_id", "category", "repo_slot"],
            [
                "phase3_repositories.enrolment_id",
                "phase3_repositories.category",
                "phase3_repositories.slot",
            ],
            name="fk_phase4_project_stories_repository",
            ondelete="SET NULL (repo_slot)",
        ),
        UniqueConstraint("enrolment_id", "category"),
        CheckConstraint("repo_key = lower(repo_key) AND repo_key LIKE '%/%'", name="repo_key_form"),
        Index("ix_phase4_project_stories_student_id", "student_id"),
    )


class Phase4PracticeSession(CreatedAtMixin, Base):
    __tablename__ = "phase4_practice_sessions"

    id: Mapped[uuid.UUID] = uuid_pk()
    enrolment_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    exercise_key: Mapped[str] = mapped_column(String(40), nullable=False)
    duration_seconds: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    pace: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    tone: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    clarity: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    pauses: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    confidence: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    body_language: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    reflection: Mapped[str] = mapped_column(String(SESSION_REFLECTION_MAX), nullable=False)
    confirmed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    __table_args__ = (
        ForeignKeyConstraint(*_ENROLMENT_FK),
        CheckConstraint(
            "exercise_key IN (" + ", ".join(f"'{k}'" for k in EXERCISE_KEYS) + ")",
            name="exercise_key_valid",
        ),
        CheckConstraint("duration_seconds BETWEEN 10 AND 900", name="duration_range"),
        *(_rating(c) for c in SPEAKING_COLUMNS),
        CheckConstraint(
            f"length(btrim(reflection)) BETWEEN 1 AND {SESSION_REFLECTION_MAX}",
            name="reflection_length",
        ),
        Index("ix_phase4_practice_sessions_enrolment_id", "enrolment_id", "created_at"),
        Index("ix_phase4_practice_sessions_student_id", "student_id"),
    )


class Phase4Check(Base):
    __tablename__ = "phase4_checks"

    enrolment_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    check_key: Mapped[str] = mapped_column(String(60), primary_key=True)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    completed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    __table_args__ = (
        ForeignKeyConstraint(*_ENROLMENT_FK),
        CheckConstraint(f"check_key ~ '{CHECK_KEY_RE}'", name="check_key_form"),
    )


class Phase4SelfAssessment(TimestampMixin, Base):
    __tablename__ = "phase4_self_assessments"

    enrolment_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    kind: Mapped[AssessmentKind] = mapped_column(p4_assessment_kind_enum(), primary_key=True)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    introduce_self: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    explain_projects: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    speak_confidently: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    explain_simply: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    answer_questions: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    present_honestly: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    note: Mapped[str | None] = mapped_column(String(1000))
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        ForeignKeyConstraint(*_ENROLMENT_FK),
        *(_rating(c) for c in ASSESSMENT_COLUMNS),
        # The baseline is saved only with the student's explicit confirmation.
        CheckConstraint(
            "kind <> 'baseline' OR confirmed_at IS NOT NULL", name="baseline_confirmed"
        ),
    )


__all__ = [
    "ASSESSMENT_COLUMNS",
    "EXERCISE_KEYS",
    "SPEAKING_COLUMNS",
    "AssessmentKind",
    "Phase4Check",
    "Phase4PracticeSession",
    "Phase4ProjectStory",
    "Phase4Response",
    "Phase4SelfAssessment",
]
