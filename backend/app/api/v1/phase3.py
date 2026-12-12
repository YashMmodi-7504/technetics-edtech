"""Phase 3 — Digital Footprint (doc phase-3-implementation-plan.md §8).

Part A: six instruction steps with optional progress checkboxes. Part B: 30 GitHub repository
links (10 SQL, 10 Python, 10 Power BI), each a project title and a canonical repository URL.

Integrity rules enforced here:
- Only titles and canonical `https://github.com/<owner>/<repo>` URLs are stored. No files,
  screenshots, LinkedIn URLs or project outputs; GitHub is never fetched or visited.
- Access follows the phase access policy; Phase 3 does not depend on Phase 1 or 2 completion.
- Completion goes through the phase engine (`complete_by_validation`) only when Phase 3 is
  actually unlocked; all 30 links are re-validated on the server first. Access to a locked phase
  under the `open` policy never makes it completable. Saving the 30th link never completes it.
- Students only ever see and change their own enrolment's records.
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    Principal,
    client_ip,
    get_session,
    get_settings_dep,
    require_csrf,
    require_roles,
)
from app.api.v1.mentor_staff import ensure_student_in_scope
from app.core.config import Settings
from app.core.errors import AppError, ConflictError, NotFoundError, ValidationFailedError
from app.engines.github_links import (
    RAW_URL_MAX,
    TITLE_MAX,
    VALIDATOR_VERSION,
    LinkError,
    clean_title,
    is_canonical,
    parse_repository_url,
)
from app.models import AuditLog, Enrolment, StudentPhaseProgress, StudentProfile
from app.models.enums import EnrolmentStatus, PhaseStatus, UserRole
from app.models.phase3 import (
    SLOTS_PER_CATEGORY,
    STEP_KEYS,
    Phase3Repository,
    Phase3StepProgress,
    RepoCategory,
)
from app.services import audit, notifications, phase_access, phases
from app.services.consent import require_scope
from app.services.phase3_content import STEPS

student_only = require_roles(UserRole.STUDENT)
staff = require_roles(UserRole.MENTOR, UserRole.ADMIN, UserRole.SUPER_ADMIN)
student_router = APIRouter(
    prefix="/student/phase-3",
    tags=["phase3"],
    dependencies=[Depends(student_only), Depends(require_csrf)],
)
staff_router = APIRouter(
    prefix="/staff/students",
    tags=["phase3"],
    dependencies=[Depends(staff), Depends(require_csrf)],
)

SAVES_PER_HOUR = 120
CATEGORY_LABEL = {
    RepoCategory.SQL: "SQL",
    RepoCategory.PYTHON: "Python",
    RepoCategory.POWER_BI: "Power BI",
}
COMPLETABLE = (PhaseStatus.IN_PROGRESS, PhaseStatus.CHANGES_REQUESTED)


class NotAdmittedError(AppError):
    status_code, code, title = 409, "not_admitted", "Not admitted"


# --- context ------------------------------------------------------------------------------------


async def _enrolment_and_row(
    session: AsyncSession, student_id: uuid.UUID, *, lock: bool = False
) -> tuple[Enrolment, StudentPhaseProgress | None]:
    enrolment = (
        await session.execute(
            select(Enrolment).where(
                Enrolment.student_id == student_id,
                Enrolment.status.in_((EnrolmentStatus.ADMITTED, EnrolmentStatus.COMPLETED)),
            )
        )
    ).scalar_one_or_none()
    if enrolment is None:
        raise NotAdmittedError("Phase 3 opens after your admission is confirmed.")
    query = select(StudentPhaseProgress).where(
        StudentPhaseProgress.enrolment_id == enrolment.id,
        StudentPhaseProgress.phase_number == 3,
    )
    if lock:
        query = query.with_for_update()
    return enrolment, (await session.execute(query)).scalar_one_or_none()


async def _context(
    session: AsyncSession,
    principal: Principal,
    settings: Settings,
    *,
    write: bool = False,
    lock: bool = False,
) -> tuple[Enrolment, StudentPhaseProgress]:
    """Admission + phase access policy (+ consent, and not yet completed, for writes)."""
    if write:
        profile = await session.get(StudentProfile, principal.id)
        if profile is None:
            raise NotFoundError("Student profile not found.")
        await require_scope(session, profile, "platform")
    enrolment, row = await _enrolment_and_row(session, principal.id, lock=lock)
    if row is None or not phase_access.can_access(settings.phase_access_policy, row):
        raise phase_access.PhaseNotAccessibleError("Phase 3 is not open yet.")
    if write and row.status is PhaseStatus.COMPLETED:
        raise ConflictError(
            "Phase 3 is complete; your GitHub links can no longer be changed.", code="phase_locked"
        )
    return enrolment, row


# --- loaders and serialisers ------------------------------------------------------------------


async def _records(session: AsyncSession, enrolment_id: uuid.UUID) -> list[Phase3Repository]:
    return list(
        (
            await session.execute(
                select(Phase3Repository)
                .where(Phase3Repository.enrolment_id == enrolment_id)
                .order_by(Phase3Repository.category, Phase3Repository.slot)
            )
        ).scalars()
    )


def _record_out(r: Phase3Repository) -> dict[str, Any]:
    return {
        "category": r.category.value,
        "slot": r.slot,
        "title": r.title,
        "url": r.url,
        "valid": is_canonical(r.url),
        "updated_at": r.updated_at,
    }


def _grouped(records: list[Phase3Repository]) -> dict[str, list[dict[str, Any] | None]]:
    out: dict[str, list[dict[str, Any] | None]] = {
        c.value: [None] * SLOTS_PER_CATEGORY for c in RepoCategory
    }
    for r in records:
        out[r.category.value][r.slot - 1] = _record_out(r)
    return out


def _problems(records: list[Phase3Repository]) -> list[dict[str, Any]]:
    """Every slot that keeps Phase 3 from completion: missing, invalid or duplicate."""
    by_slot = {(r.category, r.slot): r for r in records}
    seen: dict[str, tuple[RepoCategory, int]] = {}
    problems: list[dict[str, Any]] = []
    for category in RepoCategory:
        for slot in range(1, SLOTS_PER_CATEGORY + 1):
            label = f"{CATEGORY_LABEL[category]} project {slot}"
            r = by_slot.get((category, slot))
            if r is None:
                problems.append(
                    {"category": category.value, "slot": slot, "code": "missing",
                     "message": f"{label}: add a project title and GitHub repository link."}
                )  # fmt: skip
                continue
            if not is_canonical(r.url):
                problems.append(
                    {"category": category.value, "slot": slot, "code": "invalid_github_url",
                     "message": f"{label}: the saved link is no longer valid. Paste it again."}
                )  # fmt: skip
                continue
            key = parse_repository_url(r.url).key
            if key in seen:
                c, s = seen[key]
                problems.append(
                    {"category": category.value, "slot": slot, "code": "duplicate_repository",
                     "message": f"{label}: the same repository is used for "
                                f"{CATEGORY_LABEL[c]} project {s}."}
                )  # fmt: skip
                continue
            seen[key] = (category, slot)
    return problems


async def _overview(
    session: AsyncSession, enrolment: Enrolment, row: StudentPhaseProgress, settings: Settings
) -> dict[str, Any]:
    marked = {
        p.step_key: p.completed_at
        for p in (
            await session.execute(
                select(Phase3StepProgress).where(Phase3StepProgress.enrolment_id == enrolment.id)
            )
        ).scalars()
    }
    records = await _records(session, enrolment.id)
    problems = _problems(records)
    problem_slots = {(p["category"], p["slot"]) for p in problems}
    counts = {
        c.value: {
            "valid": sum(
                1 for s in range(1, SLOTS_PER_CATEGORY + 1) if (c.value, s) not in problem_slots
            ),
            "total": SLOTS_PER_CATEGORY,
        }
        for c in RepoCategory
    }
    all_valid = not problems
    completed = row.status is PhaseStatus.COMPLETED
    eligible = row.status in COMPLETABLE
    if completed:
        submission = {"state": "completed", "message": "Phase 3 is complete."}
    elif not all_valid:
        submission = {
            "state": "links_incomplete",
            "message": f"{30 - len(problems)} of 30 links are valid. Add the rest to submit.",
        }
    elif not eligible:
        # Reachable through the access policy, but not unlocked in the phase sequence.
        submission = {
            "state": "ready_not_eligible",
            "message": "All 30 links are validated. Phase 3 can be submitted once it is unlocked "
            "in the phase sequence (it is open for testing, not yet unlocked).",
        }
    else:
        submission = {"state": "ready", "message": "All 30 links are validated. Submit Phase 3."}
    steps = [
        {
            "number": s.number,
            "key": s.key,
            "title": s.title,
            "summary": s.summary,
            "instructions": list(s.instructions),
            "examples": list(s.examples),
            "templates": [{"title": t.title, "text": t.text} for t in s.templates],
            "completed": s.key in marked,
            "completed_at": marked.get(s.key),
        }
        for s in STEPS
    ]
    return {
        "access_policy": settings.phase_access_policy,
        "phase": {
            "status": row.status.value,
            "completed_at": row.completed_at,
            "completed_by_validation": row.completion_mode is not None
            and row.completion_mode.value == "automated_validation",
            "eligible_for_completion": eligible,
        },
        "editable": not completed,
        "steps": steps,
        "statuses": {
            "instruction_steps_completed": len(marked),
            "instruction_steps_total": len(STEPS),
            "links": counts,
            "links_valid": 30 - len(problems),
            "links_total": 30,
            "all_links_valid": all_valid,
            "phase_complete": completed,
        },
        "submission": submission,
        "problems": problems,
        "validation_note": "Links are checked for format and structure only. The platform does "
        "not visit GitHub, so it cannot confirm that a repository exists or is public.",
        "validator_version": VALIDATOR_VERSION,
    }


# --- routes: overview and steps -----------------------------------------------------------------


@student_router.get("")
async def overview(
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment, row = await _context(session, principal, settings)
    return await _overview(session, enrolment, row, settings)


def _step_key(step_key: str) -> str:
    if step_key not in STEP_KEYS:
        raise NotFoundError("Unknown step.")
    return step_key


@student_router.post("/steps/{step_key}")
async def mark_step(
    step_key: str,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    key = _step_key(step_key)
    enrolment, row = await _context(session, principal, settings, write=True)
    if await session.get(Phase3StepProgress, (enrolment.id, key)) is None:
        session.add(
            Phase3StepProgress(enrolment_id=enrolment.id, step_key=key, student_id=principal.id)
        )
        await session.commit()
    return await _overview(session, enrolment, row, settings)


@student_router.delete("/steps/{step_key}")
async def unmark_step(
    step_key: str,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    key = _step_key(step_key)
    enrolment, row = await _context(session, principal, settings, write=True)
    await session.execute(
        delete(Phase3StepProgress).where(
            Phase3StepProgress.enrolment_id == enrolment.id, Phase3StepProgress.step_key == key
        )
    )
    await session.commit()
    return await _overview(session, enrolment, row, settings)


# --- routes: repositories -------------------------------------------------------------------


class RepositoryIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(max_length=TITLE_MAX * 2)
    url: str = Field(max_length=RAW_URL_MAX)


def _slot(category: RepoCategory, slot: int) -> int:
    if not 1 <= slot <= SLOTS_PER_CATEGORY:
        raise NotFoundError(f"{CATEGORY_LABEL[category]} has slots 1 to {SLOTS_PER_CATEGORY}.")
    return slot


@student_router.get("/repositories")
async def list_repositories(
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment, _row = await _context(session, principal, settings)
    return {"categories": _grouped(await _records(session, enrolment.id))}


@student_router.put("/repositories/{category}/{slot}")
async def save_repository(
    category: RepoCategory,
    slot: int,
    body: RepositoryIn,
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    """Create or replace one slot. Validated on the server; GitHub is never contacted."""
    _slot(category, slot)
    enrolment, row = await _context(session, principal, settings, write=True)
    recent = await session.scalar(
        select(func.count())
        .select_from(AuditLog)
        .where(
            AuditLog.actor_id == principal.id,
            AuditLog.action == "phase3.repository_saved",
            AuditLog.occurred_at > datetime.now(UTC) - timedelta(hours=1),
        )
    )
    if (recent or 0) >= SAVES_PER_HOUR:
        raise AppError(
            "Too many link saves in the last hour. Try again later.",
            code="too_many_saves",
            status_code=429,
        )
    errors: list[dict[str, str]] = []
    title = repo = None
    try:
        title = clean_title(body.title)
    except LinkError as exc:
        errors.append({"field": "title", "code": exc.code, "message": exc.message})
    try:
        repo = parse_repository_url(body.url)
    except LinkError as exc:
        errors.append({"field": "url", "code": exc.code, "message": exc.message})
    if errors or title is None or repo is None:
        raise ValidationFailedError(errors[0]["message"], code=errors[0]["code"], errors=errors)

    records = await _records(session, enrolment.id)
    clash = next(
        (r for r in records if r.repo_key == repo.key and (r.category, r.slot) != (category, slot)),
        None,
    )
    if clash is not None:
        msg = (
            f"This repository is already used for {CATEGORY_LABEL[clash.category]} project "
            f"{clash.slot}. Each of your 30 links must be a different repository."
        )
        raise ValidationFailedError(
            msg,
            code="duplicate_repository",
            errors=[{"field": "url", "code": "duplicate_repository", "message": msg}],
        )
    existing = next((r for r in records if (r.category, r.slot) == (category, slot)), None)
    before = {"title": existing.title, "url": existing.url} if existing else None
    if existing is None:
        existing = Phase3Repository(
            enrolment_id=enrolment.id, student_id=principal.id, category=category, slot=slot,
            title=title, url=repo.url, repo_key=repo.key, validator_version=VALIDATOR_VERSION,
        )  # fmt: skip
        session.add(existing)
    else:
        existing.title, existing.url, existing.repo_key = title, repo.url, repo.key
        existing.validator_version = VALIDATOR_VERSION
    await audit.record(
        session,
        action="phase3.repository_saved",
        entity_type="phase3_repository",
        entity_id=enrolment.id,
        actor_id=principal.id,
        actor_role=UserRole.STUDENT,
        before=before,
        after={"category": category.value, "slot": slot, "url": repo.url},
        ip_address=client_ip(request),
    )
    try:
        await session.commit()
    except IntegrityError as exc:  # a concurrent save took the same repository or slot
        await session.rollback()
        raise ConflictError(
            "This repository or slot was just changed. Reload and try again.",
            code="duplicate_repository",
        ) from exc
    await _notify_link_milestones(session, enrolment.id, principal.id)
    view = await _overview(session, enrolment, row, settings)
    return {"record": _record_out(existing), "overview": view}


async def _notify_link_milestones(
    session: AsyncSession, enrolment_id: uuid.UUID, student_id: uuid.UUID
) -> None:
    """After a saved link: notify once when a category has all 10 valid links, and once when
    all 30 are valid. Computed from the saved records; repeated saves insert nothing."""
    problems = _problems(await _records(session, enrolment_id))
    link = "/student/phase-3/links"
    if not problems:
        await notifications.notify(
            session,
            student_id,
            notifications.Kind.LINKS_COMPLETE,
            "All 30 repository links validated",
            "Your SQL, Python and Power BI links are complete and valid. You can now submit "
            "Phase 3.",
            dedupe_key=f"links_complete:{enrolment_id}",
            link=link,
            phase=3,
        )
    else:
        blocked = {p["category"] for p in problems}
        for category in RepoCategory:
            if category.value in blocked:
                continue
            label = CATEGORY_LABEL[category]
            await notifications.notify(
                session,
                student_id,
                notifications.Kind.LINKS_CATEGORY_COMPLETE,
                f"{label} links complete",
                f"All {SLOTS_PER_CATEGORY} {label} repository links are saved and valid.",
                dedupe_key=f"links_category:{enrolment_id}:{category.value}",
                link=link,
                phase=3,
                data={"category": category.value},
            )
    await notifications.commit_after_event(session)


@student_router.delete("/repositories/{category}/{slot}")
async def clear_repository(
    category: RepoCategory,
    slot: int,
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    _slot(category, slot)
    enrolment, row = await _context(session, principal, settings, write=True)
    result = await session.execute(
        delete(Phase3Repository)
        .where(
            Phase3Repository.enrolment_id == enrolment.id,
            Phase3Repository.category == category,
            Phase3Repository.slot == slot,
        )
        .returning(Phase3Repository.url)
    )
    removed = result.scalar_one_or_none()
    if removed is not None:
        await audit.record(
            session,
            action="phase3.repository_cleared",
            entity_type="phase3_repository",
            entity_id=enrolment.id,
            actor_id=principal.id,
            actor_role=UserRole.STUDENT,
            before={"category": category.value, "slot": slot, "url": removed},
            ip_address=client_ip(request),
        )
    await session.commit()
    return {"overview": await _overview(session, enrolment, row, settings)}


# --- route: submit ------------------------------------------------------------------------------


@student_router.post("/submit")
async def submit(
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    """Re-validate all 30 links and complete Phase 3 through the phase engine, but only when the
    phase is eligible (unlocked in the sequence). Never forces a status."""
    enrolment, row = await _context(session, principal, settings, write=True, lock=True)
    problems = _problems(await _records(session, enrolment.id))
    if problems:
        raise ConflictError(
            f"{len(problems)} of your 30 links still need attention.",
            code="requirements_not_met",
            errors=[
                {"field": f"{p['category']}.{p['slot']}", "message": p["message"]} for p in problems
            ],
        )
    if row.status not in COMPLETABLE:
        raise ConflictError(
            "All 30 links are validated, but Phase 3 is not unlocked in the phase sequence yet, so "
            "it cannot be completed. It is open for testing only.",
            code="phase_not_unlocked",
        )
    try:
        await phases.complete_by_validation(session, principal.id, 3, evidence_id=enrolment.id)
    except (phases.RequirementsNotMetError, phases.PhaseStateError) as exc:
        await session.rollback()
        raise ConflictError(exc.detail, code="requirements_not_met") from exc
    await audit.record(
        session,
        action="phase3.submitted",
        entity_type="enrolment",
        entity_id=enrolment.id,
        actor_id=principal.id,
        actor_role=UserRole.STUDENT,
        after={"links": 30, "validator_version": VALIDATOR_VERSION},
        ip_address=client_ip(request),
    )
    await session.commit()
    session.expire_all()
    enrolment, row_ = await _enrolment_and_row(session, principal.id)
    if row_ is None:  # pragma: no cover - the row was just completed
        raise NotFoundError("Phase 3 not found.")
    return await _overview(session, enrolment, row_, settings)


# --- staff (read-only API) ------------------------------------------------------------------


@staff_router.get("/{student_id}/phase-3")
async def staff_overview(
    student_id: uuid.UUID,
    principal: Principal = Depends(staff),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    await ensure_student_in_scope(session, principal, student_id)
    enrolment, row = await _enrolment_and_row(session, student_id)
    if row is None:
        raise NotFoundError("Phase 3 not found.")
    view = await _overview(session, enrolment, row, settings)
    view["repositories"] = _grouped(await _records(session, enrolment.id))
    return view
