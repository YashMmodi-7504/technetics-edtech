"""Mentor dashboard/students and the shared staff student overview (contract doc 16 §4).

Scope: a mentor sees only students with an ACTIVE assignment to them; admins see all.
Out-of-scope students return 404 (existence is not revealed)."""

import uuid
from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Principal, get_session, require_csrf, require_roles
from app.core.errors import NotFoundError
from app.models import Enrolment, MentorAssignment, StudentPhaseProgress, StudentProfile, User
from app.models.enums import PhaseStatus, UserRole
from app.services import phases
from app.services.consent import is_minor, latest_guardian_consent
from app.services.phase_view import phase_views, selected_role

mentor_only = require_roles(UserRole.MENTOR)
staff = require_roles(UserRole.MENTOR, UserRole.ADMIN, UserRole.SUPER_ADMIN)
mentor_router = APIRouter(
    prefix="/mentor", tags=["mentor"], dependencies=[Depends(mentor_only), Depends(require_csrf)]
)
staff_router = APIRouter(
    prefix="/staff", tags=["staff"], dependencies=[Depends(staff), Depends(require_csrf)]
)


async def assigned_student_ids(session: AsyncSession, mentor_id: uuid.UUID) -> list[uuid.UUID]:
    return list(
        (
            await session.execute(
                select(MentorAssignment.student_id).where(
                    MentorAssignment.mentor_id == mentor_id, MentorAssignment.ended_at.is_(None)
                )
            )
        ).scalars()
    )


async def ensure_student_in_scope(
    session: AsyncSession, principal: Principal, student_id: uuid.UUID
) -> User:
    """Policy: admins → any student; mentors → actively assigned students only."""
    student = await session.get(User, student_id)
    if student is None or student.role is not UserRole.STUDENT or student.deleted_at is not None:
        raise NotFoundError("Student not found.")
    if principal.role is UserRole.MENTOR and student_id not in await assigned_student_ids(
        session, principal.id
    ):
        raise NotFoundError("Student not found.")
    return student


@mentor_router.get("/dashboard")
async def mentor_dashboard(
    principal: Principal = Depends(mentor_only), session: AsyncSession = Depends(get_session)
) -> dict[str, int]:
    ids = await assigned_student_ids(session, principal.id)
    pending_phase = (
        await session.scalar(
            select(func.count())
            .select_from(StudentPhaseProgress)
            .where(
                StudentPhaseProgress.student_id.in_(ids),
                StudentPhaseProgress.status == PhaseStatus.PENDING_REVIEW,
            )
        )
        if ids
        else 0
    )
    from app.services.review_queue import pending_review_count

    return {
        "students": len(ids),
        "pending_reviews": await pending_review_count(session, ids),
        "pending_phase_reviews": int(pending_phase or 0),
    }


@mentor_router.get("/students")
async def mentor_students(
    principal: Principal = Depends(mentor_only), session: AsyncSession = Depends(get_session)
) -> dict[str, Any]:
    items = []
    for sid in await assigned_student_ids(session, principal.id):
        student = await session.get(User, sid)
        if student is None:
            raise NotFoundError("Not found.")
        rows = await phases.progress_rows(session, sid)
        current = phases.current_phase(rows)
        status = next((r.status.value for r in rows if r.phase_number == current), None)
        role = await selected_role(session, sid)
        items.append(
            {
                "student": {"id": student.id, "full_name": student.full_name, "role": "student"},
                "current_phase": current,
                "phase_status": status,
                "selected_role": role["title"] if role else None,
            }
        )
    return {"items": items}


@staff_router.get("/students/{student_id}")
async def student_overview(
    student_id: uuid.UUID,
    principal: Principal = Depends(staff),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    student = await ensure_student_in_scope(session, principal, student_id)
    profile = await session.get(StudentProfile, student_id)
    minor = is_minor(profile) if profile else False
    consent = await latest_guardian_consent(session, student_id) if minor else None
    enrolment = (
        await session.execute(
            select(Enrolment)
            .where(Enrolment.student_id == student_id)
            .order_by(Enrolment.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    mentor = (
        await session.execute(
            select(User)
            .join(MentorAssignment, MentorAssignment.mentor_id == User.id)
            .where(MentorAssignment.student_id == student_id, MentorAssignment.ended_at.is_(None))
        )
    ).scalar_one_or_none()
    rows = await phases.progress_rows(session, student_id)
    return {
        "student": {"id": student.id, "full_name": student.full_name, "role": "student"},
        "email": student.email,
        "account_status": student.status.value,
        "is_minor": minor,
        "guardian_consent_status": consent.status.value if consent else None,
        "profile": {
            "qualification": profile.qualification,
            "specialization": profile.specialization,
            "passing_year": profile.passing_year,
            "preferred_sector": profile.preferred_sector.value
            if profile.preferred_sector
            else None,
            "career_interests": list(profile.career_interests or []),
            "onboarding_completed_at": profile.onboarding_completed_at,
        }
        if profile
        else None,
        "enrolment": {
            "status": enrolment.status.value,
            "applied_at": enrolment.applied_at,
            "decided_at": enrolment.decided_at,
        }
        if enrolment
        else None,
        "mentor": {"id": mentor.id, "full_name": mentor.full_name, "role": "mentor"}
        if mentor
        else None,
        "phases": await phase_views(session, student_id, rows),
    }
