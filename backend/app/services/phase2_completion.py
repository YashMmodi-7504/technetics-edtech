"""Phase 2 completion criteria (migration 0014): a student-driven, server-evaluated definition.

Phase 2 completes when the student's own *active* simulation project shows real execution:

1. an active project (archived projects never qualify);
2. at least 3 milestones in it;
3. at least 5 active (not archived) tasks in it;
4-6. a valid completed period for at least one daily, one weekly and one quarterly task;
7. at least 3 valid completed periods in total, counted once per distinct (cadence, period);
8. at least 1 evidence file (not removed) linked to a task that has a valid completed period.

A completion record is *valid* when it belongs to an active task of the active project, its
period is aligned to the task's cadence, it is not in the future (Asia/Kolkata calendar) and it
lies inside the task's active windows: the same rule the tick endpoint enforces
(`app/api/v1/phase2.py::_validate_period`). Ownership is enforced by scoping every query to the
student and the enrolment's active project (the schema's composite foreign keys also refuse
cross-student references), so data that fails these rules simply does not count (criterion 9).

Evaluation is read-only and deterministic for a given database state and date.
"""

import uuid
from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.eligibility import today_in_india
from app.engines.periods import Cadence, Window, expected_periods, india_date, period_start
from app.models.phase2 import (
    Phase2Evidence,
    Phase2Milestone,
    Phase2Project,
    Phase2Task,
    Phase2TaskCompletion,
    Phase2TaskWindow,
    ProjectStatus,
)


@dataclass(frozen=True)
class Criterion:
    code: str  # phase_requirements.code
    evaluator: str  # phase_requirements.evaluator
    title: str
    target: int
    hint: str  # shown while the criterion is not met


# The order and wording used by migration 0014 and the Phase 2 Progress page.
CRITERIA: tuple[Criterion, ...] = (
    Criterion("p2_active_project", "phase2_active_project", "Active simulation project", 1,
              "Set up your industry simulation project (archived projects do not count)."),
    Criterion("p2_milestones", "phase2_milestones", "Milestones in your active project", 3,
              "Add milestones to your active project on the Project tab."),
    Criterion("p2_active_tasks", "phase2_active_tasks", "Active tasks in your active project", 5,
              "Add daily, weekly or quarterly tasks (archived tasks do not count)."),
    Criterion("p2_daily_completion", "phase2_daily_completion", "Daily task completed", 1,
              "Tick a daily task as done for a day (today or a past day it was active)."),
    Criterion("p2_weekly_completion", "phase2_weekly_completion", "Weekly task completed", 1,
              "Tick a weekly task as done for a week."),
    Criterion("p2_quarterly_completion", "phase2_quarterly_completion",
              "Quarterly task completed", 1, "Tick a quarterly task as done for a quarter."),
    Criterion("p2_completed_periods", "phase2_completed_periods",
              "Completed task periods (distinct)", 3,
              "Complete tasks in different periods: several tasks done on the same day count "
              "once."),
    Criterion("p2_evidence_on_completed_task", "phase2_evidence_on_completed_task",
              "Evidence linked to a completed task", 1,
              "Upload evidence on the Evidence tab and link it to a task you have completed."),
)  # fmt: skip
BY_EVALUATOR = {c.evaluator: c for c in CRITERIA}


@dataclass(frozen=True)
class Phase2Facts:
    project_id: uuid.UUID | None = None
    milestones: int = 0
    active_tasks: int = 0
    done_by_cadence: dict[Cadence, int] = field(default_factory=dict)
    distinct_periods: int = 0
    evidence_on_completed_task: int = 0

    def current(self, evaluator: str) -> int:
        return {
            "phase2_active_project": 1 if self.project_id else 0,
            "phase2_milestones": self.milestones,
            "phase2_active_tasks": self.active_tasks,
            "phase2_daily_completion": self.done_by_cadence.get(Cadence.DAILY, 0),
            "phase2_weekly_completion": self.done_by_cadence.get(Cadence.WEEKLY, 0),
            "phase2_quarterly_completion": self.done_by_cadence.get(Cadence.QUARTERLY, 0),
            "phase2_completed_periods": self.distinct_periods,
            "phase2_evidence_on_completed_task": self.evidence_on_completed_task,
        }[evaluator]


async def load_facts(
    session: AsyncSession, enrolment_id: uuid.UUID, today: date | None = None
) -> Phase2Facts:
    """Read the active project's state in a fixed number of queries (no per-task queries)."""
    today = today or today_in_india()
    project = (
        await session.execute(
            select(Phase2Project.id, Phase2Project.student_id).where(
                Phase2Project.enrolment_id == enrolment_id,
                Phase2Project.status == ProjectStatus.ACTIVE,
            )
        )
    ).first()
    if project is None:
        return Phase2Facts()
    project_id, student_id = project

    milestones = await session.scalar(
        select(func.count())
        .select_from(Phase2Milestone)
        .where(Phase2Milestone.project_id == project_id, Phase2Milestone.student_id == student_id)
    )
    tasks = list(
        (
            await session.execute(
                select(Phase2Task.id, Phase2Task.cadence).where(
                    Phase2Task.project_id == project_id,
                    Phase2Task.student_id == student_id,
                    Phase2Task.archived_at.is_(None),
                )
            )
        ).all()
    )
    cadence_of = {tid: Cadence(c) for tid, c in tasks}
    windows: dict[uuid.UUID, list[Window]] = {tid: [] for tid in cadence_of}
    completed: dict[uuid.UUID, set[date]] = {tid: set() for tid in cadence_of}
    if cadence_of:
        ids = list(cadence_of)
        for tid, starts_on, closed_at in (
            await session.execute(
                select(
                    Phase2TaskWindow.task_id, Phase2TaskWindow.starts_on, Phase2TaskWindow.closed_at
                ).where(
                    Phase2TaskWindow.task_id.in_(ids), Phase2TaskWindow.student_id == student_id
                )
            )
        ).all():
            windows[tid].append(Window(starts_on, india_date(closed_at) if closed_at else None))
        for tid, p in (
            await session.execute(
                select(Phase2TaskCompletion.task_id, Phase2TaskCompletion.period_start).where(
                    Phase2TaskCompletion.task_id.in_(ids),
                    Phase2TaskCompletion.student_id == student_id,
                )
            )
        ).all():
            completed[tid].add(p)

    valid_periods: set[tuple[Cadence, date]] = set()
    tasks_with_valid_completion: set[uuid.UUID] = set()
    for tid, cadence in cadence_of.items():
        current = period_start(cadence, today)
        expected = set(expected_periods(cadence, windows[tid], completed[tid], current))
        valid = {p for p in completed[tid] if p <= current and p in expected}
        if valid:
            tasks_with_valid_completion.add(tid)
            valid_periods.update((cadence, p) for p in valid)

    evidence = 0
    if tasks_with_valid_completion:
        evidence = (
            await session.scalar(
                select(func.count())
                .select_from(Phase2Evidence)
                .where(
                    Phase2Evidence.project_id == project_id,
                    Phase2Evidence.student_id == student_id,
                    Phase2Evidence.deleted_at.is_(None),
                    Phase2Evidence.task_id.in_(list(tasks_with_valid_completion)),
                )
            )
        ) or 0

    return Phase2Facts(
        project_id=project_id,
        milestones=milestones or 0,
        active_tasks=len(cadence_of),
        done_by_cadence={c: sum(1 for cc, _ in valid_periods if cc is c) for c in Cadence},
        distinct_periods=len(valid_periods),
        evidence_on_completed_task=evidence,
    )


def target(evaluator: str, params: dict[str, object] | None) -> int:
    """The configured target (requirement params `min`), defaulting to the approved value."""
    value = (params or {}).get("min")
    return value if isinstance(value, int) and value > 0 else BY_EVALUATOR[evaluator].target


__all__ = ["BY_EVALUATOR", "CRITERIA", "Criterion", "Phase2Facts", "load_facts", "target"]
