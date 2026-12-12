"""Mentor review-queue counters. Submission-backed queues register here once Phase 2+ exist."""

import uuid
from collections.abc import Awaitable, Callable

from sqlalchemy.ext.asyncio import AsyncSession

Counter = Callable[[AsyncSession, list[uuid.UUID]], Awaitable[int]]
_counters: list[Counter] = []


def register_counter(fn: Counter) -> None:
    if fn not in _counters:
        _counters.append(fn)


async def pending_review_count(session: AsyncSession, student_ids: list[uuid.UUID]) -> int:
    if not student_ids:
        return 0
    return sum([await fn(session, student_ids) for fn in _counters])
