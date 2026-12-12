"""Career discovery & roadmap + AI call log: recommendation_runs, career_recommendations,
career_selections, roadmaps, roadmap_items, ai_generations (doc 03 §E, §K).

`method` records how a recommendation run or roadmap was produced: `ai` only when an AI
provider actually generated it (with an ai_generations row), otherwise `rule_based`. The DB
forbids an `ai` record without its generation log.
"""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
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
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAtMixin, TimestampMixin, uuid_pk
from app.models.enums_p1 import (
    ContentOrigin,
    GenerationMethod,
    GenStatus,
    ItemStatus,
    PriorityLevel,
    RoadmapItemType,
    RoadmapStatus,
    SelectionStatus,
    p1_enum,
)


class AIGeneration(CreatedAtMixin, Base):
    """Every AI provider call (provider-neutral). Requests are stored redacted."""

    __tablename__ = "ai_generations"

    id: Mapped[uuid.UUID] = uuid_pk()
    task: Mapped[str] = mapped_column(String(60), nullable=False)
    provider: Mapped[str] = mapped_column(String(30), nullable=False)
    model: Mapped[str] = mapped_column(String(80), nullable=False)
    prompt_version: Mapped[str] = mapped_column(String(30), nullable=False)
    status: Mapped[GenStatus] = mapped_column(p1_enum(GenStatus), nullable=False)
    input_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    request_redacted: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    response: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    finish_reason: Mapped[str | None] = mapped_column(String(30))
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    cost_usd: Mapped[Decimal | None] = mapped_column(Numeric(12, 6))
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    error: Mapped[str | None] = mapped_column(Text)
    requested_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id")
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        Index("ix_ai_generations_task_created", "task", text("created_at DESC")),
        Index("ix_ai_generations_created_at", "created_at"),
    )


class RecommendationRun(CreatedAtMixin, Base):
    __tablename__ = "recommendation_runs"

    id: Mapped[uuid.UUID] = uuid_pk()
    student_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("student_profiles.user_id"), nullable=False
    )
    status: Mapped[GenStatus] = mapped_column(p1_enum(GenStatus), nullable=False)
    method: Mapped[GenerationMethod] = mapped_column(p1_enum(GenerationMethod), nullable=False)
    profile_snapshot: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    eligible_role_ids: Mapped[list[uuid.UUID]] = mapped_column(
        ARRAY(UUID(as_uuid=True)), nullable=False, server_default=text("'{}'::uuid[]")
    )
    ai_generation_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("ai_generations.id")
    )
    error_code: Mapped[str | None] = mapped_column(String(60))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint("method <> 'ai' OR ai_generation_id IS NOT NULL", name="ai_is_logged"),
        Index("ix_recommendation_runs_student_created", "student_id", text("created_at DESC")),
    )


class CareerRecommendation(Base):
    __tablename__ = "career_recommendations"

    id: Mapped[uuid.UUID] = uuid_pk()
    run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("recommendation_runs.id", ondelete="CASCADE"), nullable=False
    )
    career_role_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("career_roles.id"), nullable=False
    )
    rank: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    fit_score: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
    rationale: Mapped[str] = mapped_column(Text, nullable=False)
    matching_factors: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False)
    gaps: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False)
    viewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        UniqueConstraint("run_id", "rank"),
        UniqueConstraint("run_id", "career_role_id"),
        CheckConstraint("rank BETWEEN 1 AND 20", name="rank_range"),
        CheckConstraint("fit_score BETWEEN 0 AND 100", name="fit_score_range"),
    )


class CareerSelection(Base):
    __tablename__ = "career_selections"

    id: Mapped[uuid.UUID] = uuid_pk()
    enrolment_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    student_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    career_role_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("career_roles.id"), nullable=False
    )
    recommendation_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("career_recommendations.id")
    )
    status: Mapped[SelectionStatus] = mapped_column(p1_enum(SelectionStatus), nullable=False)
    reason: Mapped[str | None] = mapped_column(Text)
    requested_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    decided_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        ForeignKeyConstraint(
            ["enrolment_id", "student_id"], ["enrolments.id", "enrolments.student_id"]
        ),
        Index(
            "uq_career_selections_student_active",
            "student_id",
            unique=True,
            postgresql_where=text("status = 'active'"),
        ),
    )


class Roadmap(TimestampMixin, Base):
    __tablename__ = "roadmaps"

    id: Mapped[uuid.UUID] = uuid_pk()
    student_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("student_profiles.user_id"), nullable=False
    )
    career_selection_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("career_selections.id"), nullable=False
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[RoadmapStatus] = mapped_column(p1_enum(RoadmapStatus), nullable=False)
    method: Mapped[GenerationMethod] = mapped_column(p1_enum(GenerationMethod), nullable=False)
    private_analysis_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("role_market_analyses.id")
    )
    government_analysis_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("role_market_analyses.id")
    )
    summary: Mapped[str | None] = mapped_column(Text)
    ai_generation_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("ai_generations.id")
    )
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        UniqueConstraint("student_id", "version"),
        CheckConstraint("method <> 'ai' OR ai_generation_id IS NOT NULL", name="ai_is_logged"),
        CheckConstraint(
            "num_nonnulls(private_analysis_id, government_analysis_id) >= 1",
            name="grounded_in_analysis",
        ),
        Index(
            "uq_roadmaps_student_active",
            "student_id",
            unique=True,
            postgresql_where=text("status = 'active'"),
        ),
    )


class RoadmapItem(TimestampMixin, Base):
    __tablename__ = "roadmap_items"

    id: Mapped[uuid.UUID] = uuid_pk()
    roadmap_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("roadmaps.id", ondelete="CASCADE"), nullable=False
    )
    item_type: Mapped[RoadmapItemType] = mapped_column(p1_enum(RoadmapItemType), nullable=False)
    skill_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("skills.id"))
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    sequence: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    priority: Mapped[PriorityLevel] = mapped_column(p1_enum(PriorityLevel), nullable=False)
    target_week: Mapped[int | None] = mapped_column(SmallInteger)
    phase_number: Mapped[int | None] = mapped_column(SmallInteger)
    origin: Mapped[ContentOrigin] = mapped_column(p1_enum(ContentOrigin), nullable=False)
    last_edited_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id")
    )
    status: Mapped[ItemStatus] = mapped_column(
        p1_enum(ItemStatus), nullable=False, server_default=ItemStatus.NOT_STARTED.value
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        UniqueConstraint("roadmap_id", "sequence"),
        CheckConstraint("target_week IS NULL OR target_week >= 1", name="target_week_positive"),
        CheckConstraint("phase_number IS NULL OR phase_number BETWEEN 1 AND 4", name="phase_range"),
    )
