"""Catalog: career_roles, skills, career_role_skills (doc 03 §C). Skill aliases are deferred."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, uuid_pk
from app.models.enums_p1 import (
    ContentOrigin,
    RoleSkillSource,
    RoleStatus,
    Sector,
    SkillImportance,
    SkillKind,
    p1_enum,
)


class CareerRole(TimestampMixin, Base):
    __tablename__ = "career_roles"

    id: Mapped[uuid.UUID] = uuid_pk()
    slug: Mapped[str] = mapped_column(String(120), nullable=False)
    title: Mapped[str] = mapped_column(String(150), nullable=False)
    sector: Mapped[Sector] = mapped_column(p1_enum(Sector), nullable=False)
    summary: Mapped[str] = mapped_column(String(500), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    eligibility_text: Mapped[str] = mapped_column(Text, nullable=False)
    # {qualifications: [codes], specializations: [names], related_interests: [codes]}
    eligibility_criteria: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    industries: Mapped[list[str]] = mapped_column(
        ARRAY(String(80)), nullable=False, server_default=text("'{}'::varchar[]")
    )
    growth_path: Mapped[str | None] = mapped_column(Text)
    status: Mapped[RoleStatus] = mapped_column(
        p1_enum(RoleStatus), nullable=False, server_default=RoleStatus.DRAFT.value
    )
    # ai_generated = drafted content "pending Technetics review" until staff edit it.
    origin: Mapped[ContentOrigin] = mapped_column(p1_enum(ContentOrigin), nullable=False)
    ai_generation_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("ai_generations.id")
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    published_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id")
    )
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        UniqueConstraint("slug"),
        CheckConstraint(
            "jsonb_typeof(eligibility_criteria) = 'object'", name="eligibility_is_object"
        ),
        CheckConstraint(
            "status <> 'published' OR (published_at IS NOT NULL)", name="publication_recorded"
        ),
        Index("ix_career_roles_status_sector", "status", "sector"),
    )


class Skill(TimestampMixin, Base):
    """Skills and tools share one taxonomy (`kind`)."""

    __tablename__ = "skills"

    id: Mapped[uuid.UUID] = uuid_pk()
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    normalized_name: Mapped[str] = mapped_column(String(120), nullable=False)
    kind: Mapped[SkillKind] = mapped_column(p1_enum(SkillKind), nullable=False)
    category: Mapped[str | None] = mapped_column(String(60))
    description: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")

    __table_args__ = (
        UniqueConstraint("normalized_name"),
        Index("ix_skills_kind_category", "kind", "category"),
    )


class CareerRoleSkill(TimestampMixin, Base):
    __tablename__ = "career_role_skills"

    career_role_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("career_roles.id", ondelete="CASCADE"), primary_key=True
    )
    skill_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("skills.id"), primary_key=True
    )
    importance: Mapped[SkillImportance] = mapped_column(p1_enum(SkillImportance), nullable=False)
    rank: Mapped[int | None] = mapped_column(SmallInteger)
    # Per-role portfolio target (decision 8): default 10 for core skills/tools; NULL = none.
    portfolio_target_count: Mapped[int | None] = mapped_column(SmallInteger)
    source: Mapped[RoleSkillSource] = mapped_column(p1_enum(RoleSkillSource), nullable=False)
    analysis_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("role_market_analyses.id")
    )
    updated_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))

    __table_args__ = (
        CheckConstraint(
            "portfolio_target_count IS NULL OR portfolio_target_count BETWEEN 1 AND 50",
            name="portfolio_target_range",
        ),
        Index("ix_career_role_skills_skill_id", "skill_id"),
    )
