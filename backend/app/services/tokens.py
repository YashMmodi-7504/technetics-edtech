"""One-time auth tokens (email verification, password reset, invitation). Only hashes are stored."""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import generate_token, hash_token
from app.models import AuthToken
from app.models.enums import AuthTokenPurpose

TOKEN_TTL: dict[AuthTokenPurpose, timedelta] = {
    AuthTokenPurpose.EMAIL_VERIFICATION: timedelta(hours=24),
    AuthTokenPurpose.PASSWORD_RESET: timedelta(hours=1),
    AuthTokenPurpose.INVITATION: timedelta(days=7),
}


async def issue(session: AsyncSession, user_id: uuid.UUID, purpose: AuthTokenPurpose) -> str:
    """Invalidate earlier unused tokens of the same purpose and issue a new one."""
    now = datetime.now(UTC)
    await session.execute(
        update(AuthToken)
        .where(
            AuthToken.user_id == user_id, AuthToken.purpose == purpose, AuthToken.used_at.is_(None)
        )
        .values(used_at=now)
    )
    token = generate_token()
    session.add(
        AuthToken(
            user_id=user_id,
            purpose=purpose,
            token_hash=hash_token(token),
            expires_at=now + TOKEN_TTL[purpose],
        )
    )
    return token


async def find_valid(
    session: AsyncSession, token: str, purpose: AuthTokenPurpose, *, lock: bool = False
) -> AuthToken | None:
    stmt = select(AuthToken).where(
        AuthToken.token_hash == hash_token(token),
        AuthToken.purpose == purpose,
        AuthToken.used_at.is_(None),
        AuthToken.expires_at > datetime.now(UTC),
    )
    if lock:
        stmt = stmt.with_for_update()
    return (await session.execute(stmt)).scalar_one_or_none()


async def find_any(
    session: AsyncSession, token: str, purpose: AuthTokenPurpose
) -> AuthToken | None:
    """The token row whatever its state, so a failed use can say why (only its holder can ask)."""
    stmt = select(AuthToken).where(
        AuthToken.token_hash == hash_token(token), AuthToken.purpose == purpose
    )
    return (await session.execute(stmt)).scalar_one_or_none()
