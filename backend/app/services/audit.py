"""Audit trail writer. Always called inside the same transaction as the change it records."""

import uuid
from typing import Any

import structlog
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditLog
from app.models.enums import UserRole

# Keys whose values are masked in before/after snapshots (PII minimisation, doc 10).
_MASKED_KEYS = {"email", "mobile", "date_of_birth", "password", "password_hash", "guardian_email"}


def _mask(data: dict[str, Any] | None) -> dict[str, Any] | None:
    if data is None:
        return None
    return {k: ("[masked]" if k in _MASKED_KEYS else v) for k, v in data.items()}


async def record(
    session: AsyncSession,
    *,
    action: str,
    entity_type: str,
    entity_id: uuid.UUID | None = None,
    actor_id: uuid.UUID | None = None,
    actor_role: UserRole | None = None,
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
    reason: str | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> None:
    request_id = structlog.contextvars.get_contextvars().get("request_id")
    session.add(
        AuditLog(
            actor_id=actor_id,
            actor_role=actor_role,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            before=_mask(before),
            after=_mask(after),
            reason=reason,
            request_id=str(request_id) if request_id else None,
            ip_address=ip_address,
            user_agent=(user_agent or "")[:300] or None,
        )
    )
