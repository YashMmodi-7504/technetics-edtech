"""Phase 1 — Career Discovery (contract doc 16 §3 Phase 1, §4 staff, §5 admin).

Integrity rules enforced here:
- Students only see PUBLISHED roles; evidence comes only from VERIFIED listings with a source
  URL and retrieval date; statistics come from the deterministic aggregation engine.
- A role is selectable only with a published market analysis (nothing is invented when
  research is missing; the UI shows "Research in progress").
- Recommendations and roadmaps record how they were produced (`method`) and are labelled;
  rule-based output is never presented as AI.
"""

import hashlib
import re
import uuid
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.registry import ai_availability
from app.api.deps import Principal, get_session, get_settings_dep, require_csrf, require_roles
from app.api.v1.mentor_staff import ensure_student_in_scope
from app.core.config import Settings
from app.core.errors import AppError, ConflictError, NotFoundError, ValidationFailedError
from app.engines import market, recommendation_rules, roadmap_rules
from app.models import (
    AnalysisListing,
    CareerRecommendation,
    CareerRole,
    CareerRoleSkill,
    CareerSelection,
    Enrolment,
    JobListing,
    JobListingRole,
    JobListingSkill,
    Organization,
    RecommendationRun,
    ResearchSource,
    Roadmap,
    RoadmapItem,
    RoleMarketAnalysis,
    Skill,
    StudentPhaseProgress,
    StudentProfile,
    User,
)
from app.models.enums import EnrolmentStatus, PhaseStatus, UserRole
from app.models.enums_p1 import (
    AnalysisStatus,
    ContentOrigin,
    DisplayPolicy,
    ExtractionActor,
    ExtractionStatus,
    GenerationMethod,
    GenStatus,
    ItemStatus,
    ListingVerification,
    MarketSegment,
    PriorityLevel,
    RoadmapItemType,
    RoadmapStatus,
    RoleSkillSource,
    RoleStatus,
    Sector,
    SelectionStatus,
    SkillImportance,
    SkillKind,
)
from app.services import audit, provenance, settings_store
from app.services.consent import require_scope
from app.services.evaluators import active_selection

student_only = require_roles(UserRole.STUDENT)
staff = require_roles(UserRole.MENTOR, UserRole.ADMIN, UserRole.SUPER_ADMIN)
admin_only = require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
student_router = APIRouter(
    prefix="/student", tags=["phase1"], dependencies=[Depends(student_only), Depends(require_csrf)]
)
staff_router = APIRouter(
    prefix="/staff", tags=["phase1"], dependencies=[Depends(staff), Depends(require_csrf)]
)
admin_router = APIRouter(
    prefix="/admin",
    tags=["phase1-admin"],
    dependencies=[Depends(admin_only), Depends(require_csrf)],
)


class NotAdmittedError(AppError):
    status_code, code, title = 409, "not_admitted", "Not admitted"


def _normalize(text: str) -> str:
    return re.sub(r"\s+", " ", text.strip().lower())


def _slugify(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:120]


def _skill_ref(s: Skill) -> dict[str, Any]:
    return {"id": s.id, "name": s.name, "kind": s.kind.value}


# --- shared loaders -------------------------------------------------------------------------


async def _core_skills(
    session: AsyncSession, role_id: uuid.UUID
) -> list[tuple[CareerRoleSkill, Skill]]:
    rows = await session.execute(
        select(CareerRoleSkill, Skill)
        .join(Skill, Skill.id == CareerRoleSkill.skill_id)
        .where(CareerRoleSkill.career_role_id == role_id)
        .order_by(CareerRoleSkill.importance, CareerRoleSkill.rank.nulls_last(), Skill.name)
    )
    return [(crs, s) for crs, s in rows.all()]


async def _published_analysis(
    session: AsyncSession, role_id: uuid.UUID
) -> RoleMarketAnalysis | None:
    return (
        await session.execute(
            select(RoleMarketAnalysis).where(
                RoleMarketAnalysis.career_role_id == role_id,
                RoleMarketAnalysis.market_segment == MarketSegment.PRIVATE,
                RoleMarketAnalysis.status == AnalysisStatus.PUBLISHED,
            )
        )
    ).scalar_one_or_none()


async def _verified_counts(session: AsyncSession, role_id: uuid.UUID) -> tuple[int, int]:
    row = (
        await session.execute(
            select(func.count(JobListing.id), func.count(func.distinct(JobListing.organization_id)))
            .join(JobListingRole, JobListingRole.listing_id == JobListing.id)
            .where(
                JobListingRole.career_role_id == role_id,
                JobListing.verification_status == ListingVerification.VERIFIED,
            )
        )
    ).one()
    return int(row[0]), int(row[1])


async def role_card(session: AsyncSession, role: CareerRole) -> dict[str, Any]:
    listings, orgs = await _verified_counts(session, role.id)
    core = [
        _skill_ref(s)
        for crs, s in await _core_skills(session, role.id)
        if crs.importance is SkillImportance.CORE
    ]
    return {
        "id": role.id,
        "title": role.title,
        "summary": role.summary,
        "sector": role.sector.value,
        "core_skills": core,
        "market": {
            "listings": listings,
            "organizations": orgs,
            "analysis_published": await _published_analysis(session, role.id) is not None,
        },
    }


def analysis_out(a: RoleMarketAnalysis) -> dict[str, Any]:
    return {
        "id": a.id,
        "version": a.version,
        "status": a.status.value,
        "published_at": a.published_at,
        "listings_analyzed": a.listings_analyzed,
        "organizations_covered": a.organizations_covered,
        "coverage_target": a.coverage_target,
        "data_window_start": a.data_window_start,
        "data_window_end": a.data_window_end,
        "top_skills": a.top_skills,
        "top_tools": a.top_tools,
        "provenance": provenance.evidence(
            a.listings_analyzed,
            a.organizations_covered,
            a.data_window_start,
            a.data_window_end,
            a.version,
        ),
    }


async def role_detail(session: AsyncSession, role: CareerRole) -> dict[str, Any]:
    card = await role_card(session, role)
    analysis = await _published_analysis(session, role.id)
    selectable = role.status is RoleStatus.PUBLISHED and analysis is not None
    return card | {
        "description": role.description,
        "eligibility_text": role.eligibility_text,
        "growth_path": role.growth_path,
        "industries": list(role.industries or []),
        "content_provenance": provenance.content(role.origin),
        "market_analysis": analysis_out(analysis) if analysis else None,
        "selectable": selectable,
        "not_selectable_reason": None
        if selectable
        else "Research in progress: no published job-market analysis yet.",
    }


async def _admitted_phase1(
    session: AsyncSession, student_id: uuid.UUID
) -> tuple[Enrolment, StudentPhaseProgress]:
    enrolment = (
        await session.execute(
            select(Enrolment).where(
                Enrolment.student_id == student_id, Enrolment.status == EnrolmentStatus.ADMITTED
            )
        )
    ).scalar_one_or_none()
    if enrolment is None:
        raise NotAdmittedError("Your application must be admitted before career discovery.")
    p1 = (
        await session.execute(
            select(StudentPhaseProgress).where(
                StudentPhaseProgress.enrolment_id == enrolment.id,
                StudentPhaseProgress.phase_number == 1,
            )
        )
    ).scalar_one()
    return enrolment, p1


def _phase1_editable(p1: StudentPhaseProgress) -> None:
    if p1.status not in (PhaseStatus.IN_PROGRESS, PhaseStatus.CHANGES_REQUESTED):
        raise ConflictError("Phase 1 is not open for changes.", code="phase_locked")


# --- student: recommendations ---------------------------------------------------------------


async def _run_out(session: AsyncSession, run: RecommendationRun) -> dict[str, Any]:
    recs = (
        await session.execute(
            select(CareerRecommendation, CareerRole)
            .join(CareerRole, CareerRole.id == CareerRecommendation.career_role_id)
            .where(CareerRecommendation.run_id == run.id)
            .order_by(CareerRecommendation.rank)
        )
    ).all()
    label = recommendation_rules.METHOD_LABEL
    return {
        "id": run.id,
        "status": run.status.value,
        "method": run.method.value,
        "eligible_role_count": len(run.eligible_role_ids or []),
        "provenance": provenance.method(run.method, label),
        "created_at": run.created_at,
        "recommendations": [
            {
                "id": rec.id,
                "rank": rec.rank,
                "fit_score": float(rec.fit_score),
                "rationale": rec.rationale,
                "matching_factors": list(rec.matching_factors),
                "gaps": list(rec.gaps),
                "role": await role_card(session, role),
            }
            for rec, role in recs
        ],
    }


@student_router.post("/recommendations/runs", status_code=202)
async def create_recommendation_run(
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    profile = await session.get(StudentProfile, principal.id)
    if profile is None:
        raise NotFoundError("Student profile not found.")
    await require_scope(session, profile, "platform")
    _, p1 = await _admitted_phase1(session, principal.id)
    _phase1_editable(p1)

    availability = await ai_availability(session, settings)
    # The AI path additionally requires the ai_processing consent scope; until an AI provider is
    # configured (doc 15 B1) the labelled rule-based engine is used and recorded as such.
    method = GenerationMethod.RULE_BASED

    roles = list(
        (
            await session.execute(
                select(CareerRole).where(CareerRole.status == RoleStatus.PUBLISHED)
            )
        ).scalars()
    )
    facts = [
        recommendation_rules.RoleFacts(
            role_id=str(r.id),
            title=r.title,
            sector=r.sector.value,
            criteria=r.eligibility_criteria or {},
            core_skills=tuple(
                s.name
                for crs, s in await _core_skills(session, r.id)
                if crs.importance is SkillImportance.CORE
            ),
        )
        for r in roles
    ]
    student = recommendation_rules.StudentFacts(
        qualification=profile.qualification or "",
        specialization=profile.specialization or "",
        preferred_sector=profile.preferred_sector.value if profile.preferred_sector else "both",
        interests=frozenset(profile.career_interests or []),
    )
    eligible, matches = recommendation_rules.recommend(student, facts)
    run = RecommendationRun(
        id=uuid.uuid4(),
        student_id=principal.id,
        status=GenStatus.COMPLETED,
        method=method,
        # Anonymised input snapshot: no name, email, mobile, DOB or institution (doc 10 §2).
        profile_snapshot={
            "qualification": student.qualification,
            "specialization": student.specialization,
            "preferred_sector": student.preferred_sector,
            "interests": sorted(student.interests),
            "ai_availability": availability.reason,
        },
        eligible_role_ids=[uuid.UUID(r.role_id) for r in eligible],
        completed_at=datetime.now(UTC),
    )
    session.add(run)
    await session.flush()
    for rank, m in enumerate(matches, start=1):
        session.add(
            CareerRecommendation(
                run_id=run.id,
                career_role_id=uuid.UUID(m.role_id),
                rank=rank,
                fit_score=Decimal(str(m.fit_score)),
                rationale=m.rationale,
                matching_factors=list(m.matching_factors),
                gaps=list(m.gaps),
            )
        )
    await audit.record(
        session,
        action="recommendations.generated",
        entity_type="recommendation_run",
        entity_id=run.id,
        actor_id=principal.id,
        actor_role=UserRole.STUDENT,
        after={"method": method.value, "eligible": len(eligible), "returned": len(matches)},
    )
    await session.commit()
    return {"id": run.id, "status": run.status.value, "method": method.value}


@student_router.get("/recommendations/runs/latest")
async def latest_run(
    principal: Principal = Depends(student_only), session: AsyncSession = Depends(get_session)
) -> dict[str, Any]:
    run = (
        await session.execute(
            select(RecommendationRun)
            .where(RecommendationRun.student_id == principal.id)
            .order_by(RecommendationRun.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if run is None:
        raise NotFoundError("No recommendations yet.")
    return await _run_out(session, run)


@student_router.get("/roles/{role_id}")
async def student_role_detail(
    role_id: uuid.UUID,
    recommendation_id: uuid.UUID | None = Query(default=None),
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    role = await session.get(CareerRole, role_id)
    if role is None or role.status is not RoleStatus.PUBLISHED:
        raise NotFoundError("Role not found.")
    if recommendation_id is not None:
        await session.execute(
            update(CareerRecommendation)
            .where(
                CareerRecommendation.id == recommendation_id,
                CareerRecommendation.viewed_at.is_(None),
                CareerRecommendation.run_id.in_(
                    select(RecommendationRun.id).where(RecommendationRun.student_id == principal.id)
                ),
            )
            .values(viewed_at=datetime.now(UTC))
        )
        await session.commit()
    return await role_detail(session, role)


async def _listing_public(
    session: AsyncSession, listing: JobListing, policy: DisplayPolicy
) -> dict[str, Any]:
    org = await session.get(Organization, listing.organization_id)
    source = await session.get(ResearchSource, listing.source_id)
    skills = (
        await session.execute(
            select(Skill)
            .join(JobListingSkill, JobListingSkill.skill_id == Skill.id)
            .where(JobListingSkill.listing_id == listing.id)
        )
    ).scalars()
    out = {
        "id": listing.id,
        "organization": org.name if org else "",
        "title": listing.title,
        "location": listing.location,
        "source_name": source.name if source else "",
        "source_url": listing.source_url,
        "first_retrieved_at": listing.first_retrieved_at,
        "skills": [_skill_ref(s) for s in skills],
    }
    if policy is DisplayPolicy.FULL:
        out["description"] = listing.description
    return out


@student_router.get("/roles/{role_id}/evidence")
async def role_evidence(
    role_id: uuid.UUID, session: AsyncSession = Depends(get_session)
) -> dict[str, Any]:
    role = await session.get(CareerRole, role_id)
    if role is None or role.status is not RoleStatus.PUBLISHED:
        raise NotFoundError("Role not found.")
    rows = (
        await session.execute(
            select(JobListing, ResearchSource)
            .join(JobListingRole, JobListingRole.listing_id == JobListing.id)
            .join(ResearchSource, ResearchSource.id == JobListing.source_id)
            .where(
                JobListingRole.career_role_id == role_id,
                JobListing.verification_status == ListingVerification.VERIFIED,
            )
            .order_by(JobListing.first_retrieved_at.desc())
        )
    ).all()
    items = [
        await _listing_public(session, listing, src.display_policy)
        for listing, src in rows
        if src.display_policy is not DisplayPolicy.AGGREGATE_ONLY
    ]
    return {"items": items, "total": len(rows)}


# --- student: selection & roadmap -----------------------------------------------------------


def _item_out(i: RoadmapItem, skill: Skill | None, method: GenerationMethod) -> dict[str, Any]:
    if i.origin is ContentOrigin.HUMAN_AUTHORED:
        prov = {"kind": "human_authored", "label": "Adjusted by your mentor"}
    else:
        prov = provenance.method(method, roadmap_rules.METHOD_LABEL)
    return {
        "id": i.id,
        "item_type": i.item_type.value,
        "title": i.title,
        "description": i.description,
        "sequence": i.sequence,
        "priority": i.priority.value,
        "target_week": i.target_week,
        "phase_number": i.phase_number,
        "status": i.status.value,
        "skill": _skill_ref(skill) if skill else None,
        "provenance": prov,
    }


async def roadmap_out(session: AsyncSession, roadmap: Roadmap) -> dict[str, Any]:
    rows = (
        await session.execute(
            select(RoadmapItem, Skill)
            .outerjoin(Skill, Skill.id == RoadmapItem.skill_id)
            .where(RoadmapItem.roadmap_id == roadmap.id)
            .order_by(RoadmapItem.sequence)
        )
    ).all()
    selection = await session.get(CareerSelection, roadmap.career_selection_id)
    role = await session.get(CareerRole, selection.career_role_id) if selection else None
    return {
        "id": roadmap.id,
        "version": roadmap.version,
        "status": roadmap.status.value,
        "method": roadmap.method.value,
        "summary": roadmap.summary,
        "provenance": provenance.method(roadmap.method, roadmap_rules.METHOD_LABEL),
        "accepted_at": roadmap.accepted_at,
        "role": {"id": role.id, "title": role.title} if role else None,
        "items": [_item_out(i, s, roadmap.method) for i, s in rows],
    }


async def _current_roadmap(session: AsyncSession, student_id: uuid.UUID) -> Roadmap | None:
    return (
        await session.execute(
            select(Roadmap)
            .where(
                Roadmap.student_id == student_id,
                Roadmap.status.in_([RoadmapStatus.DRAFT, RoadmapStatus.ACTIVE]),
            )
            .order_by(Roadmap.version.desc())
            .limit(1)
        )
    ).scalar_one_or_none()


class SelectionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    career_role_id: uuid.UUID
    recommendation_id: uuid.UUID | None = None


@student_router.post("/career-selection", status_code=201)
async def select_role(
    body: SelectionIn,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    profile = await session.get(StudentProfile, principal.id)
    if profile is None:
        raise NotFoundError("Student profile not found.")
    await require_scope(session, profile, "platform")
    enrolment, p1 = await _admitted_phase1(session, principal.id)
    _phase1_editable(p1)
    if await active_selection(session, principal.id) is not None:
        raise ConflictError("You have already selected a career role.", code="already_selected")
    role = await session.get(CareerRole, body.career_role_id)
    if role is None or role.status is not RoleStatus.PUBLISHED:
        raise NotFoundError("Role not found.")
    analysis = await _published_analysis(session, role.id)
    if analysis is None:
        raise ConflictError(
            "This role is not selectable yet: job-market research is still in progress.",
            code="role_not_selectable",
        )
    if body.recommendation_id is not None:
        owned = await session.scalar(
            select(func.count())
            .select_from(CareerRecommendation)
            .join(RecommendationRun, RecommendationRun.id == CareerRecommendation.run_id)
            .where(
                CareerRecommendation.id == body.recommendation_id,
                RecommendationRun.student_id == principal.id,
                CareerRecommendation.career_role_id == role.id,
            )
        )
        if not owned:
            raise ValidationFailedError(
                "Unknown recommendation.",
                errors=[{"field": "recommendation_id", "message": "Not yours."}],
            )
    selection = CareerSelection(
        id=uuid.uuid4(),
        enrolment_id=enrolment.id,
        student_id=principal.id,
        career_role_id=role.id,
        recommendation_id=body.recommendation_id,
        status=SelectionStatus.ACTIVE,
    )
    session.add(selection)
    await session.flush()

    core = [
        {"skill_id": str(s.id), "name": s.name, "kind": s.kind.value}
        for crs, s in await _core_skills(session, role.id)
        if crs.importance is SkillImportance.CORE
    ]
    summary, planned = roadmap_rules.build(
        role.title, analysis.top_skills, analysis.top_tools, core
    )
    version = (
        int(
            await session.scalar(
                select(func.coalesce(func.max(Roadmap.version), 0)).where(
                    Roadmap.student_id == principal.id
                )
            )
            or 0
        )
        + 1
    )
    roadmap = Roadmap(
        id=uuid.uuid4(),
        student_id=principal.id,
        career_selection_id=selection.id,
        version=version,
        status=RoadmapStatus.DRAFT,
        method=GenerationMethod.RULE_BASED,
        private_analysis_id=analysis.id,
        summary=summary,
    )
    session.add(roadmap)
    await session.flush()
    for p in planned:
        session.add(
            RoadmapItem(
                roadmap_id=roadmap.id,
                item_type=RoadmapItemType(p.item_type),
                title=p.title,
                description=p.description,
                sequence=p.sequence,
                priority=PriorityLevel(p.priority),
                target_week=p.target_week,
                phase_number=p.phase_number,
                skill_id=uuid.UUID(p.skill_id) if p.skill_id else None,
                # System-generated by the rule engine from verified data (see roadmap.method).
                origin=ContentOrigin.IMPORTED,
            )
        )
    await audit.record(
        session,
        action="career.role_selected",
        entity_type="career_selection",
        entity_id=selection.id,
        actor_id=principal.id,
        actor_role=UserRole.STUDENT,
        after={"role": role.title, "analysis_version": analysis.version},
    )
    await session.commit()
    return {
        "id": selection.id,
        "role": {"id": role.id, "title": role.title},
        "status": selection.status.value,
        "selected_at": selection.requested_at,
    }


@student_router.get("/roadmap")
async def get_roadmap(
    principal: Principal = Depends(student_only), session: AsyncSession = Depends(get_session)
) -> dict[str, Any]:
    roadmap = await _current_roadmap(session, principal.id)
    if roadmap is None:
        raise NotFoundError("No roadmap yet. Select a career role first.")
    return await roadmap_out(session, roadmap)


@student_router.post("/roadmap/accept")
async def accept_roadmap(
    principal: Principal = Depends(student_only), session: AsyncSession = Depends(get_session)
) -> dict[str, Any]:
    roadmap = await _current_roadmap(session, principal.id)
    if roadmap is None:
        raise NotFoundError("No roadmap yet.")
    if roadmap.status is RoadmapStatus.DRAFT:
        roadmap.status = RoadmapStatus.ACTIVE
        roadmap.accepted_at = datetime.now(UTC)
        await audit.record(
            session,
            action="roadmap.accepted",
            entity_type="roadmap",
            entity_id=roadmap.id,
            actor_id=principal.id,
            actor_role=UserRole.STUDENT,
        )
        await session.commit()
    return await roadmap_out(session, roadmap)


class ItemStatusIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["not_started", "in_progress", "completed"]


@student_router.patch("/roadmap/items/{item_id}")
async def update_item(
    item_id: uuid.UUID,
    body: ItemStatusIn,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    row = (
        await session.execute(
            select(RoadmapItem, Roadmap)
            .join(Roadmap, Roadmap.id == RoadmapItem.roadmap_id)
            .where(RoadmapItem.id == item_id, Roadmap.student_id == principal.id)
        )
    ).one_or_none()
    if row is None:
        raise NotFoundError("Roadmap item not found.")
    item, roadmap = row
    item.status = ItemStatus(body.status)
    item.completed_at = datetime.now(UTC) if body.status == "completed" else None
    await session.commit()
    skill = await session.get(Skill, item.skill_id) if item.skill_id else None
    return _item_out(item, skill, roadmap.method)


# --- staff: career & roadmap of a student ---------------------------------------------------


@staff_router.get("/students/{student_id}/career")
async def staff_career(
    student_id: uuid.UUID,
    principal: Principal = Depends(staff),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    await ensure_student_in_scope(session, principal, student_id)
    run = (
        await session.execute(
            select(RecommendationRun)
            .where(RecommendationRun.student_id == student_id)
            .order_by(RecommendationRun.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    sel = await active_selection(session, student_id)
    role = await session.get(CareerRole, sel.career_role_id) if sel else None
    return {
        "latest_run": await _run_out(session, run) if run else None,
        "selection": {
            "id": sel.id,
            "role": {"id": role.id, "title": role.title},
            "status": sel.status.value,
            "selected_at": sel.requested_at,
        }
        if sel and role
        else None,
    }


@staff_router.get("/students/{student_id}/roadmap")
async def staff_roadmap(
    student_id: uuid.UUID,
    principal: Principal = Depends(staff),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    await ensure_student_in_scope(session, principal, student_id)
    roadmap = await _current_roadmap(session, student_id)
    if roadmap is None:
        raise NotFoundError("No roadmap yet.")
    return await roadmap_out(session, roadmap)


# --- admin: catalog -------------------------------------------------------------------------


class RoleIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=2, max_length=150)
    sector: Literal["private", "government", "both"]
    summary: str = Field(min_length=10, max_length=500)
    description: str = Field(min_length=20)
    eligibility_text: str = Field(min_length=5)
    eligibility_criteria: dict[str, list[str]] = Field(default_factory=dict)
    industries: list[str] = Field(default_factory=list, max_length=20)
    growth_path: str | None = None

    @field_validator("eligibility_criteria")
    @classmethod
    def _criteria_keys(cls, v: dict[str, list[str]]) -> dict[str, list[str]]:
        allowed = {"qualifications", "specializations", "related_interests"}
        if not set(v) <= allowed:
            raise ValueError(f"allowed keys: {sorted(allowed)}")
        return v


class RolePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=2, max_length=150)
    summary: str | None = Field(default=None, min_length=10, max_length=500)
    description: str | None = Field(default=None, min_length=20)
    eligibility_text: str | None = Field(default=None, min_length=5)
    eligibility_criteria: dict[str, list[str]] | None = None
    industries: list[str] | None = None
    growth_path: str | None = None


async def role_admin_out(session: AsyncSession, role: CareerRole) -> dict[str, Any]:
    detail = await role_detail(session, role)
    skills = await _core_skills(session, role.id)
    return detail | {
        "status": role.status.value,
        "eligibility_criteria": role.eligibility_criteria,
        "skills": [
            {
                "skill": _skill_ref(s),
                "importance": crs.importance.value,
                "portfolio_target_count": crs.portfolio_target_count,
            }
            for crs, s in skills
        ],
    }


@admin_router.get("/roles")
async def admin_roles(session: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    roles = (await session.execute(select(CareerRole).order_by(CareerRole.title))).scalars()
    return {"items": [await role_admin_out(session, r) for r in roles]}


@admin_router.post("/roles", status_code=201)
async def create_role(
    body: RoleIn,
    principal: Principal = Depends(admin_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    slug = _slugify(body.title)
    if (await session.execute(select(CareerRole.id).where(CareerRole.slug == slug))).first():
        raise ConflictError("A role with this title already exists.", code="duplicate_role")
    role = CareerRole(
        id=uuid.uuid4(),
        slug=slug,
        title=body.title.strip(),
        sector=Sector(body.sector),
        summary=body.summary,
        description=body.description,
        eligibility_text=body.eligibility_text,
        eligibility_criteria=body.eligibility_criteria,
        industries=body.industries,
        growth_path=body.growth_path,
        status=RoleStatus.DRAFT,
        origin=ContentOrigin.HUMAN_AUTHORED,
        created_by=principal.id,
    )
    session.add(role)
    await audit.record(
        session,
        action="role.created",
        entity_type="career_role",
        entity_id=role.id,
        actor_id=principal.id,
        actor_role=principal.role,
        after={"title": role.title},
    )
    await session.commit()
    return await role_admin_out(session, role)


@admin_router.get("/roles/{role_id}")
async def get_role(
    role_id: uuid.UUID, session: AsyncSession = Depends(get_session)
) -> dict[str, Any]:
    role = await session.get(CareerRole, role_id)
    if role is None:
        raise NotFoundError("Role not found.")
    return await role_admin_out(session, role)


@admin_router.patch("/roles/{role_id}")
async def patch_role(
    role_id: uuid.UUID,
    body: RolePatch,
    principal: Principal = Depends(admin_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    role = await session.get(CareerRole, role_id, with_for_update=True)
    if role is None:
        raise NotFoundError("Role not found.")
    data = body.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(role, k, v)
    # Staff editing drafted content takes ownership of it: it is no longer "pending review".
    role.origin = ContentOrigin.HUMAN_AUTHORED
    await audit.record(
        session,
        action="role.updated",
        entity_type="career_role",
        entity_id=role.id,
        actor_id=principal.id,
        actor_role=principal.role,
        after={"fields": sorted(data)},
    )
    await session.commit()
    return await role_admin_out(session, role)


@admin_router.post("/roles/{role_id}/publish")
async def publish_role(
    role_id: uuid.UUID,
    principal: Principal = Depends(admin_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    role = await session.get(CareerRole, role_id, with_for_update=True)
    if role is None:
        raise NotFoundError("Role not found.")
    if role.status is not RoleStatus.PUBLISHED:
        role.status = RoleStatus.PUBLISHED
        role.published_at = datetime.now(UTC)
        role.published_by = principal.id
        await audit.record(
            session,
            action="role.published",
            entity_type="career_role",
            entity_id=role.id,
            actor_id=principal.id,
            actor_role=principal.role,
        )
        await session.commit()
    return await role_admin_out(session, role)


class RoleSkillIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    skill_id: uuid.UUID
    importance: Literal["core", "secondary"]
    portfolio_target_count: int | None = Field(default=None, ge=1, le=50)


class RoleSkillsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    items: list[RoleSkillIn] = Field(max_length=40)


@admin_router.put("/roles/{role_id}/skills")
async def set_role_skills(
    role_id: uuid.UUID,
    body: RoleSkillsIn,
    principal: Principal = Depends(admin_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    role = await session.get(CareerRole, role_id, with_for_update=True)
    if role is None:
        raise NotFoundError("Role not found.")
    ids = [i.skill_id for i in body.items]
    if len(set(ids)) != len(ids):
        raise ValidationFailedError("Each skill may appear once.")
    found = (
        set((await session.execute(select(Skill.id).where(Skill.id.in_(ids)))).scalars())
        if ids
        else set()
    )
    if found != set(ids):
        raise ValidationFailedError("Unknown skill in list.")
    default_target = int(
        await settings_store.get_value(session, "portfolio.default_target_per_skill", 10)
    )
    await session.execute(delete(CareerRoleSkill).where(CareerRoleSkill.career_role_id == role_id))
    for rank, item in enumerate(body.items, start=1):
        target = item.portfolio_target_count
        if target is None and item.importance == "core":
            target = default_target  # decision 4: default 10 per core skill/tool
        session.add(
            CareerRoleSkill(
                career_role_id=role_id,
                skill_id=item.skill_id,
                importance=SkillImportance(item.importance),
                rank=rank,
                portfolio_target_count=target,
                source=RoleSkillSource.ADMIN,
                updated_by=principal.id,
            )
        )
    await audit.record(
        session,
        action="role.skills_set",
        entity_type="career_role",
        entity_id=role_id,
        actor_id=principal.id,
        actor_role=principal.role,
        after={
            "items": [
                {
                    "skill_id": str(i.skill_id),
                    "importance": i.importance,
                    "target": i.portfolio_target_count,
                }
                for i in body.items
            ]
        },
    )
    await session.commit()
    return await role_admin_out(session, role)


class SkillIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=120)
    kind: Literal["skill", "tool"]
    category: str | None = Field(default=None, max_length=60)


@admin_router.get("/skills")
async def list_skills(session: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    rows = (
        await session.execute(
            select(Skill).where(Skill.is_active.is_(True)).order_by(Skill.kind, Skill.name)
        )
    ).scalars()
    return {"items": [_skill_ref(s) | {"category": s.category} for s in rows]}


@admin_router.post("/skills", status_code=201)
async def create_skill(
    body: SkillIn,
    principal: Principal = Depends(admin_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    norm = _normalize(body.name)
    if (await session.execute(select(Skill.id).where(Skill.normalized_name == norm))).first():
        raise ConflictError("This skill already exists.", code="duplicate_skill")
    skill = Skill(
        id=uuid.uuid4(),
        name=body.name.strip(),
        normalized_name=norm,
        kind=SkillKind(body.kind),
        category=body.category,
    )
    session.add(skill)
    await audit.record(
        session,
        action="skill.created",
        entity_type="skill",
        entity_id=skill.id,
        actor_id=principal.id,
        actor_role=principal.role,
        after={"name": skill.name, "kind": body.kind},
    )
    await session.commit()
    return _skill_ref(skill) | {"category": skill.category}


# --- admin: organizations & listings --------------------------------------------------------


class OrganizationIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=2, max_length=255)
    website: HttpUrl | None = None


@admin_router.get("/organizations")
async def list_orgs(session: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    rows = (await session.execute(select(Organization).order_by(Organization.name))).scalars()
    return {"items": [{"id": o.id, "name": o.name, "website": o.website} for o in rows]}


@admin_router.post("/organizations", status_code=201)
async def create_org(
    body: OrganizationIn,
    principal: Principal = Depends(admin_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    if body.website is not None and body.website.scheme != "https":
        raise ValidationFailedError(
            "Website must use https.", errors=[{"field": "website", "message": "https required"}]
        )
    norm = _normalize(body.name)
    if (
        await session.execute(select(Organization.id).where(Organization.normalized_name == norm))
    ).first():
        raise ConflictError("This organisation already exists.", code="duplicate_organization")
    org = Organization(
        id=uuid.uuid4(),
        name=body.name.strip(),
        normalized_name=norm,
        website=str(body.website) if body.website else None,
    )
    session.add(org)
    await audit.record(
        session,
        action="organization.created",
        entity_type="organization",
        entity_id=org.id,
        actor_id=principal.id,
        actor_role=principal.role,
        after={"name": org.name},
    )
    await session.commit()
    return {"id": org.id, "name": org.name, "website": org.website}


class ListingIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    organization_id: uuid.UUID
    title: str = Field(min_length=2, max_length=255)
    description: str = Field(min_length=50, max_length=20000)
    source_url: HttpUrl
    retrieved_at: datetime
    location: str | None = Field(default=None, max_length=200)
    role_ids: list[uuid.UUID] = Field(min_length=1, max_length=10)
    skill_ids: list[uuid.UUID] = Field(min_length=1, max_length=40)


class ListingPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=2, max_length=255)
    description: str | None = Field(default=None, min_length=50, max_length=20000)
    location: str | None = Field(default=None, max_length=200)
    role_ids: list[uuid.UUID] | None = Field(default=None, min_length=1, max_length=10)
    skill_ids: list[uuid.UUID] | None = Field(default=None, min_length=1, max_length=40)


async def listing_admin_out(session: AsyncSession, listing: JobListing) -> dict[str, Any]:
    public = await _listing_public(session, listing, DisplayPolicy.FULL)
    verifier = await session.get(User, listing.verified_by) if listing.verified_by else None
    role_ids = (
        await session.execute(
            select(JobListingRole.career_role_id).where(JobListingRole.listing_id == listing.id)
        )
    ).scalars()
    return public | {
        "verification_status": listing.verification_status.value,
        "verified_by": {
            "id": verifier.id,
            "full_name": verifier.full_name,
            "role": verifier.role.value,
        }
        if verifier
        else None,
        "verified_at": listing.verified_at,
        "rejection_reason": listing.rejection_reason,
        "role_ids": list(role_ids),
    }


async def _check_ids(session: AsyncSession, model: Any, ids: list[uuid.UUID], field: str) -> None:
    found = set((await session.execute(select(model.id).where(model.id.in_(ids)))).scalars())
    if found != set(ids):
        raise ValidationFailedError(
            f"Unknown id in {field}.", errors=[{"field": field, "message": "Unknown id."}]
        )


async def _set_listing_links(
    session: AsyncSession,
    listing_id: uuid.UUID,
    role_ids: list[uuid.UUID] | None,
    skill_ids: list[uuid.UUID] | None,
    actor: uuid.UUID,
) -> None:
    if role_ids is not None:
        await _check_ids(session, CareerRole, role_ids, "role_ids")
        await session.execute(delete(JobListingRole).where(JobListingRole.listing_id == listing_id))
        for rid in dict.fromkeys(role_ids):
            session.add(JobListingRole(listing_id=listing_id, career_role_id=rid, linked_by=actor))
    if skill_ids is not None:
        await _check_ids(session, Skill, skill_ids, "skill_ids")
        await session.execute(
            delete(JobListingSkill).where(JobListingSkill.listing_id == listing_id)
        )
        for sid in dict.fromkeys(skill_ids):
            session.add(
                JobListingSkill(
                    listing_id=listing_id,
                    skill_id=sid,
                    origin=ExtractionActor.ADMIN,
                    tagged_by=actor,
                )
            )


@admin_router.get("/research/listings")
async def list_listings(
    role_id: uuid.UUID | None = Query(default=None),
    status: str | None = Query(default=None),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    stmt = select(JobListing).order_by(JobListing.created_at.desc())
    if role_id is not None:
        stmt = stmt.join(JobListingRole, JobListingRole.listing_id == JobListing.id).where(
            JobListingRole.career_role_id == role_id
        )
    if status:
        stmt = stmt.where(JobListing.verification_status == ListingVerification(status))
    rows = list((await session.execute(stmt.limit(500))).scalars())
    return {"items": [await listing_admin_out(session, x) for x in rows], "total": len(rows)}


@admin_router.post("/research/listings", status_code=201)
async def create_listing(
    body: ListingIn,
    request: Request,
    principal: Principal = Depends(admin_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    if body.source_url.scheme != "https":
        raise ValidationFailedError(
            "Source URL must use https.",
            errors=[{"field": "source_url", "message": "https required"}],
        )
    retrieved = (
        body.retrieved_at if body.retrieved_at.tzinfo else body.retrieved_at.replace(tzinfo=UTC)
    )
    if retrieved > datetime.now(UTC):
        raise ValidationFailedError(
            "Collection date cannot be in the future.",
            errors=[{"field": "retrieved_at", "message": "Cannot be in the future."}],
        )
    org = await session.get(Organization, body.organization_id)
    if org is None:
        raise ValidationFailedError(
            "Unknown organisation.", errors=[{"field": "organization_id", "message": "Unknown id."}]
        )
    source = (
        await session.execute(select(ResearchSource).where(ResearchSource.code == "manual_private"))
    ).scalar_one()
    content_hash = hashlib.sha256(
        f"{org.normalized_name}|{_normalize(body.title)}|{_normalize(body.description)}".encode()
    ).hexdigest()
    if (
        await session.execute(select(JobListing.id).where(JobListing.content_hash == content_hash))
    ).first():
        raise ConflictError("This listing already exists.", code="duplicate_listing")
    listing = JobListing(
        id=uuid.uuid4(),
        organization_id=org.id,
        source_id=source.id,
        source_url=str(body.source_url),
        first_retrieved_at=retrieved,
        last_retrieved_at=retrieved,
        title=body.title.strip(),
        description=body.description.strip(),
        location=body.location,
        content_hash=content_hash,
        verification_status=ListingVerification.UNVERIFIED,
        extraction_status=ExtractionStatus.NOT_REQUIRED,
        entered_by=principal.id,
    )
    session.add(listing)
    await session.flush()
    await _set_listing_links(session, listing.id, body.role_ids, body.skill_ids, principal.id)
    await audit.record(
        session,
        action="listing.created",
        entity_type="job_listing",
        entity_id=listing.id,
        actor_id=principal.id,
        actor_role=principal.role,
        after={"source_url": listing.source_url},
    )
    await session.commit()
    return await listing_admin_out(session, listing)


@admin_router.patch("/research/listings/{listing_id}")
async def patch_listing(
    listing_id: uuid.UUID,
    body: ListingPatch,
    principal: Principal = Depends(admin_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    listing = await session.get(JobListing, listing_id, with_for_update=True)
    if listing is None:
        raise NotFoundError("Listing not found.")
    if listing.verification_status is not ListingVerification.UNVERIFIED:
        raise ConflictError("Only unverified listings can be edited.", code="listing_locked")
    data = body.model_dump(exclude_unset=True)
    for key in ("title", "description", "location"):
        if key in data:
            setattr(listing, key, data[key])
    await _set_listing_links(
        session, listing.id, data.get("role_ids"), data.get("skill_ids"), principal.id
    )
    await audit.record(
        session,
        action="listing.updated",
        entity_type="job_listing",
        entity_id=listing.id,
        actor_id=principal.id,
        actor_role=principal.role,
        after={"fields": sorted(data)},
    )
    await session.commit()
    return await listing_admin_out(session, listing)


class VerifyIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    listing_ids: list[uuid.UUID] = Field(min_length=1, max_length=200)
    decision: Literal["verified", "rejected"]
    reason: str | None = Field(default=None, max_length=300)


@admin_router.post("/research/listings/verify")
async def verify_listings(
    body: VerifyIn,
    principal: Principal = Depends(admin_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, int]:
    if body.decision == "rejected" and not body.reason:
        raise ValidationFailedError("A reason is required to reject listings.")
    rows = list(
        (
            await session.execute(
                select(JobListing)
                .where(
                    JobListing.id.in_(body.listing_ids),
                    JobListing.verification_status == ListingVerification.UNVERIFIED,
                )
                .with_for_update()
            )
        ).scalars()
    )
    now = datetime.now(UTC)
    for listing in rows:
        if body.decision == "verified":
            tagged = await session.scalar(
                select(func.count())
                .select_from(JobListingSkill)
                .where(JobListingSkill.listing_id == listing.id)
            )
            if not tagged:
                raise ConflictError(
                    "Tag at least one skill or tool before verifying.", code="listing_untagged"
                )
            listing.verification_status = ListingVerification.VERIFIED
        else:
            listing.verification_status = ListingVerification.REJECTED
            listing.rejection_reason = body.reason
        listing.verified_by = principal.id
        listing.verified_at = now
        await audit.record(
            session,
            action=f"listing.{body.decision}",
            entity_type="job_listing",
            entity_id=listing.id,
            actor_id=principal.id,
            actor_role=principal.role,
            reason=body.reason,
        )
    await session.commit()
    return {"updated": len(rows)}


# --- admin: analyses ------------------------------------------------------------------------


@admin_router.post("/roles/{role_id}/analyses", status_code=201)
async def generate_analysis(
    role_id: uuid.UUID,
    principal: Principal = Depends(admin_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    role = await session.get(CareerRole, role_id)
    if role is None:
        raise NotFoundError("Role not found.")
    listings = list(
        (
            await session.execute(
                select(JobListing)
                .join(JobListingRole, JobListingRole.listing_id == JobListing.id)
                .join(ResearchSource, ResearchSource.id == JobListing.source_id)
                .where(
                    JobListingRole.career_role_id == role_id,
                    JobListing.verification_status == ListingVerification.VERIFIED,
                    ResearchSource.market_segment == MarketSegment.PRIVATE,
                )
            )
        ).scalars()
    )
    if not listings:
        raise ConflictError("No verified listings for this role yet.", code="no_evidence")
    facts = []
    for x in listings:
        skills = (
            await session.execute(
                select(Skill)
                .join(JobListingSkill, JobListingSkill.skill_id == Skill.id)
                .where(JobListingSkill.listing_id == x.id)
            )
        ).scalars()
        facts.append(
            market.ListingFacts(
                x.id, x.organization_id, tuple((s.id, s.name, s.kind.value) for s in skills)
            )
        )
    result = market.aggregate(facts)
    version = (
        int(
            await session.scalar(
                select(func.coalesce(func.max(RoleMarketAnalysis.version), 0)).where(
                    RoleMarketAnalysis.career_role_id == role_id,
                    RoleMarketAnalysis.market_segment == MarketSegment.PRIVATE,
                )
            )
            or 0
        )
        + 1
    )
    analysis = RoleMarketAnalysis(
        id=uuid.uuid4(),
        career_role_id=role_id,
        market_segment=MarketSegment.PRIVATE,
        version=version,
        status=AnalysisStatus.DRAFT,
        listings_analyzed=result["listings_analyzed"],
        organizations_covered=result["organizations_covered"],
        coverage_target=int(
            await settings_store.get_value(session, "research.coverage_target", 200)
        ),
        data_window_start=min(x.first_retrieved_at for x in listings),
        data_window_end=max(x.last_retrieved_at for x in listings),
        top_skills=result["top_skills"],
        top_tools=result["top_tools"],
        aggregation_version=result["aggregation_version"],
        generated_by=principal.id,
    )
    session.add(analysis)
    await session.flush()
    for x in listings:
        session.add(
            AnalysisListing(analysis_id=analysis.id, listing_id=x.id)
        )  # frozen evidence set
    await audit.record(
        session,
        action="analysis.generated",
        entity_type="role_market_analysis",
        entity_id=analysis.id,
        actor_id=principal.id,
        actor_role=principal.role,
        after={"version": version, "listings": len(listings)},
    )
    await session.commit()
    return analysis_out(analysis)


@admin_router.get("/roles/{role_id}/analyses")
async def list_analyses(
    role_id: uuid.UUID, session: AsyncSession = Depends(get_session)
) -> dict[str, Any]:
    rows = (
        await session.execute(
            select(RoleMarketAnalysis)
            .where(RoleMarketAnalysis.career_role_id == role_id)
            .order_by(RoleMarketAnalysis.version.desc())
        )
    ).scalars()
    return {"items": [analysis_out(a) for a in rows]}


@admin_router.post("/analyses/{analysis_id}/publish")
async def publish_analysis(
    analysis_id: uuid.UUID,
    principal: Principal = Depends(admin_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    analysis = await session.get(RoleMarketAnalysis, analysis_id, with_for_update=True)
    if analysis is None:
        raise NotFoundError("Analysis not found.")
    if analysis.status is not AnalysisStatus.DRAFT:
        raise ConflictError(
            "Only draft analyses can be published.", code="invalid_state_transition"
        )
    await session.execute(
        update(RoleMarketAnalysis)
        .where(
            RoleMarketAnalysis.career_role_id == analysis.career_role_id,
            RoleMarketAnalysis.market_segment == analysis.market_segment,
            RoleMarketAnalysis.status == AnalysisStatus.PUBLISHED,
        )
        .values(status=AnalysisStatus.SUPERSEDED)
    )
    await session.flush()
    analysis.status = AnalysisStatus.PUBLISHED
    analysis.published_by = principal.id
    analysis.published_at = datetime.now(UTC)
    await audit.record(
        session,
        action="analysis.published",
        entity_type="role_market_analysis",
        entity_id=analysis.id,
        actor_id=principal.id,
        actor_role=principal.role,
        after={"version": analysis.version},
    )
    await session.commit()
    return analysis_out(analysis)
