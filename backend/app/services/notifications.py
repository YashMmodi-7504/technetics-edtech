"""In-app notifications for real business events.

Rules:
- `notify` is called inside the transaction of the event it describes, so a notification is
  stored only if that event commits (a rolled-back event leaves no notification).
- Every call carries a `dedupe_key` unique per user: a retried or repeated request inserts
  nothing (`ON CONFLICT DO NOTHING` on `uq_notifications_user_dedupe`).
- The insert runs in a SAVEPOINT; if it fails for any reason the business operation still
  completes and the failure is logged. Notifications never block the student's work.
- Messages contain no passwords, tokens, email addresses or other personal data, and links are
  always app-relative paths.
- No background worker is involved: notifications appear as soon as the event commits.
"""

import uuid
from enum import StrEnum
from typing import Any

import structlog
from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Notification

log = structlog.get_logger(__name__)

PHASE_NAMES = {
    1: "Core Skills",
    2: "Process Management",
    3: "Digital Footprint",
    4: "Communication",
}
PHASE_LINKS = {
    1: "/student/phase-1",
    2: "/student/phase-2",
    3: "/student/phase-3",
    4: "/student/phase-4",
}


class Kind(StrEnum):
    ACCOUNT_REGISTERED = "account_registered"
    APPLICATION_RECEIVED = "application_received"
    ADMITTED = "admitted"
    ADMISSION_UPDATE = "admission_update"
    PDF_APPROVED = "pdf_approved"
    PDF_REJECTED = "pdf_rejected"
    PROJECT_CREATED = "project_created"
    EVIDENCE_UPLOADED = "evidence_uploaded"
    LINKS_CATEGORY_COMPLETE = "links_category_complete"
    LINKS_COMPLETE = "links_complete"
    MODULE_COMPLETE = "module_complete"
    PHASE_COMPLETED = "phase_completed"
    PHASE_UNLOCKED = "phase_unlocked"
    CHANGES_REQUESTED = "changes_requested"
    JOB_READY = "job_ready"


def _safe_link(link: str | None) -> str | None:
    if link is None:
        return None
    if not link.startswith("/") or link.startswith("//") or len(link) > 300:
        raise ValueError("notification links must be app-relative paths")
    return link


async def notify(
    session: AsyncSession,
    user_id: uuid.UUID,
    kind: Kind,
    title: str,
    body: str | None = None,
    *,
    dedupe_key: str,
    link: str | None = None,
    phase: int | None = None,
    data: dict[str, Any] | None = None,
) -> None:
    """Record one notification in the current transaction (idempotent per `dedupe_key`)."""
    payload: dict[str, Any] = dict(data or {})
    if phase is not None:
        payload["phase"] = phase
    stmt = (
        insert(Notification)
        .values(
            id=uuid.uuid4(),
            user_id=user_id,
            type=kind.value,
            title=title[:200],
            body=body[:1000] if body else None,
            link_path=_safe_link(link),
            data=payload,
            dedupe_key=dedupe_key[:160],
        )
        .on_conflict_do_nothing(
            index_elements=["user_id", "dedupe_key"],
            index_where=text("dedupe_key IS NOT NULL"),
        )
    )
    # Flush the caller's pending changes first, outside the guarded block, so an error in the
    # business operation itself is never swallowed here.
    await session.flush()
    try:
        async with session.begin_nested():
            await session.execute(stmt)
    except Exception:  # a notification must never break the event it reports
        log.warning("notification_failed", kind=kind.value, exc_info=True)


async def commit_after_event(session: AsyncSession) -> None:
    """Commit notifications written after their event has already been committed (used where
    the milestone can only be computed from the saved state). A failure is logged, not raised:
    the student's change is already saved, and the same milestone is re-detected next time."""
    try:
        await session.commit()
    except Exception:  # the change itself is already committed
        await session.rollback()
        log.warning("notification_commit_failed", exc_info=True)


# --- phase engine events -------------------------------------------------------------------


async def phase_completed(
    session: AsyncSession, student_id: uuid.UUID, phase: int, progress_id: uuid.UUID
) -> None:
    name = PHASE_NAMES[phase]
    await notify(
        session,
        student_id,
        Kind.PHASE_COMPLETED,
        f"Phase {phase} · {name} complete",
        f"Well done. Phase {phase} is complete and stays available to read.",
        dedupe_key=f"phase_completed:{progress_id}",
        link=PHASE_LINKS[phase],
        phase=phase,
    )


async def phase_unlocked(
    session: AsyncSession, student_id: uuid.UUID, phase: int, progress_id: uuid.UUID
) -> None:
    name = PHASE_NAMES[phase]
    await notify(
        session,
        student_id,
        Kind.PHASE_UNLOCKED,
        f"Phase {phase} · {name} is now open",
        f"You can start Phase {phase}. Open it to see what to do first.",
        dedupe_key=f"phase_unlocked:{progress_id}",
        link=PHASE_LINKS[phase],
        phase=phase,
    )


async def job_ready(session: AsyncSession, student_id: uuid.UUID, enrolment_id: uuid.UUID) -> None:
    await notify(
        session,
        student_id,
        Kind.JOB_READY,
        "You are Job Ready",
        "All four phases are complete. Job Ready recognises your preparation; it is not a "
        "guarantee of employment.",
        dedupe_key=f"job_ready:{enrolment_id}",
        link="/student/dashboard",
    )
