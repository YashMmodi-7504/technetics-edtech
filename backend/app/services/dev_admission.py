"""LOCAL DEVELOPMENT ONLY: automatic admission for student-only testing.

Enabled by `DEV_AUTO_ADMIT=true` and only when `ENVIRONMENT` is local or test (Settings refuses
to start otherwise). It replaces exactly one manual step, the admin's admission decision, and
nothing else:
- the student must have registered, verified their email and signed in (unchanged);
- the account must be active, and an under-18 student still needs granted guardian consent;
- no mentor is assigned (Phase 1 does not depend on one);
- the decision is attributed to the student's own account, marked in `decision_note`, and
  written to the audit log as `admission.dev_auto_admit`, so it can never be mistaken for a
  real admission.
Production admission (admin decision + mentor assignment) is unchanged.
"""

from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.models import Enrolment, StudentProfile, User
from app.models.enums import EnrolmentStatus, GuardianConsentStatus, UserRole, UserStatus
from app.services import audit, phases
from app.services.consent import is_minor, latest_guardian_consent

DEV_NOTE = "DEV AUTO-ADMIT: local development only (DEV_AUTO_ADMIT=true). Not a real admission."


async def maybe_auto_admit(
    session: AsyncSession,
    settings: Settings,
    enrolment: Enrolment,
    user: User,
    profile: StudentProfile,
) -> bool:
    """Admit `enrolment` if the development flag allows it. Returns True if admitted."""
    if not settings.dev_auto_admit_enabled:
        return False
    if enrolment.status is not EnrolmentStatus.APPLIED or user.status is not UserStatus.ACTIVE:
        return False
    if is_minor(profile):
        consent = await latest_guardian_consent(session, user.id)
        if consent is None or consent.status is not GuardianConsentStatus.GRANTED:
            return False
    # Attribution first: the DB requires decided_by/decided_at for admitted enrolments.
    enrolment.decided_by = user.id
    enrolment.decided_at = datetime.now(UTC)
    enrolment.decision_note = DEV_NOTE
    enrolment.status = EnrolmentStatus.ADMITTED
    await session.flush()
    await phases.initialize_for_enrolment(
        session, enrolment, actor_id=user.id, actor_role=UserRole.STUDENT
    )
    await audit.record(
        session,
        action="admission.dev_auto_admit",
        entity_type="enrolment",
        entity_id=enrolment.id,
        actor_id=user.id,
        actor_role=UserRole.STUDENT,
        before={"status": "applied"},
        after={"status": "admitted", "mentor_id": None},
        reason=DEV_NOTE,
    )
    return True
