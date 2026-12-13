"""Authentication endpoints (contract doc 16 §2). Public endpoints are Origin-checked; the
session endpoints rely on httpOnly cookies + double-submit CSRF."""

import uuid
from datetime import UTC, date, datetime, timedelta

from fastapi import APIRouter, Depends, Request, Response, status
from pydantic import validate_email
from pydantic_core import PydanticCustomError
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    REFRESH_COOKIE,
    Principal,
    client_ip,
    get_principal,
    get_session,
    get_settings_dep,
    require_allowed_origin,
    require_csrf,
)
from app.core.config import Settings
from app.core.eligibility import AgeCategory, classify_age, today_in_india
from app.core.errors import (
    AppError,
    ConflictError,
    NotFoundError,
    UnauthenticatedError,
    ValidationFailedError,
)
from app.core.security import hash_password, hash_token, password_policy_violations, verify_password
from app.models import AuthSession, Consent, GuardianConsent, StudentProfile, User
from app.models.enums import (
    AccountOrigin,
    AuthTokenPurpose,
    GuardianConsentStatus,
    UserRole,
    UserStatus,
)
from app.schemas.auth import (
    AcceptInvitationIn,
    ChangePasswordIn,
    ConsentsIn,
    EmailIn,
    GuardianDecisionIn,
    GuardianIn,
    LoginIn,
    MeOut,
    MessageOut,
    RegisterIn,
    ResetPasswordIn,
    StatusOut,
)
from app.services import accounts, audit, jobs, notifications, settings_store, tokens

router = APIRouter(prefix="/auth", tags=["auth"])
CONSENT_DOC_VERSION = "2026-11-v1"
GUARDIAN_NOTICE_VERSION = "2026-11-v1"
# Identical for new and already-registered emails, so registration never reveals which accounts
# exist (an existing account is never changed). No email is sent: there is no verification step.
REGISTER_MESSAGE = "Registration received. Sign in with your email address and password."


class InvalidCredentialsError(AppError):
    status_code, code, title = 401, "invalid_credentials", "Invalid email or password"


# One answer for every failed sign-in: unknown email, wrong password, deleted account and a
# temporarily locked account. A distinct "locked" answer would reveal that an email is registered
# (registration itself is deliberately silent about that, see REGISTER_MESSAGE). The pause is
# mentioned for everyone so a real user who locked themselves out still knows to wait.
LOGIN_FAILED_DETAIL = (
    "Invalid email or password. After several failed attempts, sign-in is paused for a short time."
)


def _email_ok(body: RegisterIn | LoginIn | EmailIn, settings: Settings) -> None:
    """Full email validation and normalisation (as pydantic's EmailStr). Skipped by the local-only
    DEV_RELAXED_AUTH switch, which accepts any address of the form something@something."""
    if settings.dev_relaxed_auth_enabled:
        return
    try:
        _, body.email = validate_email(body.email)
    except PydanticCustomError as exc:
        raise ValidationFailedError(
            "Enter a valid email address.", errors=[{"field": "email", "message": str(exc)}]
        ) from exc


def _password_ok(password: str, email: str, settings: Settings) -> None:
    if settings.dev_relaxed_auth_enabled:
        return  # LOCAL DEVELOPMENT ONLY: any non-empty password
    problems = password_policy_violations(password, email)
    if problems:
        raise ValidationFailedError(
            problems[0], errors=[{"field": "password", "message": p} for p in problems]
        )


async def _age_category(session: AsyncSession, dob: date) -> AgeCategory:
    if dob > today_in_india():
        raise ValidationFailedError(
            "Date of birth cannot be in the future.",
            errors=[
                {"field": "date_of_birth", "message": "Date of birth cannot be in the future."}
            ],
        )
    minimum = int(await settings_store.get_value(session, "registration.minimum_age", 16))
    category = classify_age(dob, today_in_india(), minimum)
    if category is AgeCategory.INELIGIBLE:
        raise ValidationFailedError(
            f"You must be at least {minimum} years old to register.", code="age_ineligible"
        )
    return category


def _guardian_required(category: AgeCategory, guardian: GuardianIn | None, own_email: str) -> None:
    if category is not AgeCategory.MINOR:
        return
    if guardian is None:
        raise ValidationFailedError(
            "A parent or guardian's details are required for students under 18.",
            code="guardian_required",
            errors=[{"field": "guardian", "message": "Required for students under 18."}],
        )
    if guardian.email.lower() == own_email.lower():
        raise ValidationFailedError(
            "The guardian's email must be different from yours.",
            errors=[
                {"field": "guardian.email", "message": "Must differ from the student's email."}
            ],
        )


def _consents_ok(consents: ConsentsIn) -> None:
    if not (consents.terms and consents.privacy):
        raise ValidationFailedError(
            "You must accept the terms and privacy notice.",
            errors=[{"field": "consents", "message": "Terms and privacy notice must be accepted."}],
        )


async def _record_consents(
    session: AsyncSession, user_id: uuid.UUID, consents: ConsentsIn, ip: str | None
) -> None:
    for kind, granted in (
        ("terms", consents.terms),
        ("privacy", consents.privacy),
        ("ai_processing", consents.ai_processing),
    ):
        session.add(
            Consent(
                user_id=user_id,
                consent_type=kind,
                document_version=CONSENT_DOC_VERSION,
                granted=granted,
                ip_address=ip,
            )
        )


async def _create_guardian_request(
    session: AsyncSession, student_id: uuid.UUID, guardian: GuardianIn
) -> GuardianConsent:
    days = int(await settings_store.get_value(session, "guardian_consent.link_expiry_days", 7))
    consent = GuardianConsent(
        id=uuid.uuid4(),
        student_id=student_id,
        guardian_name=guardian.name.strip(),
        guardian_email=guardian.email,
        relationship=guardian.relationship.strip(),
        status=GuardianConsentStatus.REQUESTED,
        notice_version=GUARDIAN_NOTICE_VERSION,
        expires_at=datetime.now(UTC) + timedelta(days=days),
    )
    session.add(consent)
    return consent


@router.post(
    "/register",
    status_code=201,
    response_model=MessageOut,
    dependencies=[Depends(require_allowed_origin)],
)
async def register(
    body: RegisterIn,
    request: Request,
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> MessageOut:
    if not await settings_store.get_value(session, "registration.self_signup_enabled", True):
        raise AppError(
            "Self-registration is currently closed.", code="registration_closed", status_code=403
        )
    _email_ok(body, settings)
    _password_ok(body.password, body.email, settings)
    _consents_ok(body.consents)
    category = await _age_category(session, body.date_of_birth)
    _guardian_required(category, body.guardian, body.email)

    exists = (
        await session.execute(select(User.id).where(User.email == body.email))
    ).scalar_one_or_none()
    if exists is not None:
        return MessageOut(message=REGISTER_MESSAGE)  # same response: no account enumeration

    # No email verification: the account can sign in straight away. A minor still needs guardian
    # consent before using the platform (unchanged; the consent request goes to the guardian).
    minor = category is AgeCategory.MINOR and body.guardian is not None
    user = User(
        id=uuid.uuid4(),
        email=body.email,
        password_hash=hash_password(body.password),
        role=UserRole.STUDENT,
        full_name=body.full_name.strip(),
        mobile=body.mobile,
        status=UserStatus.PENDING_GUARDIAN_CONSENT if minor else UserStatus.ACTIVE,
        created_via=AccountOrigin.SELF_REGISTRATION,
    )
    session.add(user)
    await session.flush()
    session.add(StudentProfile(user_id=user.id, date_of_birth=body.date_of_birth))
    await session.flush()
    await _record_consents(session, user.id, body.consents, client_ip(request))
    if minor and body.guardian is not None:
        consent = await _create_guardian_request(session, user.id, body.guardian)
        await session.flush()
        jobs.enqueue(
            session,
            "send_email",
            {"template": "guardian_consent_request", "consent_id": str(consent.id)},
            dedupe_key=f"guardian:{consent.id}",
        )
    await audit.record(
        session,
        action="user.registered",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        actor_role=UserRole.STUDENT,
        after={"minor": category is AgeCategory.MINOR},
        ip_address=client_ip(request),
    )
    await notifications.notify(
        session,
        user.id,
        notifications.Kind.ACCOUNT_REGISTERED,
        "Welcome to Technetics EdTech",
        "We have asked your guardian for consent. You can continue once it is granted."
        if minor
        else "Your account is ready. Complete your profile to unlock Phase 1.",
        dedupe_key="account_registered",
        link="/student/onboarding",
    )
    await session.commit()
    return MessageOut(message=REGISTER_MESSAGE)


async def _waive_pending_verification(session: AsyncSession, user: User, request: Request) -> None:
    """Backward compatibility: an account registered while email verification was mandatory, and
    never verified, moves out of `pending_verification` on its first successful sign-in, by the
    same per-account rule the old verification step applied: a minor with an open guardian
    consent request waits for that consent; everyone else becomes active. `email_verified_at`
    stays empty (the address was not verified). Admission and phase data are untouched."""
    pending_consent = (
        await session.execute(
            select(GuardianConsent.id).where(
                GuardianConsent.student_id == user.id,
                GuardianConsent.status == GuardianConsentStatus.REQUESTED,
            )
        )
    ).scalar_one_or_none()
    if pending_consent is not None:
        user.status = UserStatus.PENDING_GUARDIAN_CONSENT
        if not await _open_job_exists(session, f"guardian:{pending_consent}"):
            jobs.enqueue(
                session,
                "send_email",
                {"template": "guardian_consent_request", "consent_id": str(pending_consent)},
                dedupe_key=f"guardian:{pending_consent}",
            )
    else:
        user.status = UserStatus.ACTIVE
    await audit.record(
        session,
        action="user.verification_waived",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        actor_role=user.role,
        before={"status": UserStatus.PENDING_VERIFICATION.value},
        after={"status": user.status.value},
        ip_address=client_ip(request),
    )


async def _open_job_exists(session: AsyncSession, dedupe_key: str) -> bool:
    from app.models import BackgroundJob

    found = (
        await session.execute(
            select(BackgroundJob.id).where(
                BackgroundJob.dedupe_key == dedupe_key,
                BackgroundJob.status.in_(["queued", "running"]),
            )
        )
    ).first()
    return found is not None


# --- guardian consent (public, token-based) -------------------------------------------------


async def _consent_by_token(session: AsyncSession, token: str) -> tuple[GuardianConsent, str]:
    h = hash_token(token)
    consent = (
        await session.execute(
            select(GuardianConsent)
            .where(or_(GuardianConsent.token_hash == h, GuardianConsent.revocation_token_hash == h))
            .with_for_update()
        )
    ).scalar_one_or_none()
    if consent is None:
        raise NotFoundError("This link is invalid or has expired.", code="invalid_token")
    return consent, ("revoke" if consent.revocation_token_hash == h else "grant")


@router.get("/guardian-consents/{token}")
async def guardian_consent_info(
    token: str, session: AsyncSession = Depends(get_session)
) -> dict[str, object]:
    consent, purpose = await _consent_by_token(session, token)
    student = await session.get(User, consent.student_id)
    return {
        "student_first_name": (student.full_name.split()[0] if student else ""),
        "status": consent.status.value,
        "expires_at": consent.expires_at,
        "notice_version": consent.notice_version,
        "scopes": ["platform", "ai_processing", "recordings"],
        "purpose": purpose,
    }


@router.post(
    "/guardian-consents/{token}",
    response_model=StatusOut,
    dependencies=[Depends(require_allowed_origin)],
)
async def guardian_consent_decide(
    token: str,
    body: GuardianDecisionIn,
    request: Request,
    session: AsyncSession = Depends(get_session),
) -> StatusOut:
    consent, purpose = await _consent_by_token(session, token)
    student = await session.get(User, consent.student_id, with_for_update=True)
    if student is None:
        raise NotFoundError("This link is invalid or has expired.", code="invalid_token")
    now = datetime.now(UTC)

    if body.decision == "revoke":
        if purpose != "revoke" or consent.status is not GuardianConsentStatus.GRANTED:
            raise ConflictError(
                "Consent cannot be withdrawn with this link.", code="invalid_state_transition"
            )
        consent.status = GuardianConsentStatus.REVOKED
        consent.revoked_at = now
        consent.revoke_reason = "Withdrawn by guardian via link"
        consent.revocation_token_hash = None
        if student.status is UserStatus.ACTIVE:
            student.status = UserStatus.PENDING_GUARDIAN_CONSENT  # restricts access immediately
        await accounts.revoke_all_sessions(session, student, "guardian_consent_revoked")
        action = "guardian_consent.revoked"
    else:
        if purpose != "grant" or consent.status is not GuardianConsentStatus.REQUESTED:
            raise ConflictError(
                "This consent request has already been answered.", code="invalid_state_transition"
            )
        if consent.expires_at <= now:
            consent.status = GuardianConsentStatus.EXPIRED
            await session.commit()
            raise ConflictError(
                "This consent link has expired. Ask the student to resend it.",
                code="consent_expired",
            )
        if body.decision == "grant":
            if not (body.guardian_name and body.relationship and body.scopes and body.declarations):
                raise ValidationFailedError(
                    "Name, relationship, scopes and declarations are required."
                )
            if not (body.declarations.is_parent_or_guardian and body.declarations.is_adult):
                raise ValidationFailedError("Both declarations must be confirmed to give consent.")
            if not body.scopes.platform:
                raise ValidationFailedError(
                    "Platform use must be allowed to grant consent; otherwise choose decline."
                )
            consent.status = GuardianConsentStatus.GRANTED
            consent.guardian_name = body.guardian_name.strip()
            consent.relationship = body.relationship.strip()
            consent.scopes = body.scopes.model_dump()
            consent.declarations = body.declarations.model_dump()
            consent.decided_at = now
            consent.ip_address = client_ip(request)
            if student.status is UserStatus.PENDING_GUARDIAN_CONSENT:
                student.status = UserStatus.ACTIVE
            jobs.enqueue(
                session,
                "send_email",
                {"template": "guardian_consent_confirmation", "consent_id": str(consent.id)},
                dedupe_key=f"guardian-confirm:{consent.id}",
            )
            action = "guardian_consent.granted"
        else:
            consent.status = GuardianConsentStatus.DECLINED
            consent.decided_at = now
            action = "guardian_consent.declined"
        consent.token_hash = None  # single use
    await audit.record(
        session,
        action=action,
        entity_type="guardian_consent",
        entity_id=consent.id,
        after={"status": consent.status.value, "scopes": consent.scopes},
        ip_address=client_ip(request),
    )
    await session.commit()
    return StatusOut(status=consent.status.value)


# --- login / sessions -----------------------------------------------------------------------


@router.post("/login", response_model=MeOut, dependencies=[Depends(require_allowed_origin)])
async def login(
    body: LoginIn,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> MeOut:
    _email_ok(body, settings)
    user = (
        await session.execute(select(User).where(User.email == body.email).with_for_update())
    ).scalar_one_or_none()
    now = datetime.now(UTC)
    if user is not None and user.locked_until is not None and user.locked_until > now:
        verify_password(None, body.password)  # equalise timing
        raise InvalidCredentialsError(LOGIN_FAILED_DETAIL)  # indistinguishable from unknown email
    ok = verify_password(user.password_hash if user else None, body.password)
    if user is None or not ok or user.deleted_at is not None:
        if user is not None:
            threshold = int(await settings_store.get_value(session, "auth.lockout_threshold", 5))
            minutes = int(await settings_store.get_value(session, "auth.lockout_minutes", 15))
            user.failed_login_count += 1
            if user.failed_login_count >= threshold:
                user.locked_until = now + timedelta(minutes=minutes)
                user.failed_login_count = 0
            await audit.record(
                session,
                action="auth.login_failed",
                entity_type="user",
                entity_id=user.id,
                ip_address=client_ip(request),
            )
            await session.commit()
        raise InvalidCredentialsError(LOGIN_FAILED_DETAIL)
    if user.status is UserStatus.PENDING_VERIFICATION:
        # Correct password: email verification is no longer required (see helper).
        await _waive_pending_verification(session, user, request)
    if user.status in (UserStatus.SUSPENDED, UserStatus.DEACTIVATED, UserStatus.INVITED):
        raise AppError(
            "This account cannot sign in. Contact Technetics support.",
            code="account_unavailable",
            status_code=403,
        )
    user.failed_login_count = 0
    user.locked_until = None
    user.last_login_at = now
    await accounts.start_session(
        session,
        response,
        settings,
        user,
        user_agent=request.headers.get("user-agent"),
        ip=client_ip(request),
    )
    await audit.record(
        session,
        action="auth.login",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        actor_role=user.role,
        ip_address=client_ip(request),
    )
    me = await accounts.build_me(session, user, settings)
    await session.commit()
    return me


@router.post("/refresh", status_code=204, dependencies=[Depends(require_allowed_origin)])
async def refresh(
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> Response:
    token = request.cookies.get(REFRESH_COOKIE)
    if not token:
        raise UnauthenticatedError("Please sign in.")
    await accounts.rotate_refresh(
        session,
        response,
        settings,
        token,
        user_agent=request.headers.get("user-agent"),
        ip=client_ip(request),
    )
    await session.commit()
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.post(
    "/logout", status_code=204, dependencies=[Depends(get_principal), Depends(require_csrf)]
)
async def logout(
    response: Response,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> Response:
    current = await session.get(AuthSession, principal.session_id)
    if current is not None and current.revoked_at is None:
        current.revoked_at = datetime.now(UTC)
        current.revoke_reason = "logout"
    await session.commit()
    accounts.clear_auth_cookies(response, settings)
    response.status_code = 204
    return response


@router.post(
    "/logout-all", status_code=204, dependencies=[Depends(get_principal), Depends(require_csrf)]
)
async def logout_all(
    response: Response,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> Response:
    user = await session.get(User, principal.id, with_for_update=True)
    if user is None:
        raise NotFoundError("Not found.")
    await accounts.revoke_all_sessions(session, user, "logout_all")
    await audit.record(
        session,
        action="auth.logout_all",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        actor_role=user.role,
    )
    await session.commit()
    accounts.clear_auth_cookies(response, settings)
    response.status_code = 204
    return response


@router.post(
    "/forgot-password",
    status_code=202,
    response_model=MessageOut,
    dependencies=[Depends(require_allowed_origin)],
)
async def forgot_password(
    body: EmailIn,
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> MessageOut:
    _email_ok(body, settings)
    user = (
        await session.execute(select(User).where(User.email == body.email))
    ).scalar_one_or_none()
    eligible = user is not None and user.status in (
        UserStatus.ACTIVE,
        UserStatus.PENDING_GUARDIAN_CONSENT,
    )
    if user is not None and eligible and not await _open_job_exists(session, f"reset:{user.id}"):
        jobs.enqueue(
            session,
            "send_email",
            {"template": "password_reset", "user_id": str(user.id)},
            dedupe_key=f"reset:{user.id}",
        )
        await session.commit()
    return MessageOut(message="If an account exists for this email, a reset link is on its way.")


@router.post("/reset-password", status_code=204, dependencies=[Depends(require_allowed_origin)])
async def reset_password(
    body: ResetPasswordIn,
    request: Request,
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> Response:
    token = await tokens.find_valid(session, body.token, AuthTokenPurpose.PASSWORD_RESET, lock=True)
    if token is None:
        raise ValidationFailedError("This link is invalid or has expired.", code="invalid_token")
    user = await session.get(User, token.user_id, with_for_update=True)
    if user is None:
        raise NotFoundError("Not found.")
    _password_ok(body.new_password, user.email, settings)
    token.used_at = datetime.now(UTC)
    user.password_hash = hash_password(body.new_password)
    user.failed_login_count = 0
    user.locked_until = None
    await accounts.revoke_all_sessions(session, user, "password_reset")
    await audit.record(
        session,
        action="auth.password_reset",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        actor_role=user.role,
        ip_address=client_ip(request),
    )
    await session.commit()
    return Response(status_code=204)


@router.post(
    "/change-password",
    status_code=204,
    dependencies=[Depends(get_principal), Depends(require_csrf)],
)
async def change_password(
    body: ChangePasswordIn,
    request: Request,
    response: Response,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> Response:
    user = await session.get(User, principal.id, with_for_update=True)
    if user is None:
        raise NotFoundError("Not found.")
    if not verify_password(user.password_hash, body.current_password):
        raise InvalidCredentialsError("Current password is incorrect.")
    _password_ok(body.new_password, user.email, settings)
    user.password_hash = hash_password(body.new_password)
    await accounts.revoke_all_sessions(session, user, "password_changed")
    await accounts.start_session(
        session,
        response,
        settings,
        user,
        user_agent=request.headers.get("user-agent"),
        ip=client_ip(request),
    )
    await audit.record(
        session,
        action="auth.password_changed",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        actor_role=user.role,
    )
    await session.commit()
    response.status_code = 204
    return response


# --- invitations ----------------------------------------------------------------------------


@router.get("/invitations/{token}")
async def invitation_info(
    token: str, session: AsyncSession = Depends(get_session)
) -> dict[str, object]:
    found = await tokens.find_valid(session, token, AuthTokenPurpose.INVITATION)
    user = await session.get(User, found.user_id) if found else None
    if user is None or user.status is not UserStatus.INVITED:
        raise NotFoundError("This invitation is invalid or has expired.", code="invalid_token")
    return {
        "email": user.email,
        "full_name": user.full_name,
        "role": user.role.value,
        "requires_dob": user.role is UserRole.STUDENT,
    }


@router.post(
    "/accept-invitation", response_model=MeOut, dependencies=[Depends(require_allowed_origin)]
)
async def accept_invitation(
    body: AcceptInvitationIn,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> MeOut:
    found = await tokens.find_valid(session, body.token, AuthTokenPurpose.INVITATION, lock=True)
    user = await session.get(User, found.user_id, with_for_update=True) if found else None
    if found is None or user is None or user.status is not UserStatus.INVITED:
        raise NotFoundError("This invitation is invalid or has expired.", code="invalid_token")
    _password_ok(body.password, user.email, settings)
    _consents_ok(body.consents)
    now = datetime.now(UTC)
    minor = False
    if user.role is UserRole.STUDENT:
        if body.date_of_birth is None:
            raise ValidationFailedError(
                "Date of birth is required.",
                errors=[{"field": "date_of_birth", "message": "Required."}],
            )
        category = await _age_category(session, body.date_of_birth)
        _guardian_required(category, body.guardian, user.email)
        minor = category is AgeCategory.MINOR
        if await session.get(StudentProfile, user.id) is None:
            session.add(StudentProfile(user_id=user.id, date_of_birth=body.date_of_birth))
            await session.flush()
    found.used_at = now
    user.password_hash = hash_password(body.password)
    user.email_verified_at = now
    await _record_consents(session, user.id, body.consents, client_ip(request))
    if minor and body.guardian is not None:
        consent = await _create_guardian_request(session, user.id, body.guardian)
        await session.flush()
        user.status = UserStatus.PENDING_GUARDIAN_CONSENT
        jobs.enqueue(
            session,
            "send_email",
            {"template": "guardian_consent_request", "consent_id": str(consent.id)},
            dedupe_key=f"guardian:{consent.id}",
        )
    else:
        user.status = UserStatus.ACTIVE
    await accounts.start_session(
        session,
        response,
        settings,
        user,
        user_agent=request.headers.get("user-agent"),
        ip=client_ip(request),
    )
    await audit.record(
        session,
        action="user.invitation_accepted",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        actor_role=user.role,
        ip_address=client_ip(request),
    )
    me = await accounts.build_me(session, user, settings)
    await session.commit()
    return me
