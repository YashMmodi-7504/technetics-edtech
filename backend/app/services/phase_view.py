"""Phase progress view + requirement evaluation (doc 05 §1).

Requirements come from the `phase_requirements` table (configurable, bounded); each row names
an evaluator registered here in code. Evaluation always happens server-side at read time and
again at submit/approve time — the client never supplies requirement state.
"""

import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

import structlog
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import PhaseRequirement, PhaseReview, StudentPhaseProgress
from app.models.enums import PhaseStatus
from app.services.phases import PHASE_NAMES

log = structlog.get_logger(__name__)


@dataclass(frozen=True, slots=True)
class EvalContext:
    student_id: uuid.UUID
    enrolment_id: uuid.UUID
    phase_number: int


@dataclass(frozen=True, slots=True)
class EvalResult:
    met: bool
    current: int | None = None
    target: int | None = None


# Display titles set in code for requirements whose rule changed without a data migration. The
# database row keeps its original title until an approved migration updates it.
TITLE_OVERRIDES: dict[str, str] = {
    "p4_interview_answers": "Job details saved for interview preparation",
}

Evaluator = Callable[[AsyncSession, EvalContext, dict[str, Any]], Awaitable[EvalResult]]
EVALUATORS: dict[str, Evaluator] = {}


def evaluator(key: str) -> Callable[[Evaluator], Evaluator]:
    def register(fn: Evaluator) -> Evaluator:
        EVALUATORS[key] = fn
        return fn

    return register


async def evaluate(session: AsyncSession, row: StudentPhaseProgress) -> list[dict[str, Any]]:
    reqs = (
        await session.execute(
            select(PhaseRequirement)
            .where(
                PhaseRequirement.phase_number == row.phase_number,
                PhaseRequirement.is_active.is_(True),
            )
            .order_by(PhaseRequirement.sort_order)
        )
    ).scalars()
    ctx = EvalContext(row.student_id, row.enrolment_id, row.phase_number)
    results: list[dict[str, Any]] = []
    for req in reqs:
        fn = EVALUATORS.get(req.evaluator)
        res = await fn(session, ctx, req.params or {}) if fn else EvalResult(met=False)
        results.append(
            {
                "code": req.code,
                "title": TITLE_OVERRIDES.get(req.code, req.title),
                "is_mandatory": req.is_mandatory,
                "met": res.met,
                "current": res.current,
                "target": res.target,
                "weight": float(req.weight),
            }
        )
    return results


def _snapshot_entry(raw: dict[str, Any]) -> dict[str, Any]:
    """One saved requirement in the same shape `evaluate` returns (tolerates missing keys)."""
    weight = raw.get("weight")
    return {
        "code": str(raw.get("code", "")),
        "title": str(raw.get("title", "")),
        "is_mandatory": bool(raw.get("is_mandatory", True)),
        "met": bool(raw.get("met", False)),
        "current": raw.get("current"),
        "target": raw.get("target"),
        "weight": float(weight) if isinstance(weight, int | float) else 1.0,
    }


async def completion_snapshot(
    session: AsyncSession, row: StudentPhaseProgress
) -> list[dict[str, Any]] | None:
    """The requirements saved when this phase was completed (M1), or None.

    Read-only. Uses the most recent review that moved the row to COMPLETED and carries a
    non-empty requirement list; the stored record is never modified.
    """
    if row.status is not PhaseStatus.COMPLETED:
        return None
    snapshots = (
        await session.execute(
            select(PhaseReview.requirement_snapshot)
            .where(
                PhaseReview.progress_id == row.id,
                PhaseReview.to_status == PhaseStatus.COMPLETED,
            )
            .order_by(PhaseReview.created_at.desc(), PhaseReview.id.desc())
        )
    ).scalars()
    for snapshot in snapshots:
        reqs = snapshot.get("requirements") if isinstance(snapshot, dict) else None
        if isinstance(reqs, list) and reqs:
            return [_snapshot_entry(r) for r in reqs if isinstance(r, dict)]
    return None


async def requirements_for_display(
    session: AsyncSession, row: StudentPhaseProgress
) -> list[dict[str, Any]]:
    """Requirements to *show* for a phase row.

    A completed phase shows what was checked when it was completed, so later changes to the
    configured requirements never rewrite a student's history. Every other row is evaluated
    live, exactly as `evaluate` does. Decisions (submit, approve, complete) must keep calling
    `evaluate` directly.
    """
    saved = await completion_snapshot(session, row)
    if saved is not None:
        return saved
    if row.status is PhaseStatus.COMPLETED:
        log.warning(
            "phase_view.completion_snapshot_missing",
            progress_id=str(row.id),
            phase_number=row.phase_number,
        )
    return await evaluate(session, row)


def progress_pct(requirements: list[dict[str, Any]]) -> float:
    total = float(sum(r["weight"] for r in requirements))
    if not total:
        return 0.0
    met = float(sum(r["weight"] for r in requirements if r["met"]))
    return round(100 * met / total, 1)


def all_mandatory_met(requirements: list[dict[str, Any]]) -> bool:
    mandatory = [r for r in requirements if r["is_mandatory"]]
    return bool(mandatory) and all(r["met"] for r in mandatory)


async def phase_view(session: AsyncSession, row: StudentPhaseProgress) -> dict[str, Any]:
    reqs = (
        await requirements_for_display(session, row) if row.status is not PhaseStatus.LOCKED else []
    )
    from app.services.phases import SELF_COMPLETING_PHASES

    can_submit = (
        row.status in (PhaseStatus.IN_PROGRESS, PhaseStatus.CHANGES_REQUESTED)
        and row.phase_number not in SELF_COMPLETING_PHASES
        and all_mandatory_met(reqs)
    )
    return {
        "phase_number": row.phase_number,
        "name": PHASE_NAMES[row.phase_number],
        "status": row.status.value,
        "progress_pct": 100.0 if row.status is PhaseStatus.COMPLETED else progress_pct(reqs),
        "unlocked_at": row.unlocked_at,
        "due_at": row.due_at,
        "submitted_at": row.submitted_at,
        "completed_at": row.completed_at,
        "requirements": [{k: v for k, v in r.items() if k != "weight"} for r in reqs],
        "allowed_actions": ["submit"] if can_submit else [],
    }


async def phase_views(
    session: AsyncSession, student_id: uuid.UUID, rows: list[StudentPhaseProgress]
) -> list[dict[str, Any]]:
    return [await phase_view(session, r) for r in rows]


SelectedRoleLoader = Callable[[AsyncSession, uuid.UUID], Awaitable[dict[str, Any] | None]]
_selected_role_loader: list[SelectedRoleLoader] = []


def register_selected_role_loader(fn: SelectedRoleLoader) -> None:
    _selected_role_loader[:] = [fn]


async def selected_role(session: AsyncSession, student_id: uuid.UUID) -> dict[str, Any] | None:
    return await _selected_role_loader[0](session, student_id) if _selected_role_loader else None
