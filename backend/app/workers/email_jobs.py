"""Email job handlers.

Tokens are generated here, at send time, so their plaintext never touches the database.
"""

import hashlib
import uuid
from datetime import UTC, datetime
from typing import Any

import structlog
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.security import generate_token, hash_token
from app.integrations.email import EmailSender, OutgoingEmail
from app.models import EmailDelivery, GuardianConsent, User
from app.models.enums import AuthTokenPurpose, EmailStatus, GuardianConsentStatus
from app.services import tokens

log = structlog.get_logger("worker")


class PermanentJobError(Exception):
    """Job cannot succeed by retrying (e.g. the target no longer exists)."""


def recipient_hash(email: str) -> str:
    return hashlib.sha256(email.strip().lower().encode()).hexdigest()


async def _user(session: AsyncSession, user_id: str) -> User:
    user = await session.get(User, uuid.UUID(user_id))
    if user is None or user.deleted_at is not None:
        raise PermanentJobError("user not found")
    return user


def _link(settings: Settings, path: str, token: str) -> str:
    """Link for pages that read `?token=` (reset password, accept invitation)."""
    return f"{settings.public_app_url.rstrip('/')}{path}?token={token}"


def _guardian_link(settings: Settings, token: str) -> str:
    """The guardian consent page is `/guardian-consent/{token}` (doc 16 §2); there is no
    `/guardian-consent?token=` page, so the query form led guardians to a 404."""
    return f"{settings.public_app_url.rstrip('/')}/guardian-consent/{token}"


async def _deliver(
    session: AsyncSession,
    sender: EmailSender,
    *,
    job_id: uuid.UUID,
    template: str,
    to: str,
    subject: str,
    body: str,
    user_id: uuid.UUID | None,
) -> None:
    provider_id = await sender.send(OutgoingEmail(to=to, subject=subject, body=body))
    session.add(
        EmailDelivery(
            user_id=user_id,
            template=template,
            recipient_hash=recipient_hash(to),
            provider=sender.provider_name,
            provider_message_id=provider_id,
            status=EmailStatus.SENT,
            job_id=job_id,
            sent_at=datetime.now(UTC),
        )
    )


async def handle(
    session: AsyncSession,
    sender: EmailSender,
    settings: Settings,
    job_id: uuid.UUID,
    payload: dict[str, Any],
) -> None:
    template = payload.get("template")
    if template == "verify_email":
        # Email verification was removed (registration no longer sends a link). A job queued
        # before that change completes without sending anything.
        log.info("verify_email_job_skipped", job_id=str(job_id))
        return
    if template == "password_reset":
        user = await _user(session, payload["user_id"])
        token = await tokens.issue(session, user.id, AuthTokenPurpose.PASSWORD_RESET)
        body = (
            f"Hello {user.full_name},\n\nUse this link to set a new password:\n"
            f"{_link(settings, '/reset-password', token)}\n\nThe link expires in 1 hour. "
            "If you did not ask for this, you can ignore this email."
        )
        await _deliver(
            session,
            sender,
            job_id=job_id,
            template=template,
            to=user.email,
            subject="Reset your password",
            body=body,
            user_id=user.id,
        )
    elif template == "invitation":
        user = await _user(session, payload["user_id"])
        token = await tokens.issue(session, user.id, AuthTokenPurpose.INVITATION)
        body = (
            f"Hello {user.full_name},\n\nYou have been invited to the Technetics career "
            f"platform. Set your password here:\n{_link(settings, '/accept-invitation', token)}\n\n"
            "This invitation expires in 7 days."
        )
        await _deliver(
            session,
            sender,
            job_id=job_id,
            template=template,
            to=user.email,
            subject="You're invited to Technetics",
            body=body,
            user_id=user.id,
        )
    elif template in ("guardian_consent_request", "guardian_consent_confirmation"):
        consent = await session.get(
            GuardianConsent, uuid.UUID(payload["consent_id"]), with_for_update=True
        )
        if consent is None:
            raise PermanentJobError("consent not found")
        student = await _user(session, str(consent.student_id))
        token = generate_token()
        if template == "guardian_consent_request":
            if consent.status is not GuardianConsentStatus.REQUESTED:
                return  # already decided; nothing to send
            consent.token_hash = hash_token(token)
            subject = "Consent needed for your child's Technetics account"
            body = (
                f"Hello,\n\n{student.full_name.split()[0]} has registered on the Technetics "
                "career platform and is under 18, so your consent is needed before they can use "
                f"it. Review what we process and decide here:\n"
                f"{_guardian_link(settings, token)}\n\nThe link expires on "
                f"{consent.expires_at:%d %b %Y}."
            )
        else:
            if consent.status is not GuardianConsentStatus.GRANTED:
                return
            consent.revocation_token_hash = hash_token(token)
            subject = "Your consent has been recorded"
            body = (
                "Hello,\n\nThank you. Your consent has been recorded. You can withdraw it at any "
                f"time using this link:\n{_guardian_link(settings, token)}\n\n"
                "Keep this email: the link is your way to withdraw consent."
            )
        await _deliver(
            session,
            sender,
            job_id=job_id,
            template=template,
            to=consent.guardian_email,
            subject=subject,
            body=body,
            user_id=student.id,
        )
    else:
        raise PermanentJobError(f"unknown email template {template!r}")


async def latest_delivery(session: AsyncSession, user_id: uuid.UUID) -> EmailDelivery | None:
    stmt = (
        select(EmailDelivery)
        .where(EmailDelivery.user_id == user_id)
        .order_by(EmailDelivery.created_at.desc())
        .limit(1)
    )
    return (await session.execute(stmt)).scalar_one_or_none()
