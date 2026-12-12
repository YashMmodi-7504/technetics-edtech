"""Phase 2 recurring periods (app/engines/periods.py): days, Monday weeks, calendar quarters,
India-time boundaries, activity windows, missed and late completions."""

from datetime import UTC, date, datetime

import pytest

from app.engines.periods import (
    Cadence,
    State,
    Window,
    expected_periods,
    india_date,
    is_aligned,
    label,
    next_period,
    pct,
    period_end,
    period_start,
    period_state,
    periods_between,
    previous_period,
)

D, W, Q = Cadence.DAILY, Cadence.WEEKLY, Cadence.QUARTERLY


@pytest.mark.parametrize(
    ("d", "week", "quarter"),
    [
        (date(2026, 11, 26), date(2026, 11, 23), date(2026, 10, 1)),  # Thursday, Q4
        (date(2026, 11, 23), date(2026, 11, 23), date(2026, 10, 1)),  # Monday
        (date(2026, 11, 29), date(2026, 11, 23), date(2026, 10, 1)),  # Sunday ends the week
        (date(2027, 1, 1), date(2026, 12, 28), date(2027, 1, 1)),  # week spans the new year
        (date(2026, 3, 31), date(2026, 3, 30), date(2026, 1, 1)),  # last day of Q1
        (date(2026, 4, 1), date(2026, 3, 30), date(2026, 4, 1)),  # first day of Q2
        (date(2026, 9, 30), date(2026, 9, 28), date(2026, 7, 1)),  # Q3
    ],
)
def test_period_starts(d: date, week: date, quarter: date) -> None:
    assert period_start(D, d) == d
    assert period_start(W, d) == week
    assert period_start(Q, d) == quarter


def test_calendar_quarters() -> None:
    starts = periods_between(Q, date(2026, 1, 15), date(2026, 12, 31))
    assert starts == [date(2026, 1, 1), date(2026, 4, 1), date(2026, 7, 1), date(2026, 10, 1)]
    assert [label(Q, s) for s in starts] == [
        "Q1 2026 (Jan-Mar)", "Q2 2026 (Apr-Jun)", "Q3 2026 (Jul-Sep)", "Q4 2026 (Oct-Dec)",
    ]  # fmt: skip
    assert period_end(Q, date(2026, 10, 1)) == date(2026, 12, 31)
    assert next_period(Q, date(2026, 10, 1)) == date(2027, 1, 1)
    assert previous_period(Q, date(2026, 1, 1)) == date(2025, 10, 1)


def test_alignment() -> None:
    assert is_aligned(W, date(2026, 11, 23)) and not is_aligned(W, date(2026, 11, 24))
    assert is_aligned(Q, date(2026, 7, 1)) and not is_aligned(Q, date(2026, 8, 1))
    assert is_aligned(D, date(2026, 11, 24))


def test_india_time_boundaries() -> None:
    # 18:29 UTC = 23:59 IST (same day); 18:30 UTC = 00:00 IST next day.
    assert india_date(datetime(2026, 11, 26, 18, 29, tzinfo=UTC)) == date(2026, 11, 26)
    assert india_date(datetime(2026, 11, 26, 18, 30, tzinfo=UTC)) == date(2026, 11, 27)
    # Sunday 23:59 IST is still the old week; Monday 00:00 IST starts the next.
    sunday_late = india_date(datetime(2026, 11, 29, 18, 29, tzinfo=UTC))
    monday = india_date(datetime(2026, 11, 29, 18, 30, tzinfo=UTC))
    assert period_start(W, sunday_late) == date(2026, 11, 23)
    assert period_start(W, monday) == date(2026, 11, 30)
    # 31 Mar 23:59 IST is Q1; 1 Apr 00:00 IST is Q2.
    assert period_start(Q, india_date(datetime(2026, 3, 31, 18, 29, tzinfo=UTC))).month == 1
    assert period_start(Q, india_date(datetime(2026, 3, 31, 18, 30, tzinfo=UTC))).month == 4


def test_plan_worked_example() -> None:
    """Doc §5.3: daily task created Mon 24 Nov, ticked 24 and 26, archived 28 Nov unticked."""
    done = {date(2026, 11, 24), date(2026, 11, 26)}
    windows = [Window(date(2026, 11, 24), closed_on=date(2026, 11, 28))]
    expected = expected_periods(D, windows, done, current=date(2026, 12, 1))
    assert expected == [date(2026, 11, d) for d in (24, 25, 26, 27)]
    states = {
        p: period_state(D, p, p if p in done else None, current=date(2026, 12, 1)) for p in expected
    }
    assert [states[p] for p in expected] == [State.DONE, State.MISSED, State.DONE, State.MISSED]
    assert pct(2, 4) == 50.0


def test_archive_period_counts_only_when_completed() -> None:
    windows = [Window(date(2026, 11, 24), closed_on=date(2026, 11, 26))]
    assert expected_periods(D, windows, {date(2026, 11, 26)}, date(2026, 11, 30))[-1] == date(
        2026, 11, 26
    )
    assert expected_periods(D, windows, set(), date(2026, 11, 30))[-1] == date(2026, 11, 25)


def test_restore_keeps_old_misses_and_skips_the_gap() -> None:
    windows = [
        Window(date(2026, 11, 1), closed_on=date(2026, 11, 11)),  # 1-10 Nov
        Window(date(2026, 11, 20)),  # restored 20 Nov, still active
    ]
    expected = expected_periods(D, windows, set(), current=date(2026, 11, 22))
    assert expected[:10] == [date(2026, 11, d) for d in range(1, 11)]  # history kept
    assert date(2026, 11, 15) not in expected  # archived gap not counted
    assert expected[-3:] == [date(2026, 11, 20), date(2026, 11, 21), date(2026, 11, 22)]


def test_archive_and_restore_in_the_same_period_counts_once() -> None:
    windows = [Window(date(2026, 11, 23), closed_on=date(2026, 11, 25)), Window(date(2026, 11, 23))]
    assert expected_periods(W, windows, set(), date(2026, 11, 26)) == [date(2026, 11, 23)]


def test_future_periods_are_never_expected() -> None:
    windows = [Window(date(2026, 10, 1))]
    assert expected_periods(Q, windows, set(), current=date(2026, 10, 1)) == [date(2026, 10, 1)]


@pytest.mark.parametrize(
    ("cadence", "start", "completed_on", "state"),
    [
        (D, date(2026, 11, 24), date(2026, 11, 24), State.DONE),
        (D, date(2026, 11, 24), date(2026, 11, 25), State.DONE_LATE),
        (W, date(2026, 11, 23), date(2026, 11, 29), State.DONE),  # Sunday is still on time
        (W, date(2026, 11, 23), date(2026, 11, 30), State.DONE_LATE),
        (Q, date(2026, 10, 1), date(2026, 12, 31), State.DONE),
        (Q, date(2026, 10, 1), date(2027, 1, 1), State.DONE_LATE),
        (D, date(2026, 11, 26), None, State.PENDING),  # current period
        (D, date(2026, 11, 25), None, State.MISSED),
    ],
)
def test_period_states(
    cadence: Cadence, start: date, completed_on: date | None, state: State
) -> None:
    assert period_state(cadence, start, completed_on, current=date(2026, 11, 26)) == state


def test_percentages_never_invent_values() -> None:
    assert pct(0, 0) is None
    assert pct(3, 4) == 75.0
