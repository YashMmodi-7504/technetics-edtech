"""Loads a fresh consent snapshot from the database (never cached) for the ConsentGate."""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.consent_gate import ConsentSnapshot, GuardianConsentStatus, require
from app.core.eligibility import AGE_OF_MAJORITY, age_on, today_in_india
from app.models import Consent, GuardianConsent, StudentProfile


async def latest_guardian_consent(
    session: AsyncSession, student_id: uuid.UUID
) -> GuardianConsent | None:
    stmt = (
        select(GuardianConsent)
        .where(GuardianConsent.student_id == student_id)
        .order_by(GuardianConsent.created_at.desc())
        .limit(1)
    )
    return (await session.execute(stmt)).scalar_one_or_none()


async def own_consents(session: AsyncSession, user_id: uuid.UUID) -> frozenset[str]:
    """Consent types whose most recent record is a grant (consents are append-only)."""
    rows = (
        await session.execute(
            select(Consent.consent_type, Consent.granted)
            .where(Consent.user_id == user_id)
            .order_by(Consent.created_at.desc(), Consent.id)
        )
    ).all()
    latest: dict[str, bool] = {}
    for consent_type, granted in rows:
        latest.setdefault(consent_type, granted)
    return frozenset(t for t, granted in latest.items() if granted)


def is_minor(profile: StudentProfile) -> bool:
    return age_on(profile.date_of_birth, today_in_india()) < AGE_OF_MAJORITY


async def snapshot_for(session: AsyncSession, profile: StudentProfile) -> ConsentSnapshot:
    minor = is_minor(profile)
    guardian = await latest_guardian_consent(session, profile.user_id) if minor else None
    return ConsentSnapshot(
        is_minor=minor,
        guardian_status=GuardianConsentStatus(guardian.status.value) if guardian else None,
        guardian_scopes=frozenset(k for k, v in (guardian.scopes or {}).items() if v is True)
        if guardian
        else frozenset(),
        own_consents=await own_consents(session, profile.user_id),
    )


async def require_scope(session: AsyncSession, profile: StudentProfile, scope: str) -> None:
    """Raise ConsentRequiredError unless the scope is currently consented. Fail-closed."""
    require(await snapshot_for(session, profile), scope)
