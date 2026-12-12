"""Phase 1 (48-hour slice): catalog, market research, career discovery, roadmap, AI log.

16 approved tables (doc 15 §3) + the deferred FK phase_settings.career_role_id -> career_roles.
Reference data: research sources (API connectors disabled until legal review) and the system
phase requirements for Phases 1-4 (evaluators are code; params bounded).

Revision ID: 0007_phase1_discovery
Revises: 0006_reference_data
Create Date: 2026-11-21
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0007_phase1_discovery"
down_revision: str | None = "0006_reference_data"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = "technetics_app"
ENUMS: dict[str, tuple[str, ...]] = {
    "skill_kind": ("skill", "tool"),
    "gen_status": ("queued", "running", "completed", "failed"),
    "source_type": ("api", "file_import", "manual"),
    "market_segment": ("private", "government"),
    "display_policy": ("full", "link_and_summary", "aggregate_only"),
    "sector": ("private", "government", "both"),
    "role_status": ("draft", "published", "archived"),
    "content_origin": ("ai_generated", "human_authored", "imported"),
    "listing_verification": ("unverified", "verified", "rejected", "expired", "withdrawn"),
    "extraction_status": ("pending", "queued", "done", "failed", "not_required"),
    "generation_method": ("ai", "rule_based"),
    "relevance": ("primary", "related"),
    "extraction_actor": ("ai", "admin"),
    "analysis_status": ("generating", "draft", "published", "superseded", "failed"),
    "skill_importance": ("core", "secondary"),
    "role_skill_source": ("admin", "market_analysis"),
    "selection_status": ("active", "pending_approval", "superseded", "rejected", "withdrawn"),
    "roadmap_status": ("generating", "draft", "active", "archived", "failed"),
    "roadmap_item_type": ("skill", "tool", "project", "milestone", "certification", "profile_task"),
    "priority_level": ("high", "medium", "low"),
    "item_status": ("not_started", "in_progress", "completed"),
}

GRANTS = {
    "SELECT, INSERT, UPDATE": [
        "career_roles",
        "skills",
        "organizations",
        "job_listings",
        "role_market_analyses",
        "recommendation_runs",
        "career_recommendations",
        "career_selections",
        "roadmaps",
        "roadmap_items",
        "ai_generations",
    ],
    "SELECT, INSERT, UPDATE, DELETE": [
        "career_role_skills",
        "job_listing_roles",
        "job_listing_skills",
    ],
    "SELECT, INSERT": ["analysis_listings"],
    "SELECT, UPDATE": ["research_sources"],
}

SOURCES = [
    {
        "code": "manual_private",
        "name": "Manual entry by Technetics staff (verified)",
        "source_type": "manual",
        "market_segment": "private",
        "display_policy": "link_and_summary",
        "is_enabled": True,
    },
    {
        "code": "adzuna",
        "name": "Adzuna API",
        "source_type": "api",
        "market_segment": "private",
        "display_policy": "link_and_summary",
        "is_enabled": False,
    },
    {
        "code": "jooble",
        "name": "Jooble API",
        "source_type": "api",
        "market_segment": "private",
        "display_policy": "link_and_summary",
        "is_enabled": False,
    },
    {
        "code": "gov_official",
        "name": "Official government notifications",
        "source_type": "manual",
        "market_segment": "government",
        "display_policy": "link_and_summary",
        "is_enabled": False,
    },
]

REQUIREMENTS = [
    (1, "profile_complete", "Profile and onboarding complete", "profile_complete", 1),
    (1, "recommendations_generated", "Career matches generated", "recommendations_generated", 2),
    (1, "role_selected", "Career role selected", "role_selected", 3),
    (1, "roadmap_accepted", "Personalised roadmap accepted", "roadmap_accepted", 4),
    (
        2,
        "released_tasks_approved",
        "All released simulation tasks approved",
        "released_tasks_approved",
        1,
    ),
    (
        3,
        "portfolio_targets_met",
        "Portfolio targets met with approved projects",
        "portfolio_targets_met",
        1,
    ),
    (4, "modules_completed", "Communication modules completed", "modules_completed", 1),
    (4, "assessments_passed", "Communication assessments passed", "assessments_passed", 2),
]

NEW_SETTINGS = [
    (
        "ai.monthly_budget_usd",
        None,
        {"type": ["number", "null"], "minimum": 0, "maximum": 100000},
        "Monthly AI spending limit set by Technetics. NULL = AI disabled (rule-based fallback).",
    ),
    (
        "research.coverage_target",
        200,
        {"type": "integer", "minimum": 1, "maximum": 1000},
        "Target number of distinct organisations per role and segment.",
    ),
    (
        "portfolio.default_target_per_skill",
        10,
        {"type": "integer", "minimum": 1, "maximum": 50},
        "Default approved projects per portfolio skill/tool (decision 4).",
    ),
]


def upgrade() -> None:
    for name, values in ENUMS.items():
        labels = ", ".join(f"'{v}'" for v in values)
        op.execute(f"CREATE TYPE {name} AS ENUM ({labels})")
    op.create_table(
        "organizations",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("normalized_name", sa.String(length=255), nullable=False),
        sa.Column(
            "org_type", sa.String(length=30), server_default="private_company", nullable=False
        ),
        sa.Column("website", sa.Text(), nullable=True),
        sa.Column(
            "official_domains",
            postgresql.ARRAY(sa.String(length=255)),
            server_default=sa.text("'{}'::varchar[]"),
            nullable=False,
        ),
        sa.Column("industry", sa.String(length=120), nullable=True),
        sa.Column("is_verified", sa.Boolean(), server_default="false", nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "org_type IN ('private_company', 'government_body', 'psu', 'other')",
            name=op.f("ck_organizations_org_type_valid"),
        ),
        sa.CheckConstraint(
            "website IS NULL OR website ~ '^https://'", name=op.f("ck_organizations_website_https")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_organizations")),
        sa.UniqueConstraint("normalized_name", name=op.f("uq_organizations_normalized_name")),
    )
    op.create_table(
        "skills",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("normalized_name", sa.String(length=120), nullable=False),
        sa.Column("kind", postgresql.ENUM(name="skill_kind", create_type=False), nullable=False),
        sa.Column("category", sa.String(length=60), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_skills")),
        sa.UniqueConstraint("normalized_name", name=op.f("uq_skills_normalized_name")),
    )
    op.create_index("ix_skills_kind_category", "skills", ["kind", "category"], unique=False)
    op.create_table(
        "ai_generations",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("task", sa.String(length=60), nullable=False),
        sa.Column("provider", sa.String(length=30), nullable=False),
        sa.Column("model", sa.String(length=80), nullable=False),
        sa.Column("prompt_version", sa.String(length=30), nullable=False),
        sa.Column("status", postgresql.ENUM(name="gen_status", create_type=False), nullable=False),
        sa.Column("input_hash", sa.String(length=64), nullable=False),
        sa.Column("request_redacted", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("response", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("finish_reason", sa.String(length=30), nullable=True),
        sa.Column("input_tokens", sa.Integer(), nullable=True),
        sa.Column("output_tokens", sa.Integer(), nullable=True),
        sa.Column("cost_usd", sa.Numeric(precision=12, scale=6), nullable=True),
        sa.Column("latency_ms", sa.Integer(), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("requested_by", sa.UUID(), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["requested_by"], ["users.id"], name=op.f("fk_ai_generations_requested_by_users")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_ai_generations")),
    )
    op.create_index("ix_ai_generations_created_at", "ai_generations", ["created_at"], unique=False)
    op.create_index(
        "ix_ai_generations_task_created",
        "ai_generations",
        ["task", sa.literal_column("created_at DESC")],
        unique=False,
    )
    op.create_table(
        "research_sources",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("code", sa.String(length=40), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column(
            "source_type", postgresql.ENUM(name="source_type", create_type=False), nullable=False
        ),
        sa.Column(
            "market_segment",
            postgresql.ENUM(name="market_segment", create_type=False),
            nullable=False,
        ),
        sa.Column("terms_url", sa.Text(), nullable=True),
        sa.Column("attribution_text", sa.String(length=300), nullable=True),
        sa.Column(
            "display_policy",
            postgresql.ENUM(name="display_policy", create_type=False),
            nullable=False,
        ),
        sa.Column("retention_days", sa.Integer(), nullable=True),
        sa.Column("terms_reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("terms_reviewed_by", sa.UUID(), nullable=True),
        sa.Column("is_enabled", sa.Boolean(), server_default="false", nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "source_type <> 'api' OR NOT is_enabled OR terms_reviewed_at IS NOT NULL",
            name=op.f("ck_research_sources_api_requires_terms_review"),
        ),
        sa.ForeignKeyConstraint(
            ["terms_reviewed_by"],
            ["users.id"],
            name=op.f("fk_research_sources_terms_reviewed_by_users"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_research_sources")),
        sa.UniqueConstraint("code", name=op.f("uq_research_sources_code")),
    )
    op.create_table(
        "career_roles",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("slug", sa.String(length=120), nullable=False),
        sa.Column("title", sa.String(length=150), nullable=False),
        sa.Column("sector", postgresql.ENUM(name="sector", create_type=False), nullable=False),
        sa.Column("summary", sa.String(length=500), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("eligibility_text", sa.Text(), nullable=False),
        sa.Column(
            "eligibility_criteria",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "industries",
            postgresql.ARRAY(sa.String(length=80)),
            server_default=sa.text("'{}'::varchar[]"),
            nullable=False,
        ),
        sa.Column("growth_path", sa.Text(), nullable=True),
        sa.Column(
            "status",
            postgresql.ENUM(name="role_status", create_type=False),
            server_default="draft",
            nullable=False,
        ),
        sa.Column(
            "origin", postgresql.ENUM(name="content_origin", create_type=False), nullable=False
        ),
        sa.Column("ai_generation_id", sa.UUID(), nullable=True),
        sa.Column("created_by", sa.UUID(), nullable=True),
        sa.Column("published_by", sa.UUID(), nullable=True),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "jsonb_typeof(eligibility_criteria) = 'object'",
            name=op.f("ck_career_roles_eligibility_is_object"),
        ),
        sa.CheckConstraint(
            "status <> 'published' OR (published_at IS NOT NULL)",
            name=op.f("ck_career_roles_publication_recorded"),
        ),
        sa.ForeignKeyConstraint(
            ["ai_generation_id"],
            ["ai_generations.id"],
            name=op.f("fk_career_roles_ai_generation_id_ai_generations"),
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name=op.f("fk_career_roles_created_by_users")
        ),
        sa.ForeignKeyConstraint(
            ["published_by"], ["users.id"], name=op.f("fk_career_roles_published_by_users")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_career_roles")),
        sa.UniqueConstraint("slug", name=op.f("uq_career_roles_slug")),
    )
    op.create_index(
        "ix_career_roles_status_sector", "career_roles", ["status", "sector"], unique=False
    )
    op.create_table(
        "job_listings",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("organization_id", sa.UUID(), nullable=False),
        sa.Column("source_id", sa.UUID(), nullable=False),
        sa.Column("external_id", sa.String(length=200), nullable=True),
        sa.Column("source_url", sa.Text(), nullable=False),
        sa.Column("first_retrieved_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_retrieved_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("location", sa.String(length=200), nullable=True),
        sa.Column("employment_type", sa.String(length=40), nullable=True),
        sa.Column("posted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("content_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "verification_status",
            postgresql.ENUM(name="listing_verification", create_type=False),
            server_default="unverified",
            nullable=False,
        ),
        sa.Column("rejection_reason", sa.String(length=300), nullable=True),
        sa.Column("verified_by", sa.UUID(), nullable=True),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "extraction_status",
            postgresql.ENUM(name="extraction_status", create_type=False),
            server_default="pending",
            nullable=False,
        ),
        sa.Column("entered_by", sa.UUID(), nullable=True),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "source_url ~ '^https://'", name=op.f("ck_job_listings_source_url_https")
        ),
        sa.CheckConstraint(
            "verification_status <> 'verified' "
            "OR (verified_by IS NOT NULL AND verified_at IS NOT NULL)",
            name=op.f("ck_job_listings_verification_recorded"),
        ),
        sa.CheckConstraint(
            "last_retrieved_at >= first_retrieved_at", name=op.f("ck_job_listings_retrieval_order")
        ),
        sa.CheckConstraint(
            "length(description) >= 50", name=op.f("ck_job_listings_description_min_length")
        ),
        sa.ForeignKeyConstraint(
            ["entered_by"], ["users.id"], name=op.f("fk_job_listings_entered_by_users")
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name=op.f("fk_job_listings_organization_id_organizations"),
        ),
        sa.ForeignKeyConstraint(
            ["source_id"],
            ["research_sources.id"],
            name=op.f("fk_job_listings_source_id_research_sources"),
        ),
        sa.ForeignKeyConstraint(
            ["verified_by"], ["users.id"], name=op.f("fk_job_listings_verified_by_users")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_job_listings")),
        sa.UniqueConstraint("content_hash", name=op.f("uq_job_listings_content_hash")),
    )
    op.create_index(
        "ix_job_listings_organization_id", "job_listings", ["organization_id"], unique=False
    )
    op.create_index(
        "ix_job_listings_source_status",
        "job_listings",
        ["source_id", "verification_status"],
        unique=False,
    )
    op.create_index(
        "uq_job_listings_source_external",
        "job_listings",
        ["source_id", "external_id"],
        unique=True,
        postgresql_where=sa.text("external_id IS NOT NULL"),
    )
    op.create_table(
        "recommendation_runs",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("status", postgresql.ENUM(name="gen_status", create_type=False), nullable=False),
        sa.Column(
            "method", postgresql.ENUM(name="generation_method", create_type=False), nullable=False
        ),
        sa.Column("profile_snapshot", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column(
            "eligible_role_ids",
            postgresql.ARRAY(sa.UUID()),
            server_default=sa.text("'{}'::uuid[]"),
            nullable=False,
        ),
        sa.Column("ai_generation_id", sa.UUID(), nullable=True),
        sa.Column("error_code", sa.String(length=60), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "method <> 'ai' OR ai_generation_id IS NOT NULL",
            name=op.f("ck_recommendation_runs_ai_is_logged"),
        ),
        sa.ForeignKeyConstraint(
            ["ai_generation_id"],
            ["ai_generations.id"],
            name=op.f("fk_recommendation_runs_ai_generation_id_ai_generations"),
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["student_profiles.user_id"],
            name=op.f("fk_recommendation_runs_student_id_student_profiles"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_recommendation_runs")),
    )
    op.create_index(
        "ix_recommendation_runs_student_created",
        "recommendation_runs",
        ["student_id", sa.literal_column("created_at DESC")],
        unique=False,
    )
    op.create_table(
        "career_recommendations",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("run_id", sa.UUID(), nullable=False),
        sa.Column("career_role_id", sa.UUID(), nullable=False),
        sa.Column("rank", sa.SmallInteger(), nullable=False),
        sa.Column("fit_score", sa.Numeric(precision=5, scale=2), nullable=False),
        sa.Column("rationale", sa.Text(), nullable=False),
        sa.Column("matching_factors", postgresql.ARRAY(sa.Text()), nullable=False),
        sa.Column("gaps", postgresql.ARRAY(sa.Text()), nullable=False),
        sa.Column("viewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "fit_score BETWEEN 0 AND 100", name=op.f("ck_career_recommendations_fit_score_range")
        ),
        sa.CheckConstraint(
            "rank BETWEEN 1 AND 20", name=op.f("ck_career_recommendations_rank_range")
        ),
        sa.ForeignKeyConstraint(
            ["career_role_id"],
            ["career_roles.id"],
            name=op.f("fk_career_recommendations_career_role_id_career_roles"),
        ),
        sa.ForeignKeyConstraint(
            ["run_id"],
            ["recommendation_runs.id"],
            name=op.f("fk_career_recommendations_run_id_recommendation_runs"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_career_recommendations")),
        sa.UniqueConstraint(
            "run_id", "career_role_id", name=op.f("uq_career_recommendations_run_id_career_role_id")
        ),
        sa.UniqueConstraint("run_id", "rank", name=op.f("uq_career_recommendations_run_id_rank")),
    )
    op.create_table(
        "job_listing_roles",
        sa.Column("listing_id", sa.UUID(), nullable=False),
        sa.Column("career_role_id", sa.UUID(), nullable=False),
        sa.Column(
            "relevance",
            postgresql.ENUM(name="relevance", create_type=False),
            server_default="primary",
            nullable=False,
        ),
        sa.Column("linked_by", sa.UUID(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["career_role_id"],
            ["career_roles.id"],
            name=op.f("fk_job_listing_roles_career_role_id_career_roles"),
        ),
        sa.ForeignKeyConstraint(
            ["linked_by"], ["users.id"], name=op.f("fk_job_listing_roles_linked_by_users")
        ),
        sa.ForeignKeyConstraint(
            ["listing_id"],
            ["job_listings.id"],
            name=op.f("fk_job_listing_roles_listing_id_job_listings"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("listing_id", "career_role_id", name=op.f("pk_job_listing_roles")),
    )
    op.create_index(
        "ix_job_listing_roles_career_role_id", "job_listing_roles", ["career_role_id"], unique=False
    )
    op.create_table(
        "job_listing_skills",
        sa.Column("listing_id", sa.UUID(), nullable=False),
        sa.Column("skill_id", sa.UUID(), nullable=False),
        sa.Column("evidence_quote", sa.String(length=500), nullable=True),
        sa.Column("confidence", sa.Numeric(precision=3, scale=2), nullable=True),
        sa.Column(
            "origin", postgresql.ENUM(name="extraction_actor", create_type=False), nullable=False
        ),
        sa.Column("tagged_by", sa.UUID(), nullable=True),
        sa.Column("ai_generation_id", sa.UUID(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "origin <> 'admin' OR tagged_by IS NOT NULL",
            name=op.f("ck_job_listing_skills_admin_tag_attributed"),
        ),
        sa.CheckConstraint(
            "origin <> 'ai' OR (evidence_quote IS NOT NULL AND ai_generation_id IS NOT NULL)",
            name=op.f("ck_job_listing_skills_ai_extraction_has_evidence"),
        ),
        sa.CheckConstraint(
            "confidence IS NULL OR confidence BETWEEN 0 AND 1",
            name=op.f("ck_job_listing_skills_confidence_range"),
        ),
        sa.ForeignKeyConstraint(
            ["ai_generation_id"],
            ["ai_generations.id"],
            name=op.f("fk_job_listing_skills_ai_generation_id_ai_generations"),
        ),
        sa.ForeignKeyConstraint(
            ["listing_id"],
            ["job_listings.id"],
            name=op.f("fk_job_listing_skills_listing_id_job_listings"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["skill_id"], ["skills.id"], name=op.f("fk_job_listing_skills_skill_id_skills")
        ),
        sa.ForeignKeyConstraint(
            ["tagged_by"], ["users.id"], name=op.f("fk_job_listing_skills_tagged_by_users")
        ),
        sa.PrimaryKeyConstraint("listing_id", "skill_id", name=op.f("pk_job_listing_skills")),
    )
    op.create_index(
        "ix_job_listing_skills_skill_id", "job_listing_skills", ["skill_id"], unique=False
    )
    op.create_table(
        "role_market_analyses",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("career_role_id", sa.UUID(), nullable=False),
        sa.Column(
            "market_segment",
            postgresql.ENUM(name="market_segment", create_type=False),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column(
            "status", postgresql.ENUM(name="analysis_status", create_type=False), nullable=False
        ),
        sa.Column("listings_analyzed", sa.Integer(), nullable=False),
        sa.Column("organizations_covered", sa.Integer(), nullable=False),
        sa.Column("coverage_target", sa.Integer(), nullable=False),
        sa.Column("data_window_start", sa.DateTime(timezone=True), nullable=False),
        sa.Column("data_window_end", sa.DateTime(timezone=True), nullable=False),
        sa.Column("top_skills", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("top_tools", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("aggregation_version", sa.String(length=20), nullable=False),
        sa.Column("generated_by", sa.UUID(), nullable=True),
        sa.Column("published_by", sa.UUID(), nullable=True),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "status <> 'published' OR (published_by IS NOT NULL AND published_at IS NOT NULL)",
            name=op.f("ck_role_market_analyses_publication_recorded"),
        ),
        sa.CheckConstraint(
            "listings_analyzed >= 1", name=op.f("ck_role_market_analyses_has_evidence")
        ),
        sa.ForeignKeyConstraint(
            ["career_role_id"],
            ["career_roles.id"],
            name=op.f("fk_role_market_analyses_career_role_id_career_roles"),
        ),
        sa.ForeignKeyConstraint(
            ["generated_by"], ["users.id"], name=op.f("fk_role_market_analyses_generated_by_users")
        ),
        sa.ForeignKeyConstraint(
            ["published_by"], ["users.id"], name=op.f("fk_role_market_analyses_published_by_users")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_role_market_analyses")),
        sa.UniqueConstraint(
            "career_role_id",
            "market_segment",
            "version",
            name=op.f("uq_role_market_analyses_career_role_id_market_segment_version"),
        ),
    )
    op.create_index(
        "uq_role_market_analyses_published",
        "role_market_analyses",
        ["career_role_id", "market_segment"],
        unique=True,
        postgresql_where=sa.text("status = 'published'"),
    )
    op.create_table(
        "analysis_listings",
        sa.Column("analysis_id", sa.UUID(), nullable=False),
        sa.Column("listing_id", sa.UUID(), nullable=False),
        sa.ForeignKeyConstraint(
            ["analysis_id"],
            ["role_market_analyses.id"],
            name=op.f("fk_analysis_listings_analysis_id_role_market_analyses"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["listing_id"],
            ["job_listings.id"],
            name=op.f("fk_analysis_listings_listing_id_job_listings"),
        ),
        sa.PrimaryKeyConstraint("analysis_id", "listing_id", name=op.f("pk_analysis_listings")),
    )
    op.create_table(
        "career_role_skills",
        sa.Column("career_role_id", sa.UUID(), nullable=False),
        sa.Column("skill_id", sa.UUID(), nullable=False),
        sa.Column(
            "importance",
            postgresql.ENUM(name="skill_importance", create_type=False),
            nullable=False,
        ),
        sa.Column("rank", sa.SmallInteger(), nullable=True),
        sa.Column("portfolio_target_count", sa.SmallInteger(), nullable=True),
        sa.Column(
            "source", postgresql.ENUM(name="role_skill_source", create_type=False), nullable=False
        ),
        sa.Column("analysis_id", sa.UUID(), nullable=True),
        sa.Column("updated_by", sa.UUID(), nullable=True),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "portfolio_target_count IS NULL OR portfolio_target_count BETWEEN 1 AND 50",
            name=op.f("ck_career_role_skills_portfolio_target_range"),
        ),
        sa.ForeignKeyConstraint(
            ["analysis_id"],
            ["role_market_analyses.id"],
            name=op.f("fk_career_role_skills_analysis_id_role_market_analyses"),
        ),
        sa.ForeignKeyConstraint(
            ["career_role_id"],
            ["career_roles.id"],
            name=op.f("fk_career_role_skills_career_role_id_career_roles"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["skill_id"], ["skills.id"], name=op.f("fk_career_role_skills_skill_id_skills")
        ),
        sa.ForeignKeyConstraint(
            ["updated_by"], ["users.id"], name=op.f("fk_career_role_skills_updated_by_users")
        ),
        sa.PrimaryKeyConstraint("career_role_id", "skill_id", name=op.f("pk_career_role_skills")),
    )
    op.create_index(
        "ix_career_role_skills_skill_id", "career_role_skills", ["skill_id"], unique=False
    )
    op.create_table(
        "career_selections",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("enrolment_id", sa.UUID(), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("career_role_id", sa.UUID(), nullable=False),
        sa.Column("recommendation_id", sa.UUID(), nullable=True),
        sa.Column(
            "status", postgresql.ENUM(name="selection_status", create_type=False), nullable=False
        ),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column(
            "requested_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("decided_by", sa.UUID(), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["career_role_id"],
            ["career_roles.id"],
            name=op.f("fk_career_selections_career_role_id_career_roles"),
        ),
        sa.ForeignKeyConstraint(
            ["decided_by"], ["users.id"], name=op.f("fk_career_selections_decided_by_users")
        ),
        sa.ForeignKeyConstraint(
            ["enrolment_id", "student_id"],
            ["enrolments.id", "enrolments.student_id"],
            name=op.f("fk_career_selections_enrolment_id_enrolments"),
        ),
        sa.ForeignKeyConstraint(
            ["recommendation_id"],
            ["career_recommendations.id"],
            name=op.f("fk_career_selections_recommendation_id_career_recommendations"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_career_selections")),
    )
    op.create_index(
        "uq_career_selections_student_active",
        "career_selections",
        ["student_id"],
        unique=True,
        postgresql_where=sa.text("status = 'active'"),
    )
    op.create_table(
        "roadmaps",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("career_selection_id", sa.UUID(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column(
            "status", postgresql.ENUM(name="roadmap_status", create_type=False), nullable=False
        ),
        sa.Column(
            "method", postgresql.ENUM(name="generation_method", create_type=False), nullable=False
        ),
        sa.Column("private_analysis_id", sa.UUID(), nullable=True),
        sa.Column("government_analysis_id", sa.UUID(), nullable=True),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("ai_generation_id", sa.UUID(), nullable=True),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "method <> 'ai' OR ai_generation_id IS NOT NULL", name=op.f("ck_roadmaps_ai_is_logged")
        ),
        sa.CheckConstraint(
            "num_nonnulls(private_analysis_id, government_analysis_id) >= 1",
            name=op.f("ck_roadmaps_grounded_in_analysis"),
        ),
        sa.ForeignKeyConstraint(
            ["ai_generation_id"],
            ["ai_generations.id"],
            name=op.f("fk_roadmaps_ai_generation_id_ai_generations"),
        ),
        sa.ForeignKeyConstraint(
            ["career_selection_id"],
            ["career_selections.id"],
            name=op.f("fk_roadmaps_career_selection_id_career_selections"),
        ),
        sa.ForeignKeyConstraint(
            ["government_analysis_id"],
            ["role_market_analyses.id"],
            name=op.f("fk_roadmaps_government_analysis_id_role_market_analyses"),
        ),
        sa.ForeignKeyConstraint(
            ["private_analysis_id"],
            ["role_market_analyses.id"],
            name=op.f("fk_roadmaps_private_analysis_id_role_market_analyses"),
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["student_profiles.user_id"],
            name=op.f("fk_roadmaps_student_id_student_profiles"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_roadmaps")),
        sa.UniqueConstraint("student_id", "version", name=op.f("uq_roadmaps_student_id_version")),
    )
    op.create_index(
        "uq_roadmaps_student_active",
        "roadmaps",
        ["student_id"],
        unique=True,
        postgresql_where=sa.text("status = 'active'"),
    )
    op.create_table(
        "roadmap_items",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("roadmap_id", sa.UUID(), nullable=False),
        sa.Column(
            "item_type",
            postgresql.ENUM(name="roadmap_item_type", create_type=False),
            nullable=False,
        ),
        sa.Column("skill_id", sa.UUID(), nullable=True),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("sequence", sa.SmallInteger(), nullable=False),
        sa.Column(
            "priority", postgresql.ENUM(name="priority_level", create_type=False), nullable=False
        ),
        sa.Column("target_week", sa.SmallInteger(), nullable=True),
        sa.Column("phase_number", sa.SmallInteger(), nullable=True),
        sa.Column(
            "origin", postgresql.ENUM(name="content_origin", create_type=False), nullable=False
        ),
        sa.Column("last_edited_by", sa.UUID(), nullable=True),
        sa.Column(
            "status",
            postgresql.ENUM(name="item_status", create_type=False),
            server_default="not_started",
            nullable=False,
        ),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "phase_number IS NULL OR phase_number BETWEEN 1 AND 4",
            name=op.f("ck_roadmap_items_phase_range"),
        ),
        sa.CheckConstraint(
            "target_week IS NULL OR target_week >= 1",
            name=op.f("ck_roadmap_items_target_week_positive"),
        ),
        sa.ForeignKeyConstraint(
            ["last_edited_by"], ["users.id"], name=op.f("fk_roadmap_items_last_edited_by_users")
        ),
        sa.ForeignKeyConstraint(
            ["roadmap_id"],
            ["roadmaps.id"],
            name=op.f("fk_roadmap_items_roadmap_id_roadmaps"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["skill_id"], ["skills.id"], name=op.f("fk_roadmap_items_skill_id_skills")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_roadmap_items")),
        sa.UniqueConstraint(
            "roadmap_id", "sequence", name=op.f("uq_roadmap_items_roadmap_id_sequence")
        ),
    )
    op.create_foreign_key(
        op.f("fk_phase_settings_career_role_id_career_roles"),
        "phase_settings",
        "career_roles",
        ["career_role_id"],
        ["id"],
    )

    for privileges, tables in GRANTS.items():
        op.execute(f"GRANT {privileges} ON {', '.join(tables)} TO {APP_ROLE}")

    sources = sa.table(
        "research_sources",
        sa.column("code"),
        sa.column("name"),
        sa.column("source_type", postgresql.ENUM(name="source_type", create_type=False)),
        sa.column("market_segment", postgresql.ENUM(name="market_segment", create_type=False)),
        sa.column("display_policy", postgresql.ENUM(name="display_policy", create_type=False)),
        sa.column("is_enabled", sa.Boolean),
    )
    op.bulk_insert(sources, SOURCES)
    reqs = sa.table(
        "phase_requirements",
        sa.column("phase_number", sa.SmallInteger),
        sa.column("code"),
        sa.column("title"),
        sa.column("evaluator"),
        sa.column("sort_order", sa.SmallInteger),
        sa.column("is_system", sa.Boolean),
        sa.column("is_mandatory", sa.Boolean),
    )
    op.bulk_insert(
        reqs,
        [
            {
                "phase_number": p,
                "code": c,
                "title": t,
                "evaluator": e,
                "sort_order": o,
                "is_system": True,
                "is_mandatory": True,
            }
            for p, c, t, e, o in REQUIREMENTS
        ],
    )
    settings = sa.table(
        "system_settings",
        sa.column("key"),
        sa.column("value", postgresql.JSONB),
        sa.column("value_schema", postgresql.JSONB),
        sa.column("description"),
    )
    op.bulk_insert(
        settings,
        [
            {"key": k, "value": v, "value_schema": sch, "description": d}
            for k, v, sch, d in NEW_SETTINGS
        ],
    )


def downgrade() -> None:
    settings = sa.table("system_settings", sa.column("key"))
    op.execute(settings.delete().where(settings.c.key.in_([k for k, *_ in NEW_SETTINGS])))
    reqs = sa.table("phase_requirements", sa.column("code"), sa.column("is_system", sa.Boolean))
    op.execute(
        reqs.delete().where(
            reqs.c.code.in_([c for _, c, *_ in REQUIREMENTS]), reqs.c.is_system.is_(True)
        )
    )
    op.drop_constraint(
        op.f("fk_phase_settings_career_role_id_career_roles"), "phase_settings", type_="foreignkey"
    )
    op.drop_table("roadmap_items")
    op.drop_index(
        "uq_roadmaps_student_active",
        table_name="roadmaps",
        postgresql_where=sa.text("status = 'active'"),
    )
    op.drop_table("roadmaps")
    op.drop_index(
        "uq_career_selections_student_active",
        table_name="career_selections",
        postgresql_where=sa.text("status = 'active'"),
    )
    op.drop_table("career_selections")
    op.drop_index("ix_career_role_skills_skill_id", table_name="career_role_skills")
    op.drop_table("career_role_skills")
    op.drop_table("analysis_listings")
    op.drop_index(
        "uq_role_market_analyses_published",
        table_name="role_market_analyses",
        postgresql_where=sa.text("status = 'published'"),
    )
    op.drop_table("role_market_analyses")
    op.drop_index("ix_job_listing_skills_skill_id", table_name="job_listing_skills")
    op.drop_table("job_listing_skills")
    op.drop_index("ix_job_listing_roles_career_role_id", table_name="job_listing_roles")
    op.drop_table("job_listing_roles")
    op.drop_table("career_recommendations")
    op.drop_index("ix_recommendation_runs_student_created", table_name="recommendation_runs")
    op.drop_table("recommendation_runs")
    op.drop_index(
        "uq_job_listings_source_external",
        table_name="job_listings",
        postgresql_where=sa.text("external_id IS NOT NULL"),
    )
    op.drop_index("ix_job_listings_source_status", table_name="job_listings")
    op.drop_index("ix_job_listings_organization_id", table_name="job_listings")
    op.drop_table("job_listings")
    op.drop_index("ix_career_roles_status_sector", table_name="career_roles")
    op.drop_table("career_roles")
    op.drop_table("research_sources")
    op.drop_index("ix_ai_generations_task_created", table_name="ai_generations")
    op.drop_index("ix_ai_generations_created_at", table_name="ai_generations")
    op.drop_table("ai_generations")
    op.drop_index("ix_skills_kind_category", table_name="skills")
    op.drop_table("skills")
    op.drop_table("organizations")
    for name in reversed(ENUMS):
        op.execute(f"DROP TYPE {name}")
