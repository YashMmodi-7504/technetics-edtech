"""Admin: dashboard, students, admissions, mentors, suspension, guardian-consent revocation,
audit log (contract doc 16 §5). Every state change is audited in the same transaction."""

import uuid
from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Principal, client_ip, get_session, require_csrf, require_roles
from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationFailedError
from app.core.reference import QUALIFICATION_LABELS
from app.models import (
    AuditLog,
    Enrolment,
    GuardianConsent,
    MentorAssignment,
    MentorProfile,
    StudentProfile,
    User,
)
from app.models.enums import (
    AccountOrigin,
    EnrolmentStatus,
    GuardianConsentStatus,
    UserRole,
    UserStatus,
)
from app.services import accounts, audit, jobs, notifications, phases
from app.services.consent import is_minor, latest_guardian_consent

ADMINS = (UserRole.ADMIN, UserRole.SUPER_ADMIN)
admin_only = require_roles(*ADMINS)
router = APIRouter(
    prefix="/admin", tags=["admin"], dependencies=[Depends(admin_only), Depends(require_csrf)]
)


class InviteStudentIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=150)
    mobile: str | None = Field(default=None, pattern=r"^\+?[1-9][0-9]{7,14}$")


class InviteMentorIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=150)
    designation: str | None = Field(default=None, max_length=120)
    max_students: int = Field(default=40, ge=1, le=500)


class AdmissionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    decision: Literal["admit", "hold", "reject"]
    mentor_id: uuid.UUID | None = None
    note: str | None = Field(default=None, max_length=1000)


class ReasonIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reason: str = Field(min_length=5, max_length=1000)


def _ref(u: User | None) -> dict[str, Any] | None:
    return {"id": u.id, "full_name": u.full_name, "role": u.role.value} if u else None


async def _active_mentor(session: AsyncSession, student_id: uuid.UUID) -> User | None:
    return (
        await session.execute(
            select(User)
            .join(MentorAssignment, MentorAssignment.mentor_id == User.id)
            .where(MentorAssignment.student_id == student_id, MentorAssignment.ended_at.is_(None))
        )
    ).scalar_one_or_none()


async def _latest_enrolment(session: AsyncSession, student_id: uuid.UUID) -> Enrolment | None:
    return (
        await session.execute(
            select(Enrolment)
            .where(Enrolment.student_id == student_id)
            .order_by(Enrolment.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()


async def _create_invited_user(
    session: AsyncSession,
    principal: Principal,
    email: str,
    full_name: str,
    role: UserRole,
    mobile: str | None = None,
) -> User:
    if (await session.execute(select(User.id).where(User.email == email))).first() is not None:
        raise ConflictError("An account with this email already exists.", code="email_taken")
    user = User(
        id=uuid.uuid4(),
        email=email,
        full_name=full_name.strip(),
        mobile=mobile,
        role=role,
        status=UserStatus.INVITED,
        created_via=AccountOrigin.INVITATION,
        created_by=principal.id,
    )
    session.add(user)
    await session.flush()
    jobs.enqueue(
        session,
        "send_email",
        {"template": "invitation", "user_id": str(user.id)},
        dedupe_key=f"invite:{user.id}",
        created_by=principal.id,
    )
    return user


@router.get("/dashboard")
async def dashboard(session: AsyncSession = Depends(get_session)) -> dict[str, int]:
    async def count(stmt: Any) -> int:
        return int(await session.scalar(stmt) or 0)

    return {
        "students_total": await count(
            select(func.count()).select_from(User).where(User.role == UserRole.STUDENT)
        ),
        "pending_admissions": await count(
            select(func.count())
            .select_from(Enrolment)
            .where(Enrolment.status == EnrolmentStatus.APPLIED)
        ),
        "admitted": await count(
            select(func.count())
            .select_from(Enrolment)
            .where(Enrolment.status == EnrolmentStatus.ADMITTED)
        ),
        "mentors": await count(
            select(func.count()).select_from(User).where(User.role == UserRole.MENTOR)
        ),
    }


@router.get("/students")
async def list_students(
    admission_status: str | None = Query(default=None),
    q: str | None = Query(default=None, max_length=100),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    stmt = (
        select(User)
        .where(User.role == UserRole.STUDENT, User.deleted_at.is_(None))
        .order_by(User.created_at.desc())
    )
    if q:
        stmt = stmt.where(User.full_name.ilike(f"%{q}%") | User.email.ilike(f"%{q}%"))
    items = []
    for user in (await session.execute(stmt.limit(200))).scalars():
        profile = await session.get(StudentProfile, user.id)
        enrolment = await _latest_enrolment(session, user.id)
        status = enrolment.status.value if enrolment else None
        if admission_status and status != admission_status:
            continue
        rows = await phases.progress_rows(session, user.id)
        items.append(
            {
                "id": user.id,
                "full_name": user.full_name,
                "email": user.email,
                "is_minor": is_minor(profile) if profile else False,
                "admission_status": status,
                "account_status": user.status.value,
                "mentor": _ref(await _active_mentor(session, user.id)),
                "current_phase": phases.current_phase(rows),
            }
        )
    return {"items": items, "total": len(items)}


@router.post("/students", status_code=201)
async def invite_student(
    body: InviteStudentIn,
    principal: Principal = Depends(admin_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    user = await _create_invited_user(
        session, principal, body.email, body.full_name, UserRole.STUDENT, body.mobile
    )
    await audit.record(
        session,
        action="user.invited",
        entity_type="user",
        entity_id=user.id,
        actor_id=principal.id,
        actor_role=principal.role,
        after={"role": "student"},
    )
    await session.commit()
    return {"id": user.id}


@router.get("/admissions")
async def admissions(session: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    rows = (
        await session.execute(
            select(Enrolment, User, StudentProfile)
            .join(User, User.id == Enrolment.student_id)
            .join(StudentProfile, StudentProfile.user_id == User.id)
            .where(Enrolment.status.in_([EnrolmentStatus.APPLIED, EnrolmentStatus.ON_HOLD]))
            .order_by(Enrolment.applied_at)
        )
    ).all()
    items = []
    for enrolment, user, profile in rows:
        consent = await latest_guardian_consent(session, user.id) if is_minor(profile) else None
        items.append(
            {
                "student": _ref(user),
                "email": user.email,
                "is_minor": is_minor(profile),
                "guardian_consent_status": consent.status.value if consent else None,
                "admission_status": enrolment.status.value,
                "applied_at": enrolment.applied_at,
                "qualification": QUALIFICATION_LABELS.get(
                    profile.qualification or "", profile.qualification
                ),
                "specialization": profile.specialization,
            }
        )
    return {"items": items}


@router.post("/students/{student_id}/admission")
async def decide_admission(
    student_id: uuid.UUID,
    body: AdmissionIn,
    request: Request,
    principal: Principal = Depends(admin_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, str]:
    enrolment = (
        await session.execute(
            select(Enrolment)
            .where(
                Enrolment.student_id == student_id,
                Enrolment.status.in_([EnrolmentStatus.APPLIED, EnrolmentStatus.ON_HOLD]),
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    if enrolment is None:
        raise NotFoundError("No pending application for this student.")
    profile = await session.get(StudentProfile, student_id)
    student = await session.get(User, student_id)
    if profile is None:
        raise NotFoundError("Not found.")
    if student is None:
        raise NotFoundError("Not found.")
    now = datetime.now(UTC)
    before = {"status": enrolment.status.value}
    # Attribution first: the DB requires decided_by/decided_at for admitted/on_hold/rejected,
    # and later queries may autoflush the status change.
    enrolment.decided_by = principal.id
    enrolment.decided_at = now
    enrolment.decision_note = body.note

    if body.decision == "admit":
        if body.mentor_id is None:
            raise ValidationFailedError(
                "A mentor must be assigned to admit a student.",
                errors=[{"field": "mentor_id", "message": "Required to admit."}],
            )
        if student.status is not UserStatus.ACTIVE:
            raise ConflictError(
                "The student's account is not active (e.g. awaiting guardian consent).",
                code="account_not_active",
            )
        if is_minor(profile):
            consent = await latest_guardian_consent(session, student_id)
            if consent is None or consent.status is not GuardianConsentStatus.GRANTED:
                raise ConflictError(
                    "Guardian consent has not been granted.", code="guardian_consent_required"
                )
        mentor = await session.get(MentorProfile, body.mentor_id)
        mentor_user = await session.get(User, body.mentor_id)
        if mentor is None or mentor_user is None or mentor_user.status is not UserStatus.ACTIVE:
            raise ValidationFailedError(
                "Choose an active mentor.",
                errors=[{"field": "mentor_id", "message": "Not an active mentor."}],
            )
        load = await session.scalar(
            select(func.count())
            .select_from(MentorAssignment)
            .where(
                MentorAssignment.mentor_id == mentor.user_id, MentorAssignment.ended_at.is_(None)
            )
        )
        if (load or 0) >= mentor.max_students:
            raise ConflictError("This mentor has no remaining capacity.", code="mentor_at_capacity")
        enrolment.status = EnrolmentStatus.ADMITTED
        current = await _active_mentor(session, student_id)
        if current is None:
            session.add(
                MentorAssignment(
                    mentor_id=mentor.user_id, student_id=student_id, assigned_by=principal.id
                )
            )
        elif current.id != mentor.user_id:
            raise ConflictError(
                "Student already has a mentor; reassign through mentor assignments.",
                code="mentor_assigned",
            )
        await phases.initialize_for_enrolment(
            session, enrolment, actor_id=principal.id, actor_role=principal.role
        )
    elif body.decision == "hold":
        enrolment.status = EnrolmentStatus.ON_HOLD
    else:
        enrolment.status = EnrolmentStatus.REJECTED
    if enrolment.status is not EnrolmentStatus.ADMITTED:  # admission notifies via the phase engine
        held = enrolment.status is EnrolmentStatus.ON_HOLD
        await notifications.notify(
            session,
            student_id,
            notifications.Kind.ADMISSION_UPDATE,
            "Your application is on hold" if held else "Admission decision",
            "Your application has been placed on hold. We will contact you about the next steps."
            if held
            else "Your application was not accepted for this intake.",
            dedupe_key=f"admission:{enrolment.id}:{enrolment.status.value}:{now.isoformat()}",
            link="/student/dashboard",
        )
    await audit.record(
        session,
        action=f"admission.{body.decision}",
        entity_type="enrolment",
        entity_id=enrolment.id,
        actor_id=principal.id,
        actor_role=principal.role,
        before=before,
        after={
            "status": enrolment.status.value,
            "mentor_id": str(body.mentor_id) if body.mentor_id else None,
        },
        reason=body.note,
        ip_address=client_ip(request),
    )
    await session.commit()
    return {"enrolment_status": enrolment.status.value}


@router.get("/mentors")
async def list_mentors(session: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    rows = (
        await session.execute(
            select(User, MentorProfile)
            .join(MentorProfile, MentorProfile.user_id == User.id)
            .order_by(User.full_name)
        )
    ).all()
    items = []
    for user, mp in rows:
        load = await session.scalar(
            select(func.count())
            .select_from(MentorAssignment)
            .where(MentorAssignment.mentor_id == user.id, MentorAssignment.ended_at.is_(None))
        )
        items.append(
            {
                "id": user.id,
                "full_name": user.full_name,
                "email": user.email,
                "status": user.status.value,
                "assigned": int(load or 0),
                "max_students": mp.max_students,
                "designation": mp.designation,
            }
        )
    return {"items": items}


@router.post("/mentors", status_code=201)
async def invite_mentor(
    body: InviteMentorIn,
    principal: Principal = Depends(admin_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    user = await _create_invited_user(
        session, principal, body.email, body.full_name, UserRole.MENTOR
    )
    session.add(
        MentorProfile(user_id=user.id, designation=body.designation, max_students=body.max_students)
    )
    await audit.record(
        session,
        action="user.invited",
        entity_type="user",
        entity_id=user.id,
        actor_id=principal.id,
        actor_role=principal.role,
        after={"role": "mentor"},
    )
    await session.commit()
    return {"id": user.id}


async def _target_user(session: AsyncSession, principal: Principal, user_id: uuid.UUID) -> User:
    user = await session.get(User, user_id, with_for_update=True)
    if user is None or user.deleted_at is not None:
        raise NotFoundError("User not found.")
    if user.role in ADMINS and principal.role is not UserRole.SUPER_ADMIN:
        raise ForbiddenError("Only a super admin can manage staff accounts.")
    if user.id == principal.id:
        raise ForbiddenError("You cannot change your own account status.")
    return user


@router.post("/users/{user_id}/suspend", status_code=204)
async def suspend(
    user_id: uuid.UUID,
    body: ReasonIn,
    principal: Principal = Depends(admin_only),
    session: AsyncSession = Depends(get_session),
) -> Response:
    user = await _target_user(session, principal, user_id)
    before = user.status.value
    user.status = UserStatus.SUSPENDED
    await accounts.revoke_all_sessions(session, user, "suspended")
    await audit.record(
        session,
        action="user.suspended",
        entity_type="user",
        entity_id=user.id,
        actor_id=principal.id,
        actor_role=principal.role,
        before={"status": before},
        after={"status": "suspended"},
        reason=body.reason,
    )
    await session.commit()
    return Response(status_code=204)


@router.post("/users/{user_id}/reactivate", status_code=204)
async def reactivate(
    user_id: uuid.UUID,
    body: ReasonIn,
    principal: Principal = Depends(admin_only),
    session: AsyncSession = Depends(get_session),
) -> Response:
    user = await _target_user(session, principal, user_id)
    if user.status is not UserStatus.SUSPENDED:
        raise ConflictError(
            "Only suspended accounts can be reactivated.", code="invalid_state_transition"
        )
    user.status = UserStatus.ACTIVE
    if user.role is UserRole.STUDENT:
        profile = await session.get(StudentProfile, user.id)
        if profile is not None and is_minor(profile):
            consent = await latest_guardian_consent(session, user.id)
            if consent is None or consent.status is not GuardianConsentStatus.GRANTED:
                user.status = UserStatus.PENDING_GUARDIAN_CONSENT  # consent still governs access
    await audit.record(
        session,
        action="user.reactivated",
        entity_type="user",
        entity_id=user.id,
        actor_id=principal.id,
        actor_role=principal.role,
        after={"status": user.status.value},
        reason=body.reason,
    )
    await session.commit()
    return Response(status_code=204)


@router.post("/students/{student_id}/guardian-consent/revoke", status_code=204)
async def revoke_guardian_consent(
    student_id: uuid.UUID,
    body: ReasonIn,
    principal: Principal = Depends(admin_only),
    session: AsyncSession = Depends(get_session),
) -> Response:
    consent = (
        await session.execute(
            select(GuardianConsent)
            .where(
                GuardianConsent.student_id == student_id,
                GuardianConsent.status == GuardianConsentStatus.GRANTED,
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    if consent is None:
        raise NotFoundError("No granted guardian consent to revoke.")
    student = await session.get(User, student_id, with_for_update=True)
    if student is None:
        raise NotFoundError("Not found.")
    consent.status = GuardianConsentStatus.REVOKED
    consent.revoked_at = datetime.now(UTC)
    consent.revoke_reason = body.reason
    consent.revocation_token_hash = None
    if student.status is UserStatus.ACTIVE:
        student.status = UserStatus.PENDING_GUARDIAN_CONSENT
    await accounts.revoke_all_sessions(session, student, "guardian_consent_revoked")
    await audit.record(
        session,
        action="guardian_consent.revoked_by_staff",
        entity_type="guardian_consent",
        entity_id=consent.id,
        actor_id=principal.id,
        actor_role=principal.role,
        reason=body.reason,
    )
    await session.commit()
    return Response(status_code=204)


@router.get("/audit-logs")
async def audit_logs(
    limit: int = Query(default=100, ge=1, le=500),
    principal: Principal = Depends(admin_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    stmt = select(AuditLog).order_by(AuditLog.id.desc()).limit(limit)
    if principal.role is not UserRole.SUPER_ADMIN:
        stmt = stmt.where(AuditLog.actor_id == principal.id)  # admins see only their own actions
    items = []
    for log in (await session.execute(stmt)).scalars():
        actor = await session.get(User, log.actor_id) if log.actor_id else None
        items.append(
            {
                "occurred_at": log.occurred_at,
                "actor": _ref(actor),
                "action": log.action,
                "entity_type": log.entity_type,
                "entity_id": log.entity_id,
                "reason": log.reason,
            }
        )
    return {"items": items}
