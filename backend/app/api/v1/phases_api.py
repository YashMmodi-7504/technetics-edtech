"""Phase progress endpoints (all four phases). Status changes go only through PhaseService."""

import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, Path
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Principal, get_session, get_settings_dep, require_csrf, require_roles
from app.api.v1.mentor_staff import assigned_student_ids, ensure_student_in_scope
from app.core.config import Settings
from app.models import PhaseReview, StudentPhaseProgress, User
from app.models.enums import PhaseStatus, UserRole
from app.services import phase_access, phases
from app.services.phase_view import all_mandatory_met, evaluate, phase_view, phase_views

student_only = require_roles(UserRole.STUDENT)
mentor_only = require_roles(UserRole.MENTOR)
staff = require_roles(UserRole.MENTOR, UserRole.ADMIN, UserRole.SUPER_ADMIN)
student_router = APIRouter(
    prefix="/student", tags=["phases"], dependencies=[Depends(student_only), Depends(require_csrf)]
)
mentor_router = APIRouter(
    prefix="/mentor", tags=["phases"], dependencies=[Depends(mentor_only), Depends(require_csrf)]
)
staff_router = APIRouter(
    prefix="/staff", tags=["phases"], dependencies=[Depends(staff), Depends(require_csrf)]
)
PhaseNumber = Path(ge=1, le=4)


async def _history(
    session: AsyncSession, student_id: uuid.UUID, phase_number: int
) -> list[dict[str, Any]]:
    rows = (
        await session.execute(
            select(PhaseReview, User)
            .join(StudentPhaseProgress, StudentPhaseProgress.id == PhaseReview.progress_id)
            .outerjoin(User, User.id == PhaseReview.actor_id)
            .where(
                StudentPhaseProgress.student_id == student_id,
                StudentPhaseProgress.phase_number == phase_number,
            )
            .order_by(PhaseReview.created_at)
        )
    ).all()
    return [
        {
            "action": r.action.value,
            "from_status": r.from_status.value if r.from_status else None,
            "to_status": r.to_status.value,
            "actor": {"id": u.id, "full_name": u.full_name, "role": u.role.value} if u else None,
            "comment": r.comment,
            "created_at": r.created_at,
        }
        for r, u in rows
    ]


@student_router.get("/phases")
async def my_phases(
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> list[dict[str, Any]]:
    rows = await phases.progress_rows(session, principal.id)
    views = await phase_views(session, principal.id, rows)
    policy = settings.phase_access_policy
    # Access is decided here, server-side; the frontend never derives locks from status.
    for view, row in zip(views, rows, strict=True):
        view["accessible"] = phase_access.can_access(policy, row)
        view["access_policy"] = policy
    return views


@student_router.get("/phases/{phase_number}/history")
async def my_phase_history(
    phase_number: int = PhaseNumber,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
) -> list[dict[str, Any]]:
    return await _history(session, principal.id, phase_number)


class SubmitIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    note: str | None = Field(default=None, max_length=1000)


@student_router.post("/phases/{phase_number}/submit")
async def submit_phase(
    body: SubmitIn,
    phase_number: int = PhaseNumber,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    row = await phases.submit(session, principal.id, phase_number, body.note)
    await session.commit()
    return await phase_view(session, row)


@mentor_router.get("/phase-reviews")
async def pending_phase_reviews(
    principal: Principal = Depends(mentor_only), session: AsyncSession = Depends(get_session)
) -> dict[str, Any]:
    ids = await assigned_student_ids(session, principal.id)
    if not ids:
        return {"items": []}
    rows = (
        await session.execute(
            select(StudentPhaseProgress, User)
            .join(User, User.id == StudentPhaseProgress.student_id)
            .where(
                StudentPhaseProgress.student_id.in_(ids),
                StudentPhaseProgress.status == PhaseStatus.PENDING_REVIEW,
            )
            .order_by(StudentPhaseProgress.submitted_at)
        )
    ).all()
    items = []
    for row, user in rows:
        reqs = await evaluate(session, row)
        items.append(
            {
                "student": {"id": user.id, "full_name": user.full_name, "role": "student"},
                "phase_number": row.phase_number,
                "submitted_at": row.submitted_at,
                "requirements_met": all_mandatory_met(reqs),
                "requirements": reqs,
            }
        )
    return {"items": items}


class ReviewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    decision: Literal["approved", "changes_requested"]
    comment: str | None = Field(default=None, max_length=2000)


@mentor_router.post("/students/{student_id}/phases/{phase_number}/review")
async def review_phase(
    student_id: uuid.UUID,
    body: ReviewIn,
    phase_number: int = PhaseNumber,
    principal: Principal = Depends(mentor_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    # Decision 2: phase approval is by the student's assigned mentor.
    await ensure_student_in_scope(session, principal, student_id)
    row = await phases.review(
        session,
        student_id=student_id,
        phase_number=phase_number,
        decision=body.decision,
        comment=body.comment,
        actor_id=principal.id,
        actor_role=principal.role,
    )
    await session.commit()
    return await phase_view(session, row)


@staff_router.get("/students/{student_id}/phases/{phase_number}/history")
async def staff_phase_history(
    student_id: uuid.UUID,
    phase_number: int = PhaseNumber,
    principal: Principal = Depends(staff),
    session: AsyncSession = Depends(get_session),
) -> list[dict[str, Any]]:
    await ensure_student_in_scope(session, principal, student_id)
    return await _history(session, student_id, phase_number)
