"""Current-user endpoints: /me, sessions (contract doc 16 §2)."""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Principal, get_principal, get_session, get_settings_dep, require_csrf
from app.core.config import Settings
from app.core.errors import NotFoundError
from app.models import AuthSession, User
from app.schemas.auth import MeOut, SessionOut
from app.services import accounts, audit

# Authentication first, then CSRF: an anonymous caller gets 401 (sign in), not a CSRF error.
router = APIRouter(
    prefix="/me", tags=["me"], dependencies=[Depends(get_principal), Depends(require_csrf)]
)


@router.get("", response_model=MeOut)
async def me(
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> MeOut:
    user = await session.get(User, principal.id)
    if user is None:
        raise NotFoundError("Not found.")
    return await accounts.build_me(session, user, settings)


@router.get("/sessions")
async def list_sessions(
    principal: Principal = Depends(get_principal), session: AsyncSession = Depends(get_session)
) -> dict[str, list[SessionOut]]:
    rows = (
        await session.execute(
            select(AuthSession)
            .where(
                AuthSession.user_id == principal.id,
                AuthSession.revoked_at.is_(None),
                AuthSession.expires_at > datetime.now(UTC),
            )
            .order_by(AuthSession.created_at.desc())
        )
    ).scalars()
    return {
        "items": [
            SessionOut(
                id=s.id,
                user_agent=s.user_agent,
                created_at=s.created_at,
                current=s.id == principal.session_id,
            )
            for s in rows
        ]
    }


@router.delete("/sessions/{session_id}", status_code=204)
async def revoke_session(
    session_id: uuid.UUID,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_session),
) -> Response:
    target = await session.get(AuthSession, session_id)
    if target is None or target.user_id != principal.id:
        raise NotFoundError("Session not found.")
    if target.revoked_at is None:
        target.revoked_at = datetime.now(UTC)
        target.revoke_reason = "revoked_by_user"
        await audit.record(
            session,
            action="auth.session_revoked",
            entity_type="auth_session",
            entity_id=target.id,
            actor_id=principal.id,
            actor_role=principal.role,
        )
        await session.commit()
    return Response(status_code=204)
