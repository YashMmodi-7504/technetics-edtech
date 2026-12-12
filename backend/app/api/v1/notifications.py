"""In-app notifications for the signed-in user (any role; students in practice).

Ownership is enforced in every query (`user_id = principal.id`): another user's notification
is indistinguishable from a missing one (404). State changes need the CSRF header (router
dependency). Notifications are written by app/services/notifications.py, never by this API.
"""

import uuid
from datetime import UTC, datetime
from enum import StrEnum
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select, tuple_, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Principal, get_principal, get_session, require_csrf
from app.core.errors import NotFoundError
from app.models import Notification

router = APIRouter(
    prefix="/notifications",
    tags=["notifications"],
    # Authentication first, then CSRF: an anonymous caller gets 401, not a CSRF error.
    dependencies=[Depends(get_principal), Depends(require_csrf)],
)

PAGE_MAX = 50


class ReadFilter(StrEnum):
    ALL = "all"
    UNREAD = "unread"
    READ = "read"


def _out(n: Notification) -> dict[str, Any]:
    data = n.data or {}
    return {
        "id": n.id,
        "type": n.type,
        "title": n.title,
        "body": n.body,
        "link_path": n.link_path,
        "phase": data.get("phase"),
        "created_at": n.created_at,
        "read_at": n.read_at,
        "read": n.read_at is not None,
    }


async def _unread_count(session: AsyncSession, user_id: uuid.UUID) -> int:
    return int(
        await session.scalar(
            select(func.count())
            .select_from(Notification)
            .where(Notification.user_id == user_id, Notification.read_at.is_(None))
        )
        or 0
    )


@router.get("")
async def list_notifications(
    status: ReadFilter = Query(ReadFilter.ALL),
    before: uuid.UUID | None = Query(None, description="Cursor: id of the last item shown."),
    limit: int = Query(20, ge=1, le=PAGE_MAX),
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    """Newest first, keyset-paginated on (created_at, id)."""
    q = select(Notification).where(Notification.user_id == principal.id)
    if status is ReadFilter.UNREAD:
        q = q.where(Notification.read_at.is_(None))
    elif status is ReadFilter.READ:
        q = q.where(Notification.read_at.is_not(None))
    if before is not None:
        cursor = (
            await session.execute(
                select(Notification.created_at, Notification.id).where(
                    Notification.id == before, Notification.user_id == principal.id
                )
            )
        ).first()
        if cursor is None:
            raise NotFoundError("Notification not found.")
        q = q.where(tuple_(Notification.created_at, Notification.id) < tuple_(cursor[0], cursor[1]))
    rows = list(
        (
            await session.execute(
                q.order_by(Notification.created_at.desc(), Notification.id.desc()).limit(limit + 1)
            )
        ).scalars()
    )
    more = len(rows) > limit
    rows = rows[:limit]
    return {
        "items": [_out(n) for n in rows],
        "unread_count": await _unread_count(session, principal.id),
        "next_cursor": rows[-1].id if more and rows else None,
    }


@router.get("/unread-count")
async def unread_count(
    principal: Principal = Depends(get_principal), session: AsyncSession = Depends(get_session)
) -> dict[str, int]:
    return {"unread_count": await _unread_count(session, principal.id)}


@router.post("/{notification_id}/read")
async def mark_read(
    notification_id: uuid.UUID,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    """Idempotent: marking an already-read notification keeps its first read time."""
    n = (
        await session.execute(
            select(Notification)
            .where(Notification.id == notification_id, Notification.user_id == principal.id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if n is None:
        raise NotFoundError("Notification not found.")
    if n.read_at is None:
        n.read_at = datetime.now(UTC)
        await session.commit()
    return {"notification": _out(n), "unread_count": await _unread_count(session, principal.id)}


@router.post("/read-all")
async def mark_all_read(
    principal: Principal = Depends(get_principal), session: AsyncSession = Depends(get_session)
) -> dict[str, int]:
    result = await session.execute(
        update(Notification)
        .where(Notification.user_id == principal.id, Notification.read_at.is_(None))
        .values(read_at=datetime.now(UTC))
    )
    await session.commit()
    return {"updated": int(getattr(result, "rowcount", 0) or 0), "unread_count": 0}
