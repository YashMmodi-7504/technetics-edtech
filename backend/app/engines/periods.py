"""Calendar periods for Phase 2 recurring tasks (doc phase-2-implementation-plan.md §4-5).

Pure functions, no I/O. Dates are calendar dates in India time (`Asia/Kolkata`); callers convert
timestamps with `india_date()`.

- daily: one calendar day; period start = the date
- weekly: Monday-Sunday; period start = the Monday
- quarterly: calendar quarters Q1 Jan-Mar, Q2 Apr-Jun, Q3 Jul-Sep, Q4 Oct-Dec; start = day 1
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from enum import StrEnum
from zoneinfo import ZoneInfo

INDIA_TZ = ZoneInfo("Asia/Kolkata")


class Cadence(StrEnum):
    DAILY = "daily"
    WEEKLY = "weekly"
    QUARTERLY = "quarterly"


# Bounded history ranges per request (number of periods).
MAX_RANGE = {Cadence.DAILY: 92, Cadence.WEEKLY: 53, Cadence.QUARTERLY: 12}


def india_date(ts: datetime) -> date:
    return ts.astimezone(INDIA_TZ).date()


def period_start(cadence: Cadence, d: date) -> date:
    if cadence is Cadence.DAILY:
        return d
    if cadence is Cadence.WEEKLY:
        return d - timedelta(days=d.weekday())
    return date(d.year, 3 * ((d.month - 1) // 3) + 1, 1)


def is_aligned(cadence: Cadence, d: date) -> bool:
    return period_start(cadence, d) == d


def next_period(cadence: Cadence, start: date) -> date:
    if cadence is Cadence.DAILY:
        return start + timedelta(days=1)
    if cadence is Cadence.WEEKLY:
        return start + timedelta(days=7)
    month = start.month + 3
    return date(start.year + (month > 12), (month - 1) % 12 + 1, 1)


def previous_period(cadence: Cadence, start: date) -> date:
    if cadence is Cadence.DAILY:
        return start - timedelta(days=1)
    if cadence is Cadence.WEEKLY:
        return start - timedelta(days=7)
    month = start.month - 3
    return date(start.year - (month < 1), (month - 1) % 12 + 1, 1)


def period_end(cadence: Cadence, start: date) -> date:
    """Last calendar day of the period."""
    return next_period(cadence, start) - timedelta(days=1)


def periods_between(cadence: Cadence, first: date, last: date) -> list[date]:
    """Period starts from `first`'s period to `last`'s period, inclusive."""
    out: list[date] = []
    p, end = period_start(cadence, first), period_start(cadence, last)
    while p <= end:
        out.append(p)
        p = next_period(cadence, p)
    return out


def label(cadence: Cadence, start: date) -> str:
    if cadence is Cadence.DAILY:
        return start.strftime("%a %d %b %Y")
    if cadence is Cadence.WEEKLY:
        return f"Week of {start.strftime('%d %b %Y')}"
    q = (start.month - 1) // 3 + 1
    months = ("Jan-Mar", "Apr-Jun", "Jul-Sep", "Oct-Dec")[q - 1]
    return f"Q{q} {start.year} ({months})"


@dataclass(frozen=True, slots=True)
class Window:
    """A stretch during which a task recurs: from period `starts_on` until it was archived
    (`closed_on` = the India date of archiving; None while active)."""

    starts_on: date
    closed_on: date | None = None


def expected_periods(
    cadence: Cadence, windows: Iterable[Window], completed: set[date], current: date
) -> list[date]:
    """Periods (up to and including `current`) in which a task was expected.

    A window covers its periods from `starts_on`; a closed window stops before the period in
    which the task was archived, and that archive period counts only if the task was completed
    in it (archiving never creates a "missed" entry). Overlapping windows count once.
    """
    expected: set[date] = set()
    for w in windows:
        if w.closed_on is None:
            last_included = current
        else:
            archive_period = period_start(cadence, w.closed_on)
            if archive_period in completed:
                expected.add(archive_period)
            last_included = previous_period(cadence, archive_period)
        if last_included > current:
            last_included = current
        if last_included >= w.starts_on:
            expected.update(periods_between(cadence, w.starts_on, last_included))
    return sorted(expected)


class State(StrEnum):
    DONE = "done"
    DONE_LATE = "done_late"
    MISSED = "missed"
    PENDING = "pending"  # the current period, not done yet


def period_state(cadence: Cadence, start: date, completed_on: date | None, current: date) -> State:
    """State of an expected period. `completed_on` is the India date of the completion."""
    if completed_on is not None:
        return State.DONE_LATE if completed_on > period_end(cadence, start) else State.DONE
    return State.PENDING if start >= current else State.MISSED


def pct(done: int, expected: int) -> float | None:
    """Completion percentage, or None when nothing was expected (never shown as 0% or 100%)."""
    return round(100 * done / expected, 1) if expected else None
