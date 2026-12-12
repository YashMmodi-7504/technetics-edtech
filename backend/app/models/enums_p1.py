"""Enum types for Phase 1 tables (catalog, research, discovery, roadmap, AI log). Doc 03 §C-E."""

from enum import StrEnum

from sqlalchemy import Enum


class Sector(StrEnum):
    PRIVATE = "private"
    GOVERNMENT = "government"
    BOTH = "both"


class RoleStatus(StrEnum):
    DRAFT = "draft"
    PUBLISHED = "published"
    ARCHIVED = "archived"


class ContentOrigin(StrEnum):
    AI_GENERATED = "ai_generated"
    HUMAN_AUTHORED = "human_authored"
    IMPORTED = "imported"


class SkillKind(StrEnum):
    SKILL = "skill"
    TOOL = "tool"


class SkillImportance(StrEnum):
    CORE = "core"
    SECONDARY = "secondary"


class RoleSkillSource(StrEnum):
    ADMIN = "admin"
    MARKET_ANALYSIS = "market_analysis"


class SourceType(StrEnum):
    API = "api"
    FILE_IMPORT = "file_import"
    MANUAL = "manual"


class MarketSegment(StrEnum):
    PRIVATE = "private"
    GOVERNMENT = "government"


class DisplayPolicy(StrEnum):
    FULL = "full"
    LINK_AND_SUMMARY = "link_and_summary"
    AGGREGATE_ONLY = "aggregate_only"


class ListingVerification(StrEnum):
    UNVERIFIED = "unverified"
    VERIFIED = "verified"
    REJECTED = "rejected"
    EXPIRED = "expired"
    WITHDRAWN = "withdrawn"


class ExtractionStatus(StrEnum):
    PENDING = "pending"
    QUEUED = "queued"
    DONE = "done"
    FAILED = "failed"
    NOT_REQUIRED = "not_required"  # skills tagged manually by staff (48-hour scope X2)


class ExtractionActor(StrEnum):
    AI = "ai"
    ADMIN = "admin"


class Relevance(StrEnum):
    PRIMARY = "primary"
    RELATED = "related"


class AnalysisStatus(StrEnum):
    GENERATING = "generating"
    DRAFT = "draft"
    PUBLISHED = "published"
    SUPERSEDED = "superseded"
    FAILED = "failed"


class GenStatus(StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"


class SelectionStatus(StrEnum):
    ACTIVE = "active"
    PENDING_APPROVAL = "pending_approval"
    SUPERSEDED = "superseded"
    REJECTED = "rejected"
    WITHDRAWN = "withdrawn"


class RoadmapStatus(StrEnum):
    GENERATING = "generating"
    DRAFT = "draft"
    ACTIVE = "active"
    ARCHIVED = "archived"
    FAILED = "failed"


class RoadmapItemType(StrEnum):
    SKILL = "skill"
    TOOL = "tool"
    PROJECT = "project"
    MILESTONE = "milestone"
    CERTIFICATION = "certification"
    PROFILE_TASK = "profile_task"


class PriorityLevel(StrEnum):
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"


class ItemStatus(StrEnum):
    NOT_STARTED = "not_started"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"


class GenerationMethod(StrEnum):
    """How a recommendation/roadmap was produced. Rule-based output is never labelled AI."""

    AI = "ai"
    RULE_BASED = "rule_based"


P1_ENUMS: tuple[tuple[type[StrEnum], str], ...] = (
    (Sector, "sector"),
    (RoleStatus, "role_status"),
    (ContentOrigin, "content_origin"),
    (SkillKind, "skill_kind"),
    (SkillImportance, "skill_importance"),
    (RoleSkillSource, "role_skill_source"),
    (SourceType, "source_type"),
    (MarketSegment, "market_segment"),
    (DisplayPolicy, "display_policy"),
    (ListingVerification, "listing_verification"),
    (ExtractionStatus, "extraction_status"),
    (ExtractionActor, "extraction_actor"),
    (Relevance, "relevance"),
    (AnalysisStatus, "analysis_status"),
    (GenStatus, "gen_status"),
    (SelectionStatus, "selection_status"),
    (RoadmapStatus, "roadmap_status"),
    (RoadmapItemType, "roadmap_item_type"),
    (PriorityLevel, "priority_level"),
    (ItemStatus, "item_status"),
    (GenerationMethod, "generation_method"),
)


def p1_enum(py_enum: type[StrEnum]) -> Enum:
    name = dict(P1_ENUMS)[py_enum]
    return Enum(
        py_enum,
        name=name,
        values_callable=lambda e: [m.value for m in e],
        create_type=False,
        validate_strings=True,
    )
