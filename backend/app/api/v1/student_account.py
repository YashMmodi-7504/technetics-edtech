"""Student profile, onboarding, guardian-consent status and dashboard (contract doc 16 §3).

All writes pass the ConsentGate (`platform` scope), loaded fresh from the database, so a
guardian's revocation restricts these features on the very next request.
"""

import re
import uuid
from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Principal, get_session, get_settings_dep, require_csrf, require_roles
from app.core.config import Settings
from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.core.reference import (
    CAREER_INTERESTS,
    INTEREST_CODES,
    QUALIFICATION_LABELS,
    QUALIFICATIONS,
    SECTORS,
)
from app.models import BackgroundJob, Enrolment, Institution, StudentProfile, User
from app.models.enums import EnrolmentStatus, SectorPreference, UserRole
from app.services import accounts, admission, audit, jobs, notifications, phases
from app.services.consent import latest_guardian_consent, require_scope
from app.services.phase_view import phase_views
from app.services.phases import PHASE_NAMES

router = APIRouter(
    prefix="/student",
    tags=["student"],
    dependencies=[Depends(require_roles(UserRole.STUDENT)), Depends(require_csrf)],
)
reference_router = APIRouter(prefix="/reference", tags=["reference"])
student_only = require_roles(UserRole.STUDENT)
any_user = require_roles(*UserRole)


async def load_profile(session: AsyncSession, user_id: uuid.UUID) -> StudentProfile:
    profile = await session.get(StudentProfile, user_id)
    if profile is None:
        raise NotFoundError("Student profile not found.")
    return profile


async def _profile_out(
    session: AsyncSession, user: User, profile: StudentProfile
) -> dict[str, Any]:
    institution = (
        await session.get(Institution, profile.institution_id) if profile.institution_id else None
    )
    return {
        "full_name": user.full_name,
        "email": user.email,
        "mobile": user.mobile,
        "date_of_birth": profile.date_of_birth,
        "institution": {"id": institution.id, "name": institution.name} if institution else None,
        "institution_name_other": profile.institution_name_other,
        "qualification": profile.qualification,
        "specialization": profile.specialization,
        "passing_year": profile.passing_year,
        "preferred_sector": profile.preferred_sector.value if profile.preferred_sector else None,
        "career_interests": list(profile.career_interests or []),
        "career_interests_note": profile.career_interests_note,
        "onboarding_step": profile.onboarding_step,
        "onboarding_completed_at": profile.onboarding_completed_at,
    }


# College names are typed freely (Indian and international institutions): whitespace is
# trimmed and collapsed, control characters are refused and at least two letters are required.
COLLEGE_NAME_MAX = 200
_CONTROL_CHARS = re.compile(r"[\x00-\x1f\x7f-\x9f]")
# Year of graduation (or expected): a window around the current year, also sent to the frontend
# by GET /reference/onboarding-options so the selector offers exactly the accepted years.
GRADUATION_YEARS_BACK = 10
GRADUATION_YEARS_AHEAD = 6


def graduation_year_range(today: datetime | None = None) -> tuple[int, int]:
    year = (today or datetime.now(UTC)).year
    return year - GRADUATION_YEARS_BACK, year + GRADUATION_YEARS_AHEAD


class ProfilePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mobile: str | None = Field(default=None, pattern=r"^\+?[1-9][0-9]{7,14}$")
    institution_id: uuid.UUID | None = None
    institution_name_other: str | None = Field(
        default=None, min_length=2, max_length=COLLEGE_NAME_MAX
    )
    qualification: str | None = None
    specialization: str | None = Field(default=None, min_length=2, max_length=150)
    passing_year: int | None = Field(default=None, ge=1980, le=2100)
    preferred_sector: Literal["private", "government", "both"] | None = None
    career_interests: list[str] | None = Field(default=None, max_length=10)
    career_interests_note: str | None = Field(default=None, max_length=500)
    onboarding_step: int | None = Field(default=None, ge=1, le=3)

    @field_validator("institution_name_other", mode="before")
    @classmethod
    def _normalise_college_name(cls, value: object) -> object:
        if not isinstance(value, str):
            return value
        value = " ".join(value.split())  # trim; tabs, newlines and runs of spaces become one space
        if _CONTROL_CHARS.search(value):
            raise ValueError("Use letters, numbers and ordinary punctuation only.")
        return value

    @field_validator("institution_name_other")
    @classmethod
    def _college_name_has_letters(cls, value: str | None) -> str | None:
        if value is not None and sum(ch.isalpha() for ch in value) < 2:
            raise ValueError("Enter your college name.")
        return value

    @field_validator("passing_year")
    @classmethod
    def _graduation_year_in_window(cls, value: int | None) -> int | None:
        if value is None:
            return value
        first, last = graduation_year_range()
        if not first <= value <= last:
            raise ValueError(f"Choose a year between {first} and {last}.")
        return value


@reference_router.get("/onboarding-options")
async def onboarding_options(_p: Principal = Depends(any_user)) -> dict[str, Any]:
    first, last = graduation_year_range()
    return {
        "qualifications": QUALIFICATIONS,
        "career_interests": CAREER_INTERESTS,
        "sectors": SECTORS,
        "graduation_years": {"min": first, "max": last},
    }


@reference_router.get("/institutions")
async def institutions(
    q: str = Query(min_length=2, max_length=100),
    _p: Principal = Depends(any_user),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    rows = (
        await session.execute(
            select(Institution)
            .where(Institution.normalized_name.ilike(f"%{q.lower().strip()}%"))
            .order_by(Institution.name)
            .limit(20)
        )
    ).scalars()
    return {"items": [{"id": i.id, "name": i.name, "city": i.city, "state": i.state} for i in rows]}


@router.get("/profile")
async def get_profile(
    principal: Principal = Depends(student_only), session: AsyncSession = Depends(get_session)
) -> dict[str, Any]:
    user = await session.get(User, principal.id)
    if user is None:
        raise NotFoundError("Not found.")
    return await _profile_out(session, user, await load_profile(session, principal.id))


@router.patch("/profile")
async def patch_profile(
    body: ProfilePatch,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    profile = await load_profile(session, principal.id)
    await require_scope(session, profile, "platform")
    user = await session.get(User, principal.id)
    if user is None:
        raise NotFoundError("Not found.")
    data = body.model_dump(exclude_unset=True)
    if (
        "qualification" in data
        and data["qualification"] is not None
        and data["qualification"] not in QUALIFICATION_LABELS
    ):
        raise ValidationFailedError(
            "Unknown qualification.",
            errors=[{"field": "qualification", "message": "Unknown value."}],
        )
    if (
        data.get("career_interests") is not None
        and not set(data["career_interests"]) <= INTEREST_CODES
    ):
        raise ValidationFailedError(
            "Unknown career interest.",
            errors=[{"field": "career_interests", "message": "Unknown value."}],
        )
    if (
        data.get("institution_id") is not None
        and await session.get(Institution, data["institution_id"]) is None
    ):
        raise ValidationFailedError(
            "Unknown institution.",
            errors=[{"field": "institution_id", "message": "Unknown institution."}],
        )
    if profile.onboarding_completed_at is not None:
        # Once the application is submitted, education fields are locked;
        # contact details stay editable.
        locked = set(data) - {"mobile", "career_interests_note"}
        if locked:
            raise ConflictError(
                "Your application has been submitted; contact your admin to change "
                "education details.",
                code="profile_locked",
            )
    if "mobile" in data:
        user.mobile = data.pop("mobile")
    if "institution_id" in data and data["institution_id"] is not None:
        data["institution_name_other"] = None
    if data.get("institution_name_other"):
        data["institution_id"] = None
    if "preferred_sector" in data and data["preferred_sector"] is not None:
        data["preferred_sector"] = SectorPreference(data["preferred_sector"])
    for key, value in data.items():
        setattr(profile, key, value)
    await session.commit()
    return await _profile_out(session, user, profile)


REQUIRED_FIELDS = ("qualification", "specialization", "passing_year", "preferred_sector")


@router.post("/onboarding/complete")
async def complete_onboarding(
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    profile = await load_profile(session, principal.id)
    await require_scope(session, profile, "platform")
    missing = [f for f in REQUIRED_FIELDS if getattr(profile, f) in (None, "")]
    if profile.institution_id is None and not profile.institution_name_other:
        missing.append("institution")
    if missing:
        raise ValidationFailedError(
            "Please complete all onboarding steps.",
            errors=[{"field": f, "message": "Required."} for f in missing],
        )
    user = await session.get(User, principal.id)
    if user is None:
        raise NotFoundError("Not found.")
    if profile.onboarding_completed_at is None:
        profile.onboarding_completed_at = datetime.now(UTC)
    open_enrolment = (
        await session.execute(
            select(Enrolment).where(
                Enrolment.student_id == principal.id,
                # COMPLETED (Job Ready) counts as existing, so a repeat call never opens a
                # second application (or a second set of phase rows).
                Enrolment.status.in_(
                    [
                        EnrolmentStatus.APPLIED,
                        EnrolmentStatus.ADMITTED,
                        EnrolmentStatus.ON_HOLD,
                        EnrolmentStatus.COMPLETED,
                    ]
                ),
            )
        )
    ).scalar_one_or_none()
    if open_enrolment is None:
        open_enrolment = Enrolment(student_id=principal.id, status=EnrolmentStatus.APPLIED)
        session.add(open_enrolment)
        await audit.record(
            session,
            action="enrolment.applied",
            entity_type="user",
            entity_id=principal.id,
            actor_id=principal.id,
            actor_role=UserRole.STUDENT,
        )
        await session.flush()
    # ADMISSION_MODE=automatic (default): completing the profile admits the student and opens
    # Phase 1 now. Idempotent, so a student left 'applied' earlier is admitted by calling again.
    await admission.admit_on_profile_completion(session, settings, open_enrolment, user, profile)
    if open_enrolment.status is EnrolmentStatus.APPLIED:
        await notifications.notify(
            session,
            principal.id,
            notifications.Kind.APPLICATION_RECEIVED,
            "Profile received",
            "Your profile is complete. You will be notified as soon as Phase 1 opens.",
            dedupe_key=f"applied:{open_enrolment.id}",
            link="/student/dashboard",
        )
    await session.commit()
    return await _profile_out(session, user, profile)


def _mask_email(email: str) -> str:
    local, _, domain = email.partition("@")
    return f"{local[:1]}***@{domain}"


@router.get("/guardian-consent")
async def guardian_consent_status(
    principal: Principal = Depends(student_only), session: AsyncSession = Depends(get_session)
) -> dict[str, Any]:
    consent = await latest_guardian_consent(session, principal.id)
    if consent is None:
        raise NotFoundError("No guardian consent is required for this account.")
    scopes = consent.scopes or {}
    return {
        "status": consent.status.value,
        "guardian_email_masked": _mask_email(consent.guardian_email),
        "requested_at": consent.requested_at,
        "scopes": {
            k: bool(scopes.get(k, False)) for k in ("platform", "ai_processing", "recordings")
        },
    }


@router.post("/guardian-consent/resend", status_code=202)
async def resend_guardian_consent(
    principal: Principal = Depends(student_only), session: AsyncSession = Depends(get_session)
) -> dict[str, str]:
    consent = await latest_guardian_consent(session, principal.id)
    if consent is None or consent.status.value != "requested":
        raise ConflictError(
            "There is no pending consent request to resend.", code="invalid_state_transition"
        )
    recent = await session.scalar(
        select(func.count())
        .select_from(BackgroundJob)
        .where(
            BackgroundJob.dedupe_key == f"guardian:{consent.id}",
            BackgroundJob.status.in_(["queued", "running"]),
        )
    )
    if not recent:
        jobs.enqueue(
            session,
            "send_email",
            {"template": "guardian_consent_request", "consent_id": str(consent.id)},
            dedupe_key=f"guardian:{consent.id}",
        )
        await session.commit()
    return {"message": "The consent request has been sent to your parent or guardian."}


@router.get("/dashboard")
async def dashboard(
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    user = await session.get(User, principal.id)
    if user is None:
        raise NotFoundError("Not found.")
    me = await accounts.build_me(session, user, settings)
    rows = await phases.progress_rows(session, principal.id)
    views = await phase_views(session, principal.id, rows)
    st = me.student
    if user.status.value == "pending_guardian_consent":
        action = {
            "label": "Waiting for your parent or guardian's consent",
            "href": "/student/settings",
        }
    elif st is not None and not st.onboarding_completed:
        action = {"label": "Complete your profile", "href": "/student/onboarding"}
    elif st is not None and st.admission_status == "applied" and st.admission_mode == "automatic":
        # Profile completed before automatic admission existed: re-submitting opens Phase 1.
        action = {"label": "Open Phase 1", "href": "/student/dashboard"}
    elif st is not None and st.admission_status in ("applied", "on_hold"):
        action = {"label": "Your application is being reviewed", "href": "/student/dashboard"}
    elif st is not None and st.admission_status == "rejected":
        action = {"label": "Your application was not accepted", "href": "/student/dashboard"}
    elif st is not None and st.admission_status == "completed":
        action = {"label": "Job Ready: all four phases are complete", "href": "/student/progress"}
    else:
        current = st.current_phase if st else None
        phase = current or 1
        action = {
            "label": f"Continue Phase {phase}: {PHASE_NAMES[phase]}",
            "href": "/student/phase-1" if phase == 1 else f"/student/phases/{phase}",
        }
    from app.services.phase_view import selected_role

    return {
        "me": me,
        "phases": views,
        "next_action": action,
        "selected_role": await selected_role(session, principal.id),
    }
