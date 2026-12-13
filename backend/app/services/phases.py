"""PhaseService: the only code allowed to create phase rows or change their status.

Every transition: row lock → validate → set the transaction-scoped engine flag → write
status + phase_reviews (+ audit_logs) in the same transaction. The DB trigger rejects any
status change made without the flag.
"""

import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.db.session import enable_phase_engine
from app.models import Enrolment, PhaseReview, PhaseSetting, StudentPhaseProgress
from app.models.enums import (
    CompletionMode,
    EnrolmentStatus,
    PhaseReviewAction,
    PhaseStatus,
    UserRole,
)
from app.services import audit, notifications

# The four aspects defined by Technetics (2026-11-21). Phases 2-4 workflows are not yet specified.
PHASE_NAMES = {
    1: "Core Skills",
    2: "Process Management",
    3: "Digital Footprint",
    4: "Communication",
}


class PhaseStateError(AppError):
    status_code, code, title = 409, "invalid_state_transition", "Invalid phase transition"


async def _settings_snapshot(session: AsyncSession, phase_number: int) -> dict[str, Any]:
    row = (
        await session.execute(
            select(PhaseSetting).where(
                PhaseSetting.phase_number == phase_number, PhaseSetting.career_role_id.is_(None)
            )
        )
    ).scalar_one()
    return {
        "duration_days": row.duration_days,
        "deadline_policy": row.deadline_policy.value,
        "grace_days": row.grace_days,
        "allow_early_completion": row.allow_early_completion,
        "max_extension_days": row.max_extension_days,
    }


def _due_at(snapshot: dict[str, Any], start: datetime) -> datetime | None:
    days = snapshot.get("duration_days")
    return start + timedelta(days=days) if days else None


async def initialize_for_enrolment(
    session: AsyncSession,
    enrolment: Enrolment,
    *,
    actor_id: uuid.UUID,
    actor_role: UserRole,
) -> list[StudentPhaseProgress]:
    """Create the four phase rows at admission: Phase 1 in progress, Phases 2-4 locked."""
    existing = (
        await session.execute(
            select(StudentPhaseProgress.id).where(StudentPhaseProgress.enrolment_id == enrolment.id)
        )
    ).first()
    if existing is not None:
        raise PhaseStateError("Phases already initialised for this enrolment.")

    await enable_phase_engine(session)
    now = datetime.now(UTC)
    rows: list[StudentPhaseProgress] = []
    for number in (1, 2, 3, 4):
        first = number == 1
        snapshot = await _settings_snapshot(session, number) if first else None
        row = StudentPhaseProgress(
            id=uuid.uuid4(),
            enrolment_id=enrolment.id,
            student_id=enrolment.student_id,
            phase_number=number,
            status=PhaseStatus.IN_PROGRESS if first else PhaseStatus.LOCKED,
            unlocked_at=now if first else None,
            due_at=_due_at(snapshot, now) if snapshot else None,
            settings_snapshot=snapshot,
        )
        session.add(row)
        rows.append(row)
    await session.flush()
    for row in rows:
        session.add(
            PhaseReview(
                progress_id=row.id,
                action=PhaseReviewAction.UNLOCKED
                if row.phase_number == 1
                else PhaseReviewAction.INITIALIZED,
                from_status=None,
                to_status=row.status,
                actor_id=actor_id,
                actor_role=actor_role,
                requirement_snapshot={},
            )
        )
    await audit.record(
        session,
        action="phase.initialized",
        entity_type="enrolment",
        entity_id=enrolment.id,
        actor_id=actor_id,
        actor_role=actor_role,
        after={"phase_1": "in_progress", "phases_2_4": "locked"},
    )
    await notifications.notify(
        session,
        enrolment.student_id,
        notifications.Kind.ADMITTED,
        "Phase 1 is now available",
        "Welcome to the programme. Start Phase 1 · Core Skills to build your core skills and "
        "research your target roles.",
        dedupe_key=f"admitted:{enrolment.id}",
        link=notifications.PHASE_LINKS[1],
        phase=1,
    )
    return rows


# Enrolments whose phase progress may be *read*: admitted, and completed (Job Ready, set by
# `_advance` after Phase 4). Transitions (`_locked_row`) stay restricted to admitted enrolments.
READABLE_ENROLMENT_STATUSES = (EnrolmentStatus.ADMITTED, EnrolmentStatus.COMPLETED)


async def progress_rows(session: AsyncSession, student_id: uuid.UUID) -> list[StudentPhaseProgress]:
    """Read-only: the student's phase rows (admitted or completed enrolment)."""
    enrolment_id = (
        await session.execute(
            select(Enrolment.id)
            .where(
                Enrolment.student_id == student_id,
                Enrolment.status.in_(READABLE_ENROLMENT_STATUSES),
            )
            .order_by(Enrolment.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if enrolment_id is None:
        return []
    return list(
        (
            await session.execute(
                select(StudentPhaseProgress)
                .where(StudentPhaseProgress.enrolment_id == enrolment_id)
                .order_by(StudentPhaseProgress.phase_number)
            )
        ).scalars()
    )


def current_phase(rows: list[StudentPhaseProgress]) -> int | None:
    active = [
        r.phase_number
        for r in rows
        if r.status is not PhaseStatus.LOCKED and r.status is not PhaseStatus.COMPLETED
    ]
    if active:
        return min(active)
    if rows and all(r.status is PhaseStatus.COMPLETED for r in rows):
        return 4
    return None


# --- transitions (submit / review) ----------------------------------------------------------


# Phases completed only through their own submit endpoint (`complete_by_validation`), never by
# the generic submit-for-review path (which would leave them in `pending_review`, with no
# approval step). Phase 2: migration 0014; Phase 3: `POST /student/phase-3/submit`;
# Phase 4: `POST /student/phase-4/submit`. Phase 1 completes automatically (phase1_core).
SELF_COMPLETING_PHASES = frozenset({2, 3, 4})


class RequirementsNotMetError(AppError):
    status_code, code, title = 409, "requirements_not_met", "Requirements not met"


async def _locked_row(
    session: AsyncSession, student_id: uuid.UUID, phase_number: int
) -> StudentPhaseProgress:
    row = (
        await session.execute(
            select(StudentPhaseProgress)
            .join(Enrolment, Enrolment.id == StudentPhaseProgress.enrolment_id)
            .where(
                StudentPhaseProgress.student_id == student_id,
                StudentPhaseProgress.phase_number == phase_number,
                Enrolment.status == EnrolmentStatus.ADMITTED,
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    if row is None:
        raise PhaseStateError("Phase not available.")
    return row


def _review(
    row: StudentPhaseProgress,
    action: PhaseReviewAction,
    before: PhaseStatus,
    actor_id: uuid.UUID | None,
    actor_role: UserRole | None,
    comment: str | None,
    snapshot: list[dict[str, Any]],
) -> PhaseReview:
    return PhaseReview(
        progress_id=row.id,
        action=action,
        from_status=before,
        to_status=row.status,
        actor_id=actor_id,
        actor_role=actor_role,
        comment=comment,
        requirement_snapshot={"requirements": snapshot},
    )


async def _advance(
    session: AsyncSession,
    row: StudentPhaseProgress,
    now: datetime,
    actor_id: uuid.UUID | None,
    actor_role: UserRole | None,
) -> None:
    """After a phase completes: unlock the next phase, or finish the enrolment after Phase 4.
    The student's notifications are written in the same transaction."""
    await notifications.phase_completed(session, row.student_id, row.phase_number, row.id)
    if row.phase_number < 4:
        nxt = await _locked_row(session, row.student_id, row.phase_number + 1)
        snapshot = await _settings_snapshot(session, row.phase_number + 1)
        nxt_before = nxt.status
        nxt.status = PhaseStatus.IN_PROGRESS
        nxt.unlocked_at = now
        nxt.settings_snapshot = snapshot
        nxt.due_at = _due_at(snapshot, now)
        session.add(
            _review(nxt, PhaseReviewAction.UNLOCKED, nxt_before, actor_id, actor_role, None, [])
        )
        await notifications.phase_unlocked(session, nxt.student_id, nxt.phase_number, nxt.id)
    else:
        enrolment = await session.get(Enrolment, row.enrolment_id, with_for_update=True)
        if enrolment is not None:
            enrolment.status = EnrolmentStatus.COMPLETED  # Job Ready
            enrolment.completed_at = now
            await notifications.job_ready(session, row.student_id, enrolment.id)


async def complete_by_validation(
    session: AsyncSession, student_id: uuid.UUID, phase_number: int, *, evidence_id: uuid.UUID
) -> StudentPhaseProgress:
    """Complete a phase because server-side automated validation approved the student's work.

    No person approves it: completed_by is NULL and completion_mode is 'automated_validation'
    (allowed only for that mode by ck_student_phase_progress_completion_recorded). All mandatory
    requirements are re-evaluated from the database first.
    """
    from app.services.phase_view import all_mandatory_met, evaluate

    row = await _locked_row(session, student_id, phase_number)
    if row.status not in (PhaseStatus.IN_PROGRESS, PhaseStatus.CHANGES_REQUESTED):
        raise PhaseStateError(
            f"Phase {phase_number} cannot be completed from status '{row.status.value}'."
        )
    reqs = await evaluate(session, row)
    if not all_mandatory_met(reqs):
        unmet = [r["title"] for r in reqs if r["is_mandatory"] and not r["met"]]
        raise RequirementsNotMetError("Requirements not met: " + "; ".join(unmet))
    await enable_phase_engine(session)
    before = row.status
    now = datetime.now(UTC)
    row.status = PhaseStatus.COMPLETED
    row.completion_mode = CompletionMode.AUTOMATED_VALIDATION
    row.completed_at = now
    row.completed_by = None
    row.progress_pct = Decimal(100)
    row.row_version += 1
    session.add(
        _review(
            row,
            PhaseReviewAction.AUTO_APPROVED,
            before,
            None,
            None,
            f"Approved by automated validation (submission {evidence_id}).",
            reqs,
        )
    )
    await _advance(session, row, now, None, None)
    await audit.record(
        session,
        action="phase.auto_completed",
        entity_type="student_phase_progress",
        entity_id=row.id,
        after={
            "phase": phase_number,
            "status": row.status.value,
            "completion_mode": "automated_validation",
            "evidence_id": str(evidence_id),
        },
    )
    return row


async def submit(
    session: AsyncSession, student_id: uuid.UUID, phase_number: int, note: str | None
) -> StudentPhaseProgress:
    from app.services.phase_view import all_mandatory_met, evaluate

    row = await _locked_row(session, student_id, phase_number)
    if row.status not in (PhaseStatus.IN_PROGRESS, PhaseStatus.CHANGES_REQUESTED):
        raise PhaseStateError(
            f"Phase {phase_number} cannot be submitted from status '{row.status.value}'."
        )
    if phase_number in SELF_COMPLETING_PHASES:
        raise PhaseStateError(
            f"Phase {phase_number} is completed by automated validation, not review: submit it "
            f"from its own Progress page."
        )
    reqs = await evaluate(session, row)  # always re-evaluated server-side
    if not all_mandatory_met(reqs):
        unmet = [r["title"] for r in reqs if r["is_mandatory"] and not r["met"]]
        raise RequirementsNotMetError("Complete all requirements first: " + "; ".join(unmet))
    await enable_phase_engine(session)
    before = row.status
    row.status = PhaseStatus.PENDING_REVIEW
    row.submitted_at = datetime.now(UTC)
    row.row_version += 1
    session.add(
        _review(row, PhaseReviewAction.SUBMITTED, before, student_id, UserRole.STUDENT, note, reqs)
    )
    await audit.record(
        session,
        action="phase.submitted",
        entity_type="student_phase_progress",
        entity_id=row.id,
        actor_id=student_id,
        actor_role=UserRole.STUDENT,
        after={"phase": phase_number},
    )
    return row


async def review(
    session: AsyncSession,
    *,
    student_id: uuid.UUID,
    phase_number: int,
    decision: str,
    comment: str | None,
    actor_id: uuid.UUID,
    actor_role: UserRole,
) -> StudentPhaseProgress:
    from app.services.phase_view import all_mandatory_met, evaluate

    row = await _locked_row(session, student_id, phase_number)
    if row.status is not PhaseStatus.PENDING_REVIEW:
        raise PhaseStateError("Only phases awaiting review can be approved or returned.")
    reqs = await evaluate(session, row)
    await enable_phase_engine(session)
    before = row.status
    now = datetime.now(UTC)
    if decision == "approved":
        if not all_mandatory_met(reqs):
            raise RequirementsNotMetError(
                "Requirements are no longer met; ask the student to update their work."
            )
        row.status = PhaseStatus.COMPLETED
        row.completion_mode = CompletionMode.APPROVED
        row.completed_at = now
        row.completed_by = actor_id
        row.progress_pct = Decimal(100)
        session.add(
            _review(row, PhaseReviewAction.APPROVED, before, actor_id, actor_role, comment, reqs)
        )
        await _advance(session, row, now, actor_id, actor_role)
    else:
        if not comment or len(comment.strip()) < 20:
            raise PhaseStateError("Explain what needs to change (at least 20 characters).")
        row.status = PhaseStatus.CHANGES_REQUESTED
        session.add(
            _review(
                row,
                PhaseReviewAction.CHANGES_REQUESTED,
                before,
                actor_id,
                actor_role,
                comment,
                reqs,
            )
        )
    row.row_version += 1
    await audit.record(
        session,
        action=f"phase.{decision}",
        entity_type="student_phase_progress",
        entity_id=row.id,
        actor_id=actor_id,
        actor_role=actor_role,
        after={"phase": phase_number, "status": row.status.value},
        reason=comment,
    )
    if row.status is PhaseStatus.CHANGES_REQUESTED:
        # The reviewer's comment is shown on the Progress page, not copied into the notification.
        await notifications.notify(
            session,
            student_id,
            notifications.Kind.CHANGES_REQUESTED,
            f"Changes requested on Phase {phase_number}",
            "Your reviewer asked for changes. Open Progress to read the comment and update "
            "your work.",
            dedupe_key=f"changes_requested:{row.id}:{row.row_version}",
            link="/student/progress",
            phase=phase_number,
        )
    return row
