"""Automatic admission when a student completes their profile (`ADMISSION_MODE=automatic`).

Completing the required profile is the admission criterion: the student is admitted and
Phase 1 opens immediately, with no staff decision and no mentor. Everything else still applies:
- the student registered, verified their email and signed in;
- the account is active, and an under-18 student needs granted guardian consent;
- the required profile fields were checked server-side by `POST /student/onboarding/complete`
  before this runs, so the frontend can't skip them.
The decision is attributed to the student's own account, explained in `decision_note` and
written to the audit log as `admission.automatic`. No mentor assignment is created; Phase 1
does not depend on one. With `ADMISSION_MODE=manual` this is a no-op and an admin decides.
"""

from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.models import Enrolment, StudentProfile, User
from app.models.enums import EnrolmentStatus, GuardianConsentStatus, UserRole, UserStatus
from app.services import audit, phases
from app.services.consent import is_minor, latest_guardian_consent

AUTOMATIC_NOTE = "Admitted automatically on profile completion (ADMISSION_MODE=automatic)."


async def admit_on_profile_completion(
    session: AsyncSession,
    settings: Settings,
    enrolment: Enrolment,
    user: User,
    profile: StudentProfile,
) -> bool:
    """Admit `enrolment` and open Phase 1 if automatic admission applies. Returns True if admitted.

    Idempotent: an enrolment that is not `applied` (already admitted, on hold, rejected or
    completed) is left unchanged, so repeating the call never creates a second set of phases.
    """
    if settings.admission_mode != "automatic":
        return False
    if enrolment.status is not EnrolmentStatus.APPLIED or user.status is not UserStatus.ACTIVE:
        return False
    if profile.onboarding_completed_at is None:
        return False
    if is_minor(profile):
        consent = await latest_guardian_consent(session, user.id)
        if consent is None or consent.status is not GuardianConsentStatus.GRANTED:
            return False
    # Attribution first: the DB requires decided_by/decided_at for admitted enrolments.
    enrolment.decided_by = user.id
    enrolment.decided_at = datetime.now(UTC)
    enrolment.decision_note = AUTOMATIC_NOTE
    enrolment.status = EnrolmentStatus.ADMITTED
    await session.flush()
    await phases.initialize_for_enrolment(
        session, enrolment, actor_id=user.id, actor_role=UserRole.STUDENT
    )
    await audit.record(
        session,
        action="admission.automatic",
        entity_type="enrolment",
        entity_id=enrolment.id,
        actor_id=user.id,
        actor_role=UserRole.STUDENT,
        before={"status": "applied"},
        after={"status": "admitted", "mentor_id": None},
        reason=AUTOMATIC_NOTE,
    )
    return True
