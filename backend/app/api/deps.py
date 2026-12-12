"""Request dependencies: DB session, authenticated principal, role gates, CSRF.

Every authenticated request re-validates against the database: the session must exist and be
unrevoked, the user's token_version must match, and the account must be usable. Suspension,
logout-all and password changes therefore take effect on the very next request.
"""

import ipaddress
import secrets
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError, ForbiddenError, UnauthenticatedError
from app.core.security import TokenError, TokenExpiredError, decode_access_token
from app.models import AuthSession, User
from app.models.enums import UserRole, UserStatus

ACCESS_COOKIE = "access_token"
REFRESH_COOKIE = "refresh_token"
CSRF_COOKIE = "csrf_token"
CSRF_HEADER = "x-csrf-token"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


class ServiceUnavailableError(AppError):
    status_code, code, title = 503, "service_unavailable", "Service unavailable"


def get_settings_dep(request: Request) -> Settings:
    return request.app.state.settings  # type: ignore[no-any-return]


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    """A session per request. Endpoints commit explicitly; anything uncommitted is rolled back."""
    factory = request.app.state.db_sessionmaker
    if factory is None:
        raise ServiceUnavailableError("Database is not configured.")
    async with factory() as session:
        try:
            yield session
        finally:
            await session.rollback()


@dataclass(frozen=True, slots=True)
class Principal:
    id: uuid.UUID
    role: UserRole
    status: UserStatus
    session_id: uuid.UUID
    email: str
    full_name: str

    @property
    def is_staff_admin(self) -> bool:
        return self.role in (UserRole.ADMIN, UserRole.SUPER_ADMIN)


BLOCKED_STATUSES = {UserStatus.SUSPENDED, UserStatus.DEACTIVATED, UserStatus.PENDING_VERIFICATION}


async def get_principal(
    request: Request,
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> Principal:
    token = request.cookies.get(ACCESS_COOKIE)
    if not token:
        raise UnauthenticatedError("Please sign in.")
    try:
        claims = decode_access_token(settings, token)
    except TokenExpiredError as exc:
        raise UnauthenticatedError("Session expired.", code="token_expired") from exc
    except TokenError as exc:
        raise UnauthenticatedError("Please sign in.") from exc

    row = (
        await session.execute(
            select(User)
            .join(AuthSession, AuthSession.user_id == User.id)
            .where(
                User.id == claims.user_id,
                AuthSession.id == claims.session_id,
                AuthSession.revoked_at.is_(None),
                AuthSession.expires_at > datetime.now(UTC),
            )
        )
    ).scalar_one_or_none()
    if (
        row is None
        or row.deleted_at is not None
        or row.token_version != claims.token_version
        or row.role.value != claims.role
        or row.status in BLOCKED_STATUSES
    ):
        raise UnauthenticatedError("Please sign in.")
    return Principal(row.id, row.role, row.status, claims.session_id, row.email, row.full_name)


def require_roles(*roles: UserRole) -> Callable[..., Awaitable[Principal]]:
    """Router-level gate: fails closed for any role not listed."""
    allowed = set(roles)

    async def dependency(principal: Principal = Depends(get_principal)) -> Principal:
        if principal.role not in allowed:
            raise ForbiddenError("You do not have access to this area.")
        return principal

    return dependency


async def require_csrf(request: Request) -> None:
    """Double-submit check on state-changing requests from authenticated users."""
    if request.method in SAFE_METHODS:
        return
    cookie = request.cookies.get(CSRF_COOKIE, "")
    header = request.headers.get(CSRF_HEADER, "")
    if not cookie or not header or not secrets.compare_digest(cookie, header):
        raise ForbiddenError("Missing or invalid CSRF token.", code="csrf_failed")


async def require_allowed_origin(
    request: Request, settings: Settings = Depends(get_settings_dep)
) -> None:
    """For public (cookie-less) POSTs: reject cross-site browser requests by Origin."""
    origin = request.headers.get("origin")
    if origin is not None and origin not in settings.allowed_origins:
        raise ForbiddenError("Cross-origin request rejected.", code="origin_rejected")


def client_ip(request: Request) -> str | None:
    """The peer IP if it is a valid address (stored in `inet` columns); otherwise None."""
    host = request.client.host if request.client else None
    if not host:
        return None
    try:
        return str(ipaddress.ip_address(host))
    except ValueError:
        return None
