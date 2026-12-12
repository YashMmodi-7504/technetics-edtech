"""Market research: organizations, research_sources, job_listings, job_listing_roles,
job_listing_skills, role_market_analyses, analysis_listings (doc 03 §D, doc 08).

Deferred in the 48-hour scope: research_runs (API connectors, CSV import),
government_recruitment_details, unmapped_skill_terms. The listing model keeps every field the
connectors and AI extraction will need, so they can be added without restructuring.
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
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAtMixin, TimestampMixin, uuid_pk
from app.models.enums_p1 import (
    AnalysisStatus,
    DisplayPolicy,
    ExtractionActor,
    ExtractionStatus,
    ListingVerification,
    MarketSegment,
    Relevance,
    SourceType,
    p1_enum,
)


class Organization(TimestampMixin, Base):
    __tablename__ = "organizations"

    id: Mapped[uuid.UUID] = uuid_pk()
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    normalized_name: Mapped[str] = mapped_column(String(255), nullable=False)
    org_type: Mapped[str] = mapped_column(
        String(30), nullable=False, server_default="private_company"
    )
    website: Mapped[str | None] = mapped_column(Text)
    official_domains: Mapped[list[str]] = mapped_column(
        ARRAY(String(255)), nullable=False, server_default=text("'{}'::varchar[]")
    )
    industry: Mapped[str | None] = mapped_column(String(120))
    is_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")

    __table_args__ = (
        UniqueConstraint("normalized_name"),
        CheckConstraint(
            "org_type IN ('private_company', 'government_body', 'psu', 'other')",
            name="org_type_valid",
        ),
        CheckConstraint("website IS NULL OR website ~ '^https://'", name="website_https"),
    )


class ResearchSource(TimestampMixin, Base):
    __tablename__ = "research_sources"

    id: Mapped[uuid.UUID] = uuid_pk()
    code: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    source_type: Mapped[SourceType] = mapped_column(p1_enum(SourceType), nullable=False)
    market_segment: Mapped[MarketSegment] = mapped_column(p1_enum(MarketSegment), nullable=False)
    terms_url: Mapped[str | None] = mapped_column(Text)
    attribution_text: Mapped[str | None] = mapped_column(String(300))
    display_policy: Mapped[DisplayPolicy] = mapped_column(p1_enum(DisplayPolicy), nullable=False)
    retention_days: Mapped[int | None] = mapped_column(Integer)
    terms_reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    terms_reviewed_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id")
    )
    is_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")

    __table_args__ = (
        UniqueConstraint("code"),
        # An API source can never be enabled without a recorded licence/terms review (decision 8).
        CheckConstraint(
            "source_type <> 'api' OR NOT is_enabled OR terms_reviewed_at IS NOT NULL",
            name="api_requires_terms_review",
        ),
    )


class JobListing(TimestampMixin, Base):
    __tablename__ = "job_listings"

    id: Mapped[uuid.UUID] = uuid_pk()
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("organizations.id"), nullable=False
    )
    source_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("research_sources.id"), nullable=False
    )
    external_id: Mapped[str | None] = mapped_column(String(200))
    source_url: Mapped[str] = mapped_column(Text, nullable=False)
    first_retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    location: Mapped[str | None] = mapped_column(String(200))
    employment_type: Mapped[str | None] = mapped_column(String(40))
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    verification_status: Mapped[ListingVerification] = mapped_column(
        p1_enum(ListingVerification),
        nullable=False,
        server_default=ListingVerification.UNVERIFIED.value,
    )
    rejection_reason: Mapped[str | None] = mapped_column(String(300))
    verified_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id")
    )
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    extraction_status: Mapped[ExtractionStatus] = mapped_column(
        p1_enum(ExtractionStatus), nullable=False, server_default=ExtractionStatus.PENDING.value
    )
    entered_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))

    __table_args__ = (
        UniqueConstraint("content_hash"),
        CheckConstraint("source_url ~ '^https://'", name="source_url_https"),
        CheckConstraint("length(description) >= 50", name="description_min_length"),
        CheckConstraint("last_retrieved_at >= first_retrieved_at", name="retrieval_order"),
        CheckConstraint(
            "verification_status <> 'verified' "
            "OR (verified_by IS NOT NULL AND verified_at IS NOT NULL)",
            name="verification_recorded",
        ),
        Index(
            "uq_job_listings_source_external",
            "source_id",
            "external_id",
            unique=True,
            postgresql_where=text("external_id IS NOT NULL"),
        ),
        Index("ix_job_listings_source_status", "source_id", "verification_status"),
        Index("ix_job_listings_organization_id", "organization_id"),
    )


class JobListingRole(CreatedAtMixin, Base):
    __tablename__ = "job_listing_roles"

    listing_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("job_listings.id", ondelete="CASCADE"), primary_key=True
    )
    career_role_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("career_roles.id"), primary_key=True
    )
    relevance: Mapped[Relevance] = mapped_column(
        p1_enum(Relevance), nullable=False, server_default=Relevance.PRIMARY.value
    )
    linked_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))

    __table_args__ = (Index("ix_job_listing_roles_career_role_id", "career_role_id"),)


class JobListingSkill(CreatedAtMixin, Base):
    __tablename__ = "job_listing_skills"

    listing_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("job_listings.id", ondelete="CASCADE"), primary_key=True
    )
    skill_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("skills.id"), primary_key=True
    )
    # For admin tagging the evidence is the staff member's tag; AI extraction will store a quote.
    evidence_quote: Mapped[str | None] = mapped_column(String(500))
    confidence: Mapped[Decimal | None] = mapped_column(Numeric(3, 2))
    origin: Mapped[ExtractionActor] = mapped_column(p1_enum(ExtractionActor), nullable=False)
    tagged_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    ai_generation_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("ai_generations.id")
    )

    __table_args__ = (
        CheckConstraint(
            "confidence IS NULL OR confidence BETWEEN 0 AND 1", name="confidence_range"
        ),
        CheckConstraint(
            "origin <> 'ai' OR (evidence_quote IS NOT NULL AND ai_generation_id IS NOT NULL)",
            name="ai_extraction_has_evidence",
        ),
        CheckConstraint("origin <> 'admin' OR tagged_by IS NOT NULL", name="admin_tag_attributed"),
        Index("ix_job_listing_skills_skill_id", "skill_id"),
    )


class RoleMarketAnalysis(CreatedAtMixin, Base):
    __tablename__ = "role_market_analyses"

    id: Mapped[uuid.UUID] = uuid_pk()
    career_role_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("career_roles.id"), nullable=False
    )
    market_segment: Mapped[MarketSegment] = mapped_column(p1_enum(MarketSegment), nullable=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[AnalysisStatus] = mapped_column(p1_enum(AnalysisStatus), nullable=False)
    listings_analyzed: Mapped[int] = mapped_column(Integer, nullable=False)
    organizations_covered: Mapped[int] = mapped_column(Integer, nullable=False)
    coverage_target: Mapped[int] = mapped_column(Integer, nullable=False)
    data_window_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    data_window_end: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    top_skills: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False)
    top_tools: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False)
    aggregation_version: Mapped[str] = mapped_column(String(20), nullable=False)
    generated_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id")
    )
    published_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id")
    )
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        UniqueConstraint("career_role_id", "market_segment", "version"),
        CheckConstraint("listings_analyzed >= 1", name="has_evidence"),
        CheckConstraint(
            "status <> 'published' OR (published_by IS NOT NULL AND published_at IS NOT NULL)",
            name="publication_recorded",
        ),
        Index(
            "uq_role_market_analyses_published",
            "career_role_id",
            "market_segment",
            unique=True,
            postgresql_where=text("status = 'published'"),
        ),
    )


class AnalysisListing(Base):
    """Frozen evidence set of an analysis version (reproducibility, doc 08 §2)."""

    __tablename__ = "analysis_listings"

    analysis_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("role_market_analyses.id", ondelete="CASCADE"),
        primary_key=True,
    )
    listing_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("job_listings.id"), primary_key=True
    )
