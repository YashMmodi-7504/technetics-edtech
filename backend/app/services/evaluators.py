"""Phase requirement evaluators (registered by key; rows live in phase_requirements).

Each evaluator answers from the database at the moment of the request — never from client
input. Imported once at app start-up so the registry is populated.
"""

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    CareerRole,
    CareerSelection,
    Phase1PdfSubmission,
    Phase1RoleFinding,
    Phase1StudentRole,
    RecommendationRun,
    Roadmap,
    StudentProfile,
)
from app.models.enums_p1 import GenStatus, RoadmapStatus, SelectionStatus, SkillKind
from app.models.phase1_core import FINDINGS_PER_KIND, ROLE_LIMIT, PdfSubmissionStatus
from app.services import settings_store
from app.services.phase_view import (
    EvalContext,
    EvalResult,
    evaluator,
    register_selected_role_loader,
)

# --- Phase 1: Core Skills (active requirement set, migration 0009) --------------------------


async def roles_with_complete_findings(session: AsyncSession, enrolment_id: Any) -> int:
    """Roles that have exactly FINDINGS_PER_KIND skills and FINDINGS_PER_KIND tools."""
    per_role = (
        select(
            Phase1RoleFinding.student_role_id,
            func.count().filter(Phase1RoleFinding.kind == SkillKind.SKILL).label("skills"),
            func.count().filter(Phase1RoleFinding.kind == SkillKind.TOOL).label("tools"),
        )
        .join(Phase1StudentRole, Phase1StudentRole.id == Phase1RoleFinding.student_role_id)
        .where(Phase1StudentRole.enrolment_id == enrolment_id)
        .group_by(Phase1RoleFinding.student_role_id)
        .subquery()
    )
    n = await session.scalar(
        select(func.count())
        .select_from(per_role)
        .where(per_role.c.skills == FINDINGS_PER_KIND, per_role.c.tools == FINDINGS_PER_KIND)
    )
    return int(n or 0)


async def role_count(session: AsyncSession, enrolment_id: Any) -> int:
    n = await session.scalar(
        select(func.count())
        .select_from(Phase1StudentRole)
        .where(Phase1StudentRole.enrolment_id == enrolment_id)
    )
    return int(n or 0)


async def core_skill_count(session: AsyncSession, enrolment_id: Any) -> int:
    n = await session.scalar(
        select(func.count())
        .select_from(Phase1RoleFinding)
        .join(Phase1StudentRole, Phase1StudentRole.id == Phase1RoleFinding.student_role_id)
        .where(
            Phase1StudentRole.enrolment_id == enrolment_id,
            Phase1StudentRole.is_preferred.is_(True),
            Phase1RoleFinding.is_core.is_(True),
        )
    )
    return int(n or 0)


@evaluator("phase1_roles_recorded")
async def phase1_roles_recorded(
    session: AsyncSession, ctx: EvalContext, _p: dict[str, Any]
) -> EvalResult:
    n = await role_count(session, ctx.enrolment_id)
    return EvalResult(met=n == ROLE_LIMIT, current=n, target=ROLE_LIMIT)


@evaluator("phase1_findings_recorded")
async def phase1_findings_recorded(
    session: AsyncSession, ctx: EvalContext, _p: dict[str, Any]
) -> EvalResult:
    n = await roles_with_complete_findings(session, ctx.enrolment_id)
    return EvalResult(met=n == ROLE_LIMIT, current=n, target=ROLE_LIMIT)


@evaluator("phase1_preferred_role")
async def phase1_preferred_role(
    session: AsyncSession, ctx: EvalContext, _p: dict[str, Any]
) -> EvalResult:
    n = await session.scalar(
        select(func.count())
        .select_from(Phase1StudentRole)
        .where(
            Phase1StudentRole.enrolment_id == ctx.enrolment_id,
            Phase1StudentRole.is_preferred.is_(True),
        )
    )
    return EvalResult(met=bool(n))


@evaluator("phase1_core_skills")
async def phase1_core_skills(
    session: AsyncSession, ctx: EvalContext, _p: dict[str, Any]
) -> EvalResult:
    target = int(await settings_store.get_value(session, "phase1.min_core_skills", 1))
    n = await core_skill_count(session, ctx.enrolment_id)
    return EvalResult(met=n >= target, current=n, target=target)


@evaluator("phase1_pdf_approved")
async def phase1_pdf_approved(
    session: AsyncSession, ctx: EvalContext, _p: dict[str, Any]
) -> EvalResult:
    n = await session.scalar(
        select(func.count())
        .select_from(Phase1PdfSubmission)
        .where(
            Phase1PdfSubmission.enrolment_id == ctx.enrolment_id,
            Phase1PdfSubmission.status == PdfSubmissionStatus.APPROVED,
        )
    )
    return EvalResult(met=bool(n))


# --- Phase 1: earlier "career discovery" requirement set (deactivated by 0009, kept) ---------


@evaluator("profile_complete")
async def profile_complete(
    session: AsyncSession, ctx: EvalContext, _p: dict[str, Any]
) -> EvalResult:
    profile = await session.get(StudentProfile, ctx.student_id)
    return EvalResult(met=profile is not None and profile.onboarding_completed_at is not None)


@evaluator("recommendations_generated")
async def recommendations_generated(
    session: AsyncSession, ctx: EvalContext, _p: dict[str, Any]
) -> EvalResult:
    n = await session.scalar(
        select(func.count())
        .select_from(RecommendationRun)
        .where(
            RecommendationRun.student_id == ctx.student_id,
            RecommendationRun.status == GenStatus.COMPLETED,
        )
    )
    return EvalResult(met=bool(n))


async def active_selection(session: AsyncSession, student_id: Any) -> CareerSelection | None:
    return (
        await session.execute(
            select(CareerSelection).where(
                CareerSelection.student_id == student_id,
                CareerSelection.status == SelectionStatus.ACTIVE,
            )
        )
    ).scalar_one_or_none()


@evaluator("role_selected")
async def role_selected(session: AsyncSession, ctx: EvalContext, _p: dict[str, Any]) -> EvalResult:
    return EvalResult(met=await active_selection(session, ctx.student_id) is not None)


@evaluator("roadmap_accepted")
async def roadmap_accepted(
    session: AsyncSession, ctx: EvalContext, _p: dict[str, Any]
) -> EvalResult:
    n = await session.scalar(
        select(func.count())
        .select_from(Roadmap)
        .where(
            Roadmap.student_id == ctx.student_id,
            Roadmap.status == RoadmapStatus.ACTIVE,
            Roadmap.accepted_at.is_not(None),
        )
    )
    return EvalResult(met=bool(n))


async def _selected_role(session: AsyncSession, student_id: Any) -> dict[str, Any] | None:
    """The student's preferred role from Phase 1 Core Skills (falls back to the earlier
    career-discovery selection, which no new student creates)."""
    preferred = (
        await session.execute(
            select(Phase1StudentRole.id, Phase1StudentRole.title).where(
                Phase1StudentRole.student_id == student_id, Phase1StudentRole.is_preferred.is_(True)
            )
        )
    ).first()
    if preferred is not None:
        return {"id": preferred.id, "title": preferred.title}
    sel = await active_selection(session, student_id)
    if sel is None:
        return None
    role = await session.get(CareerRole, sel.career_role_id)
    return {"id": role.id, "title": role.title} if role else None


register_selected_role_loader(_selected_role)


# --- Phase 2: Process Management (migration 0014) ---------------------------------------------
# Eight criteria, each its own requirement row, all read from one snapshot of the student's
# active project (app/services/phase2_completion.py). Targets come from the row's params.


def _register_phase2(evaluator_key: str) -> None:
    async def evaluate_phase2(
        session: AsyncSession, ctx: EvalContext, params: dict[str, Any]
    ) -> EvalResult:
        from app.services import phase2_completion

        facts = await phase2_completion.load_facts(session, ctx.enrolment_id)
        current = facts.current(evaluator_key)
        target = phase2_completion.target(evaluator_key, params)
        return EvalResult(met=current >= target, current=current, target=target)

    evaluate_phase2.__name__ = evaluator_key
    evaluator(evaluator_key)(evaluate_phase2)


for _key in (
    "phase2_active_project",
    "phase2_milestones",
    "phase2_active_tasks",
    "phase2_daily_completion",
    "phase2_weekly_completion",
    "phase2_quarterly_completion",
    "phase2_completed_periods",
    "phase2_evidence_on_completed_task",
):
    _register_phase2(_key)


# --- Phase 3: Digital Footprint (migration 0012) ----------------------------------------------


@evaluator("phase3_github_repositories")
async def phase3_github_repositories(
    session: AsyncSession, ctx: EvalContext, params: dict[str, Any]
) -> EvalResult:
    """Met when each category (SQL, Python, Power BI) has `per_category` stored links that still
    pass the GitHub link validator, with no repository used twice (re-validated here)."""
    from app.engines.github_links import is_canonical, parse_repository_url
    from app.models.phase3 import Phase3Repository, RepoCategory

    per_category = int(params.get("per_category", 10))
    rows = (
        await session.execute(
            select(Phase3Repository).where(Phase3Repository.enrolment_id == ctx.enrolment_id)
        )
    ).scalars()
    valid: dict[RepoCategory, int] = dict.fromkeys(RepoCategory, 0)
    seen: set[str] = set()
    for r in rows:
        if not is_canonical(r.url):
            continue
        key = parse_repository_url(r.url).key
        if key in seen or key != r.repo_key:
            continue
        seen.add(key)
        valid[r.category] += 1
    current = sum(min(n, per_category) for n in valid.values())
    target = per_category * len(RepoCategory)
    return EvalResult(met=current >= target, current=current, target=target)


# --- Phase 4: Communication Skills (migration 0013) -------------------------------------------
# Each requirement re-validates the stored work with the same rules the API uses on save
# (app/services/phase4_status.py).


async def _phase4_result(
    session: AsyncSession, ctx: EvalContext, module: str, params: dict[str, Any]
) -> EvalResult:
    from app.services import phase4_status

    state = await phase4_status.load_state(session, ctx.enrolment_id)
    evaluator_key = {
        "speaking": "phase4_speaking_practice",
        "interview": "phase4_interview",
    }.get(module)
    results = phase4_status.all_results(state, {evaluator_key: params} if evaluator_key else {})
    r = results[module]
    return EvalResult(met=r.met, current=r.current, target=r.target)


@evaluator("phase4_introductions")
async def phase4_introductions(
    session: AsyncSession, ctx: EvalContext, params: dict[str, Any]
) -> EvalResult:
    """Met when the 30-second, 60-second and 2-minute introductions are within their ranges."""
    return await _phase4_result(session, ctx, "introduction", params)


@evaluator("phase4_project_stories")
async def phase4_project_stories(
    session: AsyncSession, ctx: EvalContext, params: dict[str, Any]
) -> EvalResult:
    """Met when SQL, Python and Power BI stories are complete, honesty is confirmed and each still
    references the same Phase 3 repository (a cleared or replaced repository needs review)."""
    return await _phase4_result(session, ctx, "project_stories", params)


@evaluator("phase4_speaking_practice")
async def phase4_speaking_practice(
    session: AsyncSession, ctx: EvalContext, params: dict[str, Any]
) -> EvalResult:
    """Met when at least `min_sessions` confirmed practice sessions are logged."""
    return await _phase4_result(session, ctx, "speaking", params)


@evaluator("phase4_professional")
async def phase4_professional(
    session: AsyncSession, ctx: EvalContext, params: dict[str, Any]
) -> EvalResult:
    """Met when all four professional-communication rewrites are valid."""
    return await _phase4_result(session, ctx, "professional", params)


@evaluator("phase4_interview")
async def phase4_interview(
    session: AsyncSession, ctx: EvalContext, params: dict[str, Any]
) -> EvalResult:
    """Met when the target job role is saved in Interview Preparation, Step 1. Interview
    questions and answers are prepared outside the platform and are never stored."""
    return await _phase4_result(session, ctx, "interview", params)


@evaluator("phase4_showcase")
async def phase4_showcase(
    session: AsyncSession, ctx: EvalContext, params: dict[str, Any]
) -> EvalResult:
    """Met when the six outline sections, three Q&A pairs and both self-assessments are done."""
    return await _phase4_result(session, ctx, "showcase", params)
