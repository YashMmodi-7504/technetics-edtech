"""Sessions, cookies and the `MeOut` view of a user."""

import secrets
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import Response
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import ACCESS_COOKIE, CSRF_COOKIE, REFRESH_COOKIE
from app.core.config import Settings
from app.core.errors import UnauthenticatedError
from app.core.security import create_access_token, generate_token, hash_token
from app.models import AuthSession, Enrolment, MentorAssignment, StudentProfile, User
from app.models.enums import UserRole
from app.schemas.auth import MeOut, StudentMeOut, UserRefOut
from app.services import audit, phases
from app.services.consent import is_minor, latest_guardian_consent


def _cookie_kwargs(settings: Settings) -> dict[str, object]:
    return {"httponly": True, "secure": settings.is_production_like}


def set_auth_cookies(
    response: Response, settings: Settings, access: str, refresh: str, csrf: str
) -> None:
    # The cookie lives as long as the refresh session; the JWT inside still expires after
    # access_token_ttl_seconds and is rejected server-side as `token_expired`, which makes the
    # client refresh. If the cookie expired with the JWT, the browser would drop it and the API
    # could only answer `unauthenticated`, signing the student out after 15 minutes.
    response.set_cookie(
        ACCESS_COOKIE,
        access,
        max_age=settings.refresh_token_ttl_seconds,
        samesite="lax",
        path="/",
        **_cookie_kwargs(settings),  # type: ignore[arg-type]
    )
    response.set_cookie(
        REFRESH_COOKIE,
        refresh,
        max_age=settings.refresh_token_ttl_seconds,
        samesite="strict",
        path=f"{settings.api_prefix}/auth",
        **_cookie_kwargs(settings),  # type: ignore[arg-type]
    )
    # Readable by JavaScript on purpose (double-submit CSRF); carries no authority by itself.
    response.set_cookie(
        CSRF_COOKIE,
        csrf,
        max_age=settings.refresh_token_ttl_seconds,
        samesite="strict",
        path="/",
        httponly=False,
        secure=settings.is_production_like,
    )


def clear_auth_cookies(response: Response, settings: Settings) -> None:
    response.delete_cookie(ACCESS_COOKIE, path="/")
    response.delete_cookie(REFRESH_COOKIE, path=f"{settings.api_prefix}/auth")
    response.delete_cookie(CSRF_COOKIE, path="/")


async def start_session(
    session: AsyncSession,
    response: Response,
    settings: Settings,
    user: User,
    *,
    user_agent: str | None,
    ip: str | None,
    family_id: uuid.UUID | None = None,
) -> AuthSession:
    refresh = generate_token()
    auth_session = AuthSession(
        id=uuid.uuid4(),
        user_id=user.id,
        family_id=family_id or uuid.uuid4(),
        refresh_token_hash=hash_token(refresh),
        user_agent=(user_agent or "")[:300] or None,
        ip_address=ip,
        expires_at=datetime.now(UTC) + timedelta(seconds=settings.refresh_token_ttl_seconds),
    )
    session.add(auth_session)
    access, _ = create_access_token(
        settings,
        user_id=user.id,
        role=user.role.value,
        session_id=auth_session.id,
        token_version=user.token_version,
    )
    set_auth_cookies(response, settings, access, refresh, secrets.token_urlsafe(32))
    return auth_session


async def rotate_refresh(
    session: AsyncSession,
    response: Response,
    settings: Settings,
    refresh_token: str,
    *,
    user_agent: str | None,
    ip: str | None,
) -> None:
    current = (
        await session.execute(
            select(AuthSession)
            .where(AuthSession.refresh_token_hash == hash_token(refresh_token))
            .with_for_update()
        )
    ).scalar_one_or_none()
    if current is None:
        raise UnauthenticatedError("Please sign in.")
    now = datetime.now(UTC)
    if current.revoked_at is not None:
        # Reuse of a rotated/revoked refresh token: assume theft, revoke the whole family.
        await session.execute(
            update(AuthSession)
            .where(AuthSession.family_id == current.family_id, AuthSession.revoked_at.is_(None))
            .values(revoked_at=now, revoke_reason="reuse_detected")
        )
        await audit.record(
            session,
            action="auth.refresh_reuse_detected",
            entity_type="user",
            entity_id=current.user_id,
            actor_id=current.user_id,
            ip_address=ip,
        )
        await session.commit()
        raise UnauthenticatedError("Please sign in again.", code="session_revoked")
    if current.expires_at <= now:
        raise UnauthenticatedError("Session expired. Please sign in.")
    user = await session.get(User, current.user_id)
    if (
        user is None
        or user.deleted_at is not None
        or user.status.value in ("suspended", "deactivated")
    ):
        raise UnauthenticatedError("Please sign in.")
    new_session = await start_session(
        session, response, settings, user, user_agent=user_agent, ip=ip, family_id=current.family_id
    )
    await session.flush()  # the new row must exist before the old one points to it
    current.revoked_at = now
    current.revoke_reason = "rotated"
    current.replaced_by_id = new_session.id


async def revoke_all_sessions(session: AsyncSession, user: User, reason: str) -> None:
    await session.execute(
        update(AuthSession)
        .where(AuthSession.user_id == user.id, AuthSession.revoked_at.is_(None))
        .values(revoked_at=datetime.now(UTC), revoke_reason=reason)
    )
    user.token_version += 1  # invalidates outstanding access tokens immediately


async def build_me(session: AsyncSession, user: User, settings: Settings) -> MeOut:
    student: StudentMeOut | None = None
    if user.role is UserRole.STUDENT:
        profile = await session.get(StudentProfile, user.id)
        if profile is not None:
            minor = is_minor(profile)
            consent = await latest_guardian_consent(session, user.id) if minor else None
            enrolment = (
                await session.execute(
                    select(Enrolment)
                    .where(Enrolment.student_id == user.id)
                    .order_by(Enrolment.created_at.desc())
                    .limit(1)
                )
            ).scalar_one_or_none()
            mentor_row = (
                await session.execute(
                    select(User)
                    .join(MentorAssignment, MentorAssignment.mentor_id == User.id)
                    .where(
                        MentorAssignment.student_id == user.id, MentorAssignment.ended_at.is_(None)
                    )
                )
            ).scalar_one_or_none()
            # Read-only: a completed (Job Ready) enrolment keeps showing its finished phases.
            rows = (
                await phases.progress_rows(session, user.id)
                if enrolment is not None and enrolment.status in phases.READABLE_ENROLMENT_STATUSES
                else []
            )
            student = StudentMeOut(
                is_minor=minor,
                guardian_consent_status=consent.status.value if consent else None,
                onboarding_completed=profile.onboarding_completed_at is not None,
                admission_status=enrolment.status.value if enrolment else None,
                admission_mode=settings.admission_mode,
                current_phase=phases.current_phase(rows),
                mentor=UserRefOut(id=mentor_row.id, full_name=mentor_row.full_name, role="mentor")
                if mentor_row
                else None,
            )
    return MeOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role.value,
        status=user.status.value,
        student=student,
    )
