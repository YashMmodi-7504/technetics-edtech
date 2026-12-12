"""Phase 2 — Process Management (doc phase-2-implementation-plan.md §7).

A student-defined industry simulation project: milestones, recurring daily/weekly/quarterly
tasks ticked once per period, evidence files and progress.

Integrity rules enforced here:
- Students only ever see and change their own enrolment's data (queries are scoped and the
  database's composite foreign keys refuse cross-student references). Staff routes are read-only
  and scoped (mentors -> assigned students, admins -> all).
- Access to Phase 2 is decided only by the phase access policy (`PHASE_ACCESS_POLICY`); Phase 2
  is independent of Phase 1 completion, and nothing here changes any phase status.
- The platform never creates tasks, grades work or completes anything automatically: uploading
  evidence does not complete a task or milestone; only the student's explicit tick does.
- History is never rewritten: completions are inserted on tick and removed only by the student's
  untick of an active task; archiving tasks or projects keeps windows, completions and evidence.
"""

import asyncio
import hashlib
import uuid
from datetime import UTC, date, datetime, timedelta
from pathlib import Path, PurePath
from typing import Annotated, Any

from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    Principal,
    client_ip,
    get_session,
    get_settings_dep,
    require_csrf,
    require_roles,
)
from app.api.v1.mentor_staff import ensure_student_in_scope
from app.core.config import Settings
from app.core.eligibility import today_in_india
from app.core.errors import AppError, ConflictError, NotFoundError, ValidationFailedError
from app.engines import file_inspection
from app.engines.periods import (
    MAX_RANGE,
    Cadence,
    State,
    Window,
    expected_periods,
    india_date,
    is_aligned,
    label,
    pct,
    period_end,
    period_start,
    period_state,
    periods_between,
    previous_period,
)
from app.models import (
    Enrolment,
    Phase1RoleFinding,
    Phase1StudentRole,
    Phase2Evidence,
    Phase2Milestone,
    Phase2Project,
    Phase2Task,
    Phase2TaskCompletion,
    Phase2TaskWindow,
    StudentPhaseProgress,
    StudentProfile,
)
from app.models.enums import EnrolmentStatus, PhaseStatus, UserRole
from app.models.enums_p1 import SkillKind
from app.models.phase2 import LIST_MAX, MILESTONES_MAX, EvidenceKind, ProjectStatus
from app.services import audit, notifications, phase2_completion, phase_access, phases, storage
from app.services.consent import require_scope
from app.services.phase_view import requirements_for_display

student_only = require_roles(UserRole.STUDENT)
staff = require_roles(UserRole.MENTOR, UserRole.ADMIN, UserRole.SUPER_ADMIN)
student_router = APIRouter(
    prefix="/student/phase-2",
    tags=["phase2"],
    dependencies=[Depends(student_only), Depends(require_csrf)],
)
staff_router = APIRouter(
    prefix="/staff/students",
    tags=["phase2"],
    dependencies=[Depends(staff), Depends(require_csrf)],
)

TASKS_PER_CADENCE = 50
TREND = {Cadence.DAILY: 14, Cadence.WEEKLY: 8, Cadence.QUARTERLY: 4}
FILES_PER_UPLOAD = 10
UPLOAD_TOTAL_MAX = 100 * file_inspection.MB
UPLOADS_PER_HOUR = 60
PROJECT_QUOTA = 1024 * file_inspection.MB
INSPECT_TIMEOUT_SECONDS = 20


class NotAdmittedError(AppError):
    status_code, code, title = 409, "not_admitted", "Not admitted"


class EvidenceRejectedError(AppError):
    status_code, code, title = 422, "file_rejected", "File rejected"


# --- context and ownership --------------------------------------------------------------------


async def _enrolment(session: AsyncSession, student_id: uuid.UUID) -> Enrolment:
    enrolment = (
        await session.execute(
            select(Enrolment).where(
                Enrolment.student_id == student_id,
                Enrolment.status.in_((EnrolmentStatus.ADMITTED, EnrolmentStatus.COMPLETED)),
            )
        )
    ).scalar_one_or_none()
    if enrolment is None:
        raise NotAdmittedError("Phase 2 opens after your admission is confirmed.")
    return enrolment


async def _context(
    session: AsyncSession, principal: Principal, settings: Settings, *, write: bool = False
) -> Enrolment:
    """Admission + phase access policy (+ platform consent for writes)."""
    if write:
        profile = await session.get(StudentProfile, principal.id)
        if profile is None:
            raise NotFoundError("Student profile not found.")
        await require_scope(session, profile, "platform")
    enrolment = await _enrolment(session, principal.id)
    row = (
        await session.execute(
            select(StudentPhaseProgress).where(
                StudentPhaseProgress.enrolment_id == enrolment.id,
                StudentPhaseProgress.phase_number == 2,
            )
        )
    ).scalar_one_or_none()
    if not phase_access.can_access(settings.phase_access_policy, row):
        raise phase_access.PhaseNotAccessibleError("Phase 2 is not open yet.")
    if write and row is not None and row.status is PhaseStatus.COMPLETED:
        raise ConflictError(
            "Phase 2 is complete; your project, tasks and evidence can no longer be changed.",
            code="phase_locked",
        )
    return enrolment


async def _phase_row(session: AsyncSession, enrolment_id: uuid.UUID) -> StudentPhaseProgress | None:
    return (
        await session.execute(
            select(StudentPhaseProgress).where(
                StudentPhaseProgress.enrolment_id == enrolment_id,
                StudentPhaseProgress.phase_number == 2,
            )
        )
    ).scalar_one_or_none()


async def _project(
    session: AsyncSession, enrolment_id: uuid.UUID, project_id: uuid.UUID, *, active: bool = False
) -> Phase2Project:
    project = await session.get(Phase2Project, project_id)
    if project is None or project.enrolment_id != enrolment_id:
        raise NotFoundError("Project not found.")
    if active and project.status is not ProjectStatus.ACTIVE:
        raise ConflictError("This project is archived and read-only.", code="project_archived")
    return project


async def _milestone(
    session: AsyncSession, enrolment_id: uuid.UUID, milestone_id: uuid.UUID
) -> tuple[Phase2Milestone, Phase2Project]:
    m = await session.get(Phase2Milestone, milestone_id)
    if m is None:
        raise NotFoundError("Milestone not found.")
    project = await _project(session, enrolment_id, m.project_id, active=True)
    return m, project


async def _task(
    session: AsyncSession, enrolment_id: uuid.UUID, task_id: uuid.UUID
) -> tuple[Phase2Task, Phase2Project]:
    t = await session.get(Phase2Task, task_id)
    if t is None:
        raise NotFoundError("Task not found.")
    project = await _project(session, enrolment_id, t.project_id, active=True)
    return t, project


async def _check_links(
    session: AsyncSession,
    project_id: uuid.UUID,
    milestone_id: uuid.UUID | None,
    task_id: uuid.UUID | None = None,
) -> None:
    if milestone_id is not None:
        m = await session.get(Phase2Milestone, milestone_id)
        if m is None or m.project_id != project_id:
            raise ValidationFailedError(
                "Choose a milestone of this project.",
                errors=[{"field": "milestone_id", "message": "Unknown milestone."}],
            )
    if task_id is not None:
        t = await session.get(Phase2Task, task_id)
        if t is None or t.project_id != project_id:
            raise ValidationFailedError(
                "Choose a task of this project.",
                errors=[{"field": "task_id", "message": "Unknown task."}],
            )


# --- serialisers --------------------------------------------------------------------------------


def _project_out(p: Phase2Project) -> dict[str, Any]:
    return {
        "id": p.id,
        "status": p.status.value,
        "source_role_id": p.source_role_id,
        "target_role": p.target_role,
        "title": p.title,
        "problem_statement": p.problem_statement,
        "industry": p.industry,
        "dataset_source": p.dataset_source,
        "skills": list(p.skills or []),
        "tools": list(p.tools or []),
        "started_on": p.started_on,
        "target_end_on": p.target_end_on,
        "archived_at": p.archived_at,
        "created_at": p.created_at,
    }


def _milestone_out(m: Phase2Milestone) -> dict[str, Any]:
    return {
        "id": m.id,
        "position": m.position,
        "title": m.title,
        "description": m.description,
        "due_on": m.due_on,
        "completed": m.completed_at is not None,
        "completed_at": m.completed_at,
    }


def _evidence_out(e: Phase2Evidence) -> dict[str, Any]:
    ftype = file_inspection.TYPES.get(e.detected_type)
    return {
        "id": e.id,
        "kind": e.kind.value,
        "title": e.title,
        "description": e.description,
        "milestone_id": e.milestone_id,
        "task_id": e.task_id,
        "original_name": e.original_name,
        "file_type": e.detected_type,
        "previewable": bool(ftype and ftype.inline),
        "size_bytes": e.size_bytes,
        "created_at": e.created_at,
    }


# --- recurring-task maths ---------------------------------------------------------------------


class _TaskData:
    """A task with its windows and completions, and the derived per-period states."""

    def __init__(
        self,
        task: Phase2Task,
        windows: list[Phase2TaskWindow],
        completions: list[Phase2TaskCompletion],
        today: date,
    ) -> None:
        self.task = task
        self.cadence = Cadence(task.cadence)
        self.current = period_start(self.cadence, today)
        self.completions = {c.period_start: c for c in completions}
        self.windows = [
            Window(w.starts_on, india_date(w.closed_at) if w.closed_at else None) for w in windows
        ]
        self.expected = expected_periods(
            self.cadence, self.windows, set(self.completions), self.current
        )
        self._expected_set = set(self.expected)

    def is_expected(self, p: date) -> bool:
        return p in self._expected_set

    def state(self, p: date) -> State:
        c = self.completions.get(p)
        return period_state(
            self.cadence, p, india_date(c.completed_at) if c else None, self.current
        )

    def rate(self) -> dict[str, Any]:
        past_or_now = [p for p in self.expected if p <= self.current]
        done = sum(1 for p in past_or_now if p in self.completions)
        missed = sum(1 for p in past_or_now if self.state(p) is State.MISSED)
        return {
            "expected": len(past_or_now),
            "done": done,
            "missed": missed,
            "pct": pct(done, len(past_or_now)),
        }


async def _load_tasks(
    session: AsyncSession, project_id: uuid.UUID, cadence: Cadence | None = None
) -> list[_TaskData]:
    query = select(Phase2Task).where(Phase2Task.project_id == project_id)
    if cadence is not None:
        query = query.where(Phase2Task.cadence == cadence)
    tasks = list(
        (
            await session.execute(query.order_by(Phase2Task.position, Phase2Task.created_at))
        ).scalars()
    )
    ids = [t.id for t in tasks]
    windows: dict[uuid.UUID, list[Phase2TaskWindow]] = {i: [] for i in ids}
    comps: dict[uuid.UUID, list[Phase2TaskCompletion]] = {i: [] for i in ids}
    if ids:
        for w in (
            await session.execute(select(Phase2TaskWindow).where(Phase2TaskWindow.task_id.in_(ids)))
        ).scalars():
            windows[w.task_id].append(w)
        for c in (
            await session.execute(
                select(Phase2TaskCompletion).where(Phase2TaskCompletion.task_id.in_(ids))
            )
        ).scalars():
            comps[c.task_id].append(c)
    today = today_in_india()
    return [_TaskData(t, windows[t.id], comps[t.id], today) for t in tasks]


def _task_out(d: _TaskData) -> dict[str, Any]:
    t = d.task
    return {
        "id": t.id,
        "cadence": t.cadence.value,
        "title": t.title,
        "notes": t.notes,
        "milestone_id": t.milestone_id,
        "position": t.position,
        "archived": t.archived_at is not None,
        "archived_at": t.archived_at,
        "has_history": bool(d.completions),
        "rate": d.rate(),
    }


def _period_summary(data: list[_TaskData], cadence: Cadence, p: date) -> dict[str, Any]:
    items = []
    for d in data:
        if not d.is_expected(p):
            continue
        state = d.state(p)
        c = d.completions.get(p)
        items.append(
            {
                "task_id": d.task.id,
                "title": d.task.title,
                "milestone_id": d.task.milestone_id,
                "archived": d.task.archived_at is not None,
                "state": state.value,
                "completed_at": c.completed_at if c else None,
                "note": c.note if c else None,
            }
        )
    done = sum(1 for i in items if i["state"] in (State.DONE, State.DONE_LATE))
    return {
        "cadence": cadence.value,
        "period_start": p,
        "period_end": period_end(cadence, p),
        "label": label(cadence, p),
        "expected": len(items),
        "done": done,
        "late": sum(1 for i in items if i["state"] == State.DONE_LATE),
        "missed": sum(1 for i in items if i["state"] == State.MISSED),
        "pct": pct(done, len(items)),
        "items": items,
    }


# --- request bodies -----------------------------------------------------------------------------


def _clean(v: str | None) -> str | None:
    if v is None:
        return None
    v = " ".join(v.split())
    return v or None


def _clean_list(values: list[str]) -> list[str]:
    out: list[str] = []
    for v in values:
        c = _clean(v)
        if c and len(c) <= 60 and c.casefold() not in {o.casefold() for o in out}:
            out.append(c)
    if len(out) > LIST_MAX:
        raise ValueError(f"At most {LIST_MAX} entries.")
    return out


class ProjectIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    target_role: str = Field(min_length=2, max_length=150)
    title: str = Field(min_length=3, max_length=150)
    problem_statement: str | None = Field(default=None, max_length=4000)
    industry: str | None = Field(default=None, max_length=100)
    dataset_source: str | None = Field(default=None, max_length=1000)
    skills: list[str] = Field(default_factory=list, max_length=LIST_MAX)
    tools: list[str] = Field(default_factory=list, max_length=LIST_MAX)
    started_on: date | None = None
    target_end_on: date | None = None
    source_role_id: uuid.UUID | None = None

    _c = field_validator("target_role", "title", "industry")(_clean)
    _l = field_validator("skills", "tools")(_clean_list)


class ProjectPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    target_role: str | None = Field(default=None, min_length=2, max_length=150)
    title: str | None = Field(default=None, min_length=3, max_length=150)
    problem_statement: str | None = Field(default=None, max_length=4000)
    industry: str | None = Field(default=None, max_length=100)
    dataset_source: str | None = Field(default=None, max_length=1000)
    skills: list[str] | None = Field(default=None, max_length=LIST_MAX)
    tools: list[str] | None = Field(default=None, max_length=LIST_MAX)
    started_on: date | None = None
    target_end_on: date | None = None

    _c = field_validator("target_role", "title", "industry")(_clean)

    @field_validator("skills", "tools")
    @classmethod
    def _lists(cls, v: list[str] | None) -> list[str] | None:
        return _clean_list(v) if v is not None else None


class MilestoneIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=150)
    description: str | None = Field(default=None, max_length=2000)
    due_on: date | None = None

    _c = field_validator("title")(_clean)


class MilestonePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1, max_length=150)
    description: str | None = Field(default=None, max_length=2000)
    due_on: date | None = None
    completed: bool | None = None
    position: int | None = Field(default=None, ge=1, le=MILESTONES_MAX)

    _c = field_validator("title")(_clean)


class TaskIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    cadence: Cadence
    title: str = Field(min_length=1, max_length=200)
    notes: str | None = Field(default=None, max_length=2000)
    milestone_id: uuid.UUID | None = None

    _c = field_validator("title")(_clean)


class TaskPatch(BaseModel):
    """Cadence is deliberately not editable: history would become meaningless."""

    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1, max_length=200)
    notes: str | None = Field(default=None, max_length=2000)
    milestone_id: uuid.UUID | None = None
    position: int | None = Field(default=None, ge=0, le=1000)

    _c = field_validator("title")(_clean)


class CompletionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    note: str | None = Field(default=None, max_length=500)


class EvidencePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: EvidenceKind | None = None
    title: str | None = Field(default=None, min_length=1, max_length=150)
    description: str | None = Field(default=None, max_length=2000)
    milestone_id: uuid.UUID | None = None
    task_id: uuid.UUID | None = None

    _c = field_validator("title")(_clean)


# --- overview and projects ----------------------------------------------------------------------


async def _suggestions(session: AsyncSession, enrolment_id: uuid.UUID) -> dict[str, Any]:
    """Phase 1 preferred role and core skills, offered as suggestions only."""
    role = (
        await session.execute(
            select(Phase1StudentRole).where(
                Phase1StudentRole.enrolment_id == enrolment_id,
                Phase1StudentRole.is_preferred.is_(True),
            )
        )
    ).scalar_one_or_none()
    if role is None:
        return {"preferred_role": None, "core_skills": [], "tools": []}
    findings = list(
        (
            await session.execute(
                select(Phase1RoleFinding)
                .where(Phase1RoleFinding.student_role_id == role.id)
                .order_by(Phase1RoleFinding.rank)
            )
        ).scalars()
    )
    return {
        "preferred_role": {"id": role.id, "title": role.title},
        "core_skills": [f.name for f in findings if f.kind is SkillKind.SKILL and f.is_core],
        "tools": [f.name for f in findings if f.kind is SkillKind.TOOL],
    }


async def _active_project(session: AsyncSession, enrolment_id: uuid.UUID) -> Phase2Project | None:
    return (
        await session.execute(
            select(Phase2Project).where(
                Phase2Project.enrolment_id == enrolment_id,
                Phase2Project.status == ProjectStatus.ACTIVE,
            )
        )
    ).scalar_one_or_none()


async def _milestones(session: AsyncSession, project_id: uuid.UUID) -> list[Phase2Milestone]:
    return list(
        (
            await session.execute(
                select(Phase2Milestone)
                .where(Phase2Milestone.project_id == project_id)
                .order_by(Phase2Milestone.position)
            )
        ).scalars()
    )


async def _evidence_counts(session: AsyncSession, project_id: uuid.UUID) -> dict[str, int]:
    rows = await session.execute(
        select(Phase2Evidence.kind, func.count())
        .where(Phase2Evidence.project_id == project_id, Phase2Evidence.deleted_at.is_(None))
        .group_by(Phase2Evidence.kind)
    )
    return {k.value: n for k, n in rows.all()}


async def _progress(session: AsyncSession, project: Phase2Project) -> dict[str, Any]:
    data = await _load_tasks(session, project.id)
    today = today_in_india()
    cadences: dict[str, Any] = {}
    for cadence in Cadence:
        subset = [d for d in data if d.cadence is cadence]
        current = period_start(cadence, today)
        trend_periods = [current]
        for _ in range(TREND[cadence] - 1):
            trend_periods.insert(0, previous_period(cadence, trend_periods[0]))
        trend = [
            {k: v for k, v in _period_summary(subset, cadence, p).items() if k != "items"}
            for p in trend_periods
        ]
        rates = [d.rate() for d in subset]
        cadences[cadence.value] = {
            "current": _period_summary(subset, cadence, current),
            "trend": trend,
            "active_tasks": sum(1 for d in subset if d.task.archived_at is None),
            "archived_tasks": sum(1 for d in subset if d.task.archived_at is not None),
            "all_time": {
                "expected": sum(r["expected"] for r in rates),
                "done": sum(r["done"] for r in rates),
                "missed": sum(r["missed"] for r in rates),
                "pct": pct(sum(r["done"] for r in rates), sum(r["expected"] for r in rates)),
            },
            "tasks": [_task_out(d) for d in subset],
        }
    milestones = await _milestones(session, project.id)
    done_m = sum(1 for m in milestones if m.completed_at is not None)
    return {
        "today": today,
        "cadences": cadences,
        "milestones": {"total": len(milestones), "completed": done_m},
        "overall": {
            "basis": "milestones",
            "completed": done_m,
            "total": len(milestones),
            "pct": pct(done_m, len(milestones)),
        },
        "evidence": await _evidence_counts(session, project.id),
    }


async def _project_bundle(session: AsyncSession, project: Phase2Project) -> dict[str, Any]:
    return {
        "project": _project_out(project),
        "milestones": [_milestone_out(m) for m in await _milestones(session, project.id)],
        "progress": await _progress(session, project),
    }


COMPLETABLE = (PhaseStatus.IN_PROGRESS, PhaseStatus.CHANGES_REQUESTED)
HINTS = {c.code: c.hint for c in phase2_completion.CRITERIA}


async def _completion(session: AsyncSession, enrolment_id: uuid.UUID) -> dict[str, Any]:
    """Phase 2 completion criteria as the phase engine evaluates them (authoritative), plus the
    submission state. Read-only."""
    row = await _phase_row(session, enrolment_id)
    if row is None:  # pragma: no cover - admitted enrolments always have phase rows
        raise NotFoundError("Phase 2 not found.")
    reqs = [r for r in await requirements_for_display(session, row) if r["is_mandatory"]]
    criteria = [
        {
            "code": r["code"],
            "title": r["title"],
            "current": r["current"],
            "target": r["target"],
            "met": r["met"],
            "hint": None if r["met"] else HINTS.get(r["code"]),
        }
        for r in reqs
    ]
    met = sum(1 for c in criteria if c["met"])
    all_met = bool(criteria) and met == len(criteria)
    if row.status is PhaseStatus.COMPLETED:
        state, message = "completed", "Phase 2 is complete. Phase 3 is unlocked."
    elif not all_met:
        state = "incomplete"
        message = f"{met} of {len(criteria)} completion criteria are met. Finish the rest first."
    elif row.status not in COMPLETABLE:
        # Reachable through the access policy, but not unlocked in the phase sequence.
        state = "ready_not_eligible"
        message = (
            "All completion criteria are met. Phase 2 can be submitted once it is unlocked in the "
            "phase sequence (it is open for testing, not yet unlocked)."
        )
    else:
        state, message = "ready", "All completion criteria are met. You can submit Phase 2."
    return {
        "status": row.status.value,
        "state": state,
        "message": message,
        "met": met,
        "total": len(criteria),
        "criteria": criteria,
        "completed_at": row.completed_at,
    }


@student_router.get("")
async def overview(
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment = await _context(session, principal, settings)
    project = await _active_project(session, enrolment.id)
    archived = await session.scalar(
        select(func.count())
        .select_from(Phase2Project)
        .where(
            Phase2Project.enrolment_id == enrolment.id,
            Phase2Project.status == ProjectStatus.ARCHIVED,
        )
    )
    return {
        "access_policy": settings.phase_access_policy,
        "today": today_in_india(),
        "suggestions": await _suggestions(session, enrolment.id),
        "active": await _project_bundle(session, project) if project else None,
        "archived_projects": archived or 0,
        "completion": await _completion(session, enrolment.id),
        "limits": {
            "files_per_upload": FILES_PER_UPLOAD,
            "upload_total_mb": UPLOAD_TOTAL_MAX // file_inspection.MB,
            "tasks_per_cadence": TASKS_PER_CADENCE,
            "file_types": [
                {"type": t.key, "extensions": list(t.extensions),
                 "max_mb": t.max_bytes // file_inspection.MB}
                for t in file_inspection.TYPES.values()
            ],
        },
    }  # fmt: skip


@student_router.post("/submit")
async def submit(
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    """Re-evaluate the completion criteria and complete Phase 2 through the phase engine
    (automated validation; no approval step), which unlocks Phase 3. Only when Phase 2 is
    unlocked in the sequence; never forces a status. Submitting again after completion returns
    the completed state and changes nothing."""
    enrolment = await _context(session, principal, settings)
    row = await _phase_row(session, enrolment.id)
    if row is not None and row.status is PhaseStatus.COMPLETED:
        return {"completion": await _completion(session, enrolment.id)}
    enrolment = await _context(session, principal, settings, write=True)  # + consent
    enrolment_id = enrolment.id  # read before any expire_all()
    view = await _completion(session, enrolment_id)
    unmet = [c for c in view["criteria"] if not c["met"]]
    if unmet or not view["criteria"]:
        raise ConflictError(
            f"{len(unmet)} of {view['total']} Phase 2 completion criteria are not met yet.",
            code="requirements_not_met",
            errors=[
                {"field": c["code"], "message": f"{c['title']}: {c['current']} of {c['target']}."}
                for c in unmet
            ],
        )
    if view["state"] != "ready":
        raise ConflictError(
            "All completion criteria are met, but Phase 2 is not unlocked in the phase sequence "
            "yet, so it cannot be completed. It is open for testing only.",
            code="phase_not_unlocked",
        )
    project = await _active_project(session, enrolment_id)
    if project is None:  # pragma: no cover - the criteria require an active project
        raise ConflictError("Set up your project first.", code="requirements_not_met")
    try:
        await phases.complete_by_validation(session, principal.id, 2, evidence_id=project.id)
    except (phases.RequirementsNotMetError, phases.PhaseStateError) as exc:
        await session.rollback()
        session.expire_all()
        current = await _phase_row(session, enrolment_id)
        if current is not None and current.status is PhaseStatus.COMPLETED:  # concurrent submit
            return {"completion": await _completion(session, enrolment_id)}
        raise ConflictError(exc.detail, code="requirements_not_met") from exc
    await audit.record(
        session,
        action="phase2.submitted",
        entity_type="enrolment",
        entity_id=enrolment_id,
        actor_id=principal.id,
        actor_role=UserRole.STUDENT,
        after={
            "project_id": str(project.id),
            "criteria": {c["code"]: c["current"] for c in view["criteria"]},
        },
        ip_address=client_ip(request),
    )
    await session.commit()
    session.expire_all()
    return {"completion": await _completion(session, enrolment_id)}


@student_router.get("/projects")
async def list_projects(
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment = await _context(session, principal, settings)
    rows = (
        await session.execute(
            select(Phase2Project)
            .where(Phase2Project.enrolment_id == enrolment.id)
            .order_by(Phase2Project.created_at.desc())
        )
    ).scalars()
    return {"items": [_project_out(p) for p in rows]}


@student_router.post("/projects", status_code=201)
async def create_project(
    body: ProjectIn,
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment = await _context(session, principal, settings, write=True)
    if await _active_project(session, enrolment.id) is not None:
        raise ConflictError(
            "You already have an active project. Archive it to start a new one.",
            code="active_project_exists",
        )
    if body.source_role_id is not None:
        role = await session.get(Phase1StudentRole, body.source_role_id)
        if role is None or role.enrolment_id != enrolment.id:
            raise ValidationFailedError(
                "Unknown Phase 1 role.",
                errors=[{"field": "source_role_id", "message": "Not one of your roles."}],
            )
    started = body.started_on or today_in_india()
    if body.target_end_on is not None and body.target_end_on < started:
        raise ValidationFailedError(
            "The target end date must be on or after the start date.",
            errors=[{"field": "target_end_on", "message": "Before the start date."}],
        )
    if body.target_role is None or body.title is None:
        raise ValidationFailedError("Target role and title are required.")
    project = Phase2Project(
        enrolment_id=enrolment.id,
        student_id=principal.id,
        source_role_id=body.source_role_id,
        target_role=body.target_role,
        title=body.title,
        problem_statement=body.problem_statement or None,
        industry=body.industry,
        dataset_source=body.dataset_source or None,
        skills=body.skills,
        tools=body.tools,
        started_on=started,
        target_end_on=body.target_end_on,
    )
    session.add(project)
    await session.flush()
    await audit.record(
        session,
        action="phase2.project_created",
        entity_type="phase2_project",
        entity_id=project.id,
        actor_id=principal.id,
        actor_role=UserRole.STUDENT,
        after={"title": project.title, "target_role": project.target_role},
        ip_address=client_ip(request),
    )
    await notifications.notify(
        session,
        principal.id,
        notifications.Kind.PROJECT_CREATED,
        "Simulation project created",
        "Next, plan at least three milestones and add your daily, weekly and quarterly tasks.",
        dedupe_key=f"project:{project.id}",
        link="/student/phase-2/project",
        phase=2,
    )
    await session.commit()
    return await _project_bundle(session, project)


@student_router.get("/projects/{project_id}")
async def get_project(
    project_id: uuid.UUID,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment = await _context(session, principal, settings)
    return await _project_bundle(session, await _project(session, enrolment.id, project_id))


@student_router.patch("/projects/{project_id}")
async def edit_project(
    project_id: uuid.UUID,
    body: ProjectPatch,
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment = await _context(session, principal, settings, write=True)
    project = await _project(session, enrolment.id, project_id, active=True)
    data = body.model_dump(exclude_unset=True)
    for key in ("target_role", "title", "started_on"):
        if key in data and data[key] is None:
            raise ValidationFailedError(f"{key.replace('_', ' ').capitalize()} cannot be empty.")
    for key, value in data.items():
        setattr(project, key, value if value != "" else None)
    if project.target_end_on is not None and project.target_end_on < project.started_on:
        raise ValidationFailedError(
            "The target end date must be on or after the start date.",
            errors=[{"field": "target_end_on", "message": "Before the start date."}],
        )
    await audit.record(
        session,
        action="phase2.project_updated",
        entity_type="phase2_project",
        entity_id=project.id,
        actor_id=principal.id,
        actor_role=UserRole.STUDENT,
        after={"fields": sorted(data)},
        ip_address=client_ip(request),
    )
    await session.commit()
    return await _project_bundle(session, project)


@student_router.post("/projects/{project_id}/archive")
async def archive_project(
    project_id: uuid.UUID,
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    """Archive the project: everything is kept (read-only) and a new project may be created."""
    enrolment = await _context(session, principal, settings, write=True)
    project = await _project(session, enrolment.id, project_id, active=True)
    project.status = ProjectStatus.ARCHIVED
    project.archived_at = datetime.now(UTC)
    await audit.record(
        session,
        action="phase2.project_archived",
        entity_type="phase2_project",
        entity_id=project.id,
        actor_id=principal.id,
        actor_role=UserRole.STUDENT,
        ip_address=client_ip(request),
    )
    await session.commit()
    return await _project_bundle(session, project)


# --- milestones ---------------------------------------------------------------------------------


async def _renumber(session: AsyncSession, ordered: list[Phase2Milestone]) -> None:
    for i, m in enumerate(ordered, start=1):
        m.position = i
    await session.flush()  # the (project, position) uniqueness is checked at commit


@student_router.post("/projects/{project_id}/milestones", status_code=201)
async def add_milestone(
    project_id: uuid.UUID,
    body: MilestoneIn,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment = await _context(session, principal, settings, write=True)
    project = await _project(session, enrolment.id, project_id, active=True)
    existing = await _milestones(session, project.id)
    if len(existing) >= MILESTONES_MAX:
        raise ConflictError(f"A project can have at most {MILESTONES_MAX} milestones.")
    if body.title is None:
        raise ValidationFailedError("Title is required.")
    session.add(
        Phase2Milestone(
            project_id=project.id,
            student_id=principal.id,
            position=len(existing) + 1,
            title=body.title,
            description=body.description or None,
            due_on=body.due_on,
        )
    )
    await session.commit()
    return {"items": [_milestone_out(m) for m in await _milestones(session, project.id)]}


@student_router.patch("/milestones/{milestone_id}")
async def edit_milestone(
    milestone_id: uuid.UUID,
    body: MilestonePatch,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment = await _context(session, principal, settings, write=True)
    m, project = await _milestone(session, enrolment.id, milestone_id)
    data = body.model_dump(exclude_unset=True)
    if "title" in data:
        if not data["title"]:
            raise ValidationFailedError("Title cannot be empty.")
        m.title = data["title"]
    if "description" in data:
        m.description = data["description"] or None
    if "due_on" in data:
        m.due_on = data["due_on"]
    if "completed" in data:  # the student's explicit choice; evidence never sets this
        m.completed_at = (m.completed_at or datetime.now(UTC)) if data["completed"] else None
    if data.get("position") is not None:
        ordered = [x for x in await _milestones(session, project.id) if x.id != m.id]
        ordered.insert(min(data["position"], len(ordered) + 1) - 1, m)
        await _renumber(session, ordered)
    await session.commit()
    return {"items": [_milestone_out(x) for x in await _milestones(session, project.id)]}


@student_router.delete("/milestones/{milestone_id}")
async def delete_milestone(
    milestone_id: uuid.UUID,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    """Remove a milestone. Its tasks and evidence are kept, unlinked."""
    enrolment = await _context(session, principal, settings, write=True)
    m, project = await _milestone(session, enrolment.id, milestone_id)
    await session.execute(
        update(Phase2Task).where(Phase2Task.milestone_id == m.id).values(milestone_id=None)
    )
    await session.execute(
        update(Phase2Evidence).where(Phase2Evidence.milestone_id == m.id).values(milestone_id=None)
    )
    await session.delete(m)
    await session.flush()
    await _renumber(session, await _milestones(session, project.id))
    await session.commit()
    return {"items": [_milestone_out(x) for x in await _milestones(session, project.id)]}


# --- recurring tasks ----------------------------------------------------------------------------


@student_router.get("/projects/{project_id}/tasks")
async def list_tasks(
    project_id: uuid.UUID,
    cadence: Cadence | None = None,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment = await _context(session, principal, settings)
    project = await _project(session, enrolment.id, project_id)
    return {"items": [_task_out(d) for d in await _load_tasks(session, project.id, cadence)]}


@student_router.post("/projects/{project_id}/tasks", status_code=201)
async def add_task(
    project_id: uuid.UUID,
    body: TaskIn,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment = await _context(session, principal, settings, write=True)
    project = await _project(session, enrolment.id, project_id, active=True)
    await _check_links(session, project.id, body.milestone_id)
    active = await session.scalar(
        select(func.count())
        .select_from(Phase2Task)
        .where(
            Phase2Task.project_id == project.id,
            Phase2Task.cadence == body.cadence,
            Phase2Task.archived_at.is_(None),
        )
    )
    if (active or 0) >= TASKS_PER_CADENCE:
        raise ConflictError(
            f"You can have at most {TASKS_PER_CADENCE} active {body.cadence.value} tasks.",
            code="task_limit",
        )
    start = period_start(body.cadence, today_in_india())
    if body.title is None:
        raise ValidationFailedError("Title is required.")
    task = Phase2Task(
        project_id=project.id,
        student_id=principal.id,
        milestone_id=body.milestone_id,
        cadence=body.cadence,
        title=body.title,
        notes=body.notes or None,
        position=(active or 0),
        active_from=start,
    )
    session.add(task)
    await session.flush()
    session.add(
        Phase2TaskWindow(
            task_id=task.id, student_id=principal.id, cadence=body.cadence, starts_on=start
        )
    )
    await session.commit()
    data = await _load_tasks(session, project.id, body.cadence)
    return {"task": _task_out(next(d for d in data if d.task.id == task.id))}


@student_router.patch("/tasks/{task_id}")
async def edit_task(
    task_id: uuid.UUID,
    body: TaskPatch,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment = await _context(session, principal, settings, write=True)
    task, project = await _task(session, enrolment.id, task_id)
    data = body.model_dump(exclude_unset=True)
    if "title" in data:
        if not data["title"]:
            raise ValidationFailedError("Title cannot be empty.")
        task.title = data["title"]
    if "notes" in data:
        task.notes = data["notes"] or None
    if "milestone_id" in data:
        await _check_links(session, project.id, data["milestone_id"])
        task.milestone_id = data["milestone_id"]
    if data.get("position") is not None:
        task.position = data["position"]
    await session.commit()
    data_ = await _load_tasks(session, project.id, Cadence(task.cadence))
    return {"task": _task_out(next(d for d in data_ if d.task.id == task.id))}


@student_router.post("/tasks/{task_id}/archive")
async def archive_task(
    task_id: uuid.UUID,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    """Stop the task recurring. Its windows and completions are kept."""
    enrolment = await _context(session, principal, settings, write=True)
    task, project = await _task(session, enrolment.id, task_id)
    if task.archived_at is None:
        now = datetime.now(UTC)
        task.archived_at = now
        await session.execute(
            update(Phase2TaskWindow)
            .where(Phase2TaskWindow.task_id == task.id, Phase2TaskWindow.closed_at.is_(None))
            .values(closed_at=now)
        )
        await session.commit()
    data = await _load_tasks(session, project.id, Cadence(task.cadence))
    return {"task": _task_out(next(d for d in data if d.task.id == task.id))}


@student_router.post("/tasks/{task_id}/restore")
async def restore_task(
    task_id: uuid.UUID,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    """Resume the task from the current period; the archived gap is not counted as missed."""
    enrolment = await _context(session, principal, settings, write=True)
    task, project = await _task(session, enrolment.id, task_id)
    if task.archived_at is not None:
        active = await session.scalar(
            select(func.count())
            .select_from(Phase2Task)
            .where(
                Phase2Task.project_id == project.id,
                Phase2Task.cadence == task.cadence,
                Phase2Task.archived_at.is_(None),
            )
        )
        if (active or 0) >= TASKS_PER_CADENCE:
            raise ConflictError(
                f"You can have at most {TASKS_PER_CADENCE} active {task.cadence.value} tasks.",
                code="task_limit",
            )
        task.archived_at = None
        session.add(
            Phase2TaskWindow(
                task_id=task.id,
                student_id=principal.id,
                cadence=task.cadence,
                starts_on=period_start(Cadence(task.cadence), today_in_india()),
            )
        )
        await session.commit()
    data = await _load_tasks(session, project.id, Cadence(task.cadence))
    return {"task": _task_out(next(d for d in data if d.task.id == task.id))}


@student_router.delete("/tasks/{task_id}")
async def delete_task(
    task_id: uuid.UUID,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, str]:
    """Only a task that was never ticked may be deleted; otherwise it must be archived."""
    enrolment = await _context(session, principal, settings, write=True)
    task, _ = await _task(session, enrolment.id, task_id)
    ticked = await session.scalar(
        select(func.count())
        .select_from(Phase2TaskCompletion)
        .where(Phase2TaskCompletion.task_id == task.id)
    )
    if ticked:
        raise ConflictError(
            "This task has completion history. Archive it instead, so the history is kept.",
            code="task_has_history",
        )
    await session.execute(
        update(Phase2Evidence).where(Phase2Evidence.task_id == task.id).values(task_id=None)
    )
    await session.delete(task)
    await session.commit()
    return {"status": "deleted"}


def _validate_period(d: _TaskData, p: date) -> None:
    cadence = d.cadence
    if not is_aligned(cadence, p):
        raise ValidationFailedError(
            f"{p} is not the start of a {cadence.value} period.", code="period_misaligned"
        )
    if p > d.current:
        raise ValidationFailedError("Future periods cannot be ticked.", code="period_in_future")
    windows_if_done = expected_periods(cadence, d.windows, set(d.completions) | {p}, d.current)
    if p not in windows_if_done:
        raise ValidationFailedError(
            "This task was not active in that period.", code="period_outside_active_window"
        )


async def _active_task_data(
    session: AsyncSession, enrolment_id: uuid.UUID, task_id: uuid.UUID
) -> _TaskData:
    task, project = await _task(session, enrolment_id, task_id)
    if task.archived_at is not None:
        raise ConflictError(
            "This task is archived. Restore it to record completions.", code="task_archived"
        )
    data = await _load_tasks(session, project.id, Cadence(task.cadence))
    return next(d for d in data if d.task.id == task.id)


@student_router.put("/tasks/{task_id}/completions/{period}")
async def tick(
    task_id: uuid.UUID,
    period: date,
    body: CompletionIn | None = None,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    """Mark the task done for one period only (idempotent). Past periods are recorded late."""
    enrolment = await _context(session, principal, settings, write=True)
    d = await _active_task_data(session, enrolment.id, task_id)
    _validate_period(d, period)
    if period not in d.completions:
        session.add(
            Phase2TaskCompletion(
                task_id=d.task.id,
                period_start=period,
                student_id=principal.id,
                cadence=d.task.cadence,
                note=(body.note if body else None) or None,
            )
        )
        await session.commit()
    d = await _active_task_data(session, enrolment.id, task_id)
    return {"task": _task_out(d), "period": _period_summary([d], d.cadence, period)}


@student_router.delete("/tasks/{task_id}/completions/{period}")
async def untick(
    task_id: uuid.UUID,
    period: date,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment = await _context(session, principal, settings, write=True)
    d = await _active_task_data(session, enrolment.id, task_id)
    _validate_period(d, period)
    await session.execute(
        delete(Phase2TaskCompletion).where(
            Phase2TaskCompletion.task_id == d.task.id,
            Phase2TaskCompletion.period_start == period,
        )
    )
    await session.commit()
    d = await _active_task_data(session, enrolment.id, task_id)
    return {"task": _task_out(d), "period": _period_summary([d], d.cadence, period)}


@student_router.get("/projects/{project_id}/periods/{cadence}/{period}")
async def period_view(
    project_id: uuid.UUID,
    cadence: Cadence,
    period: date,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    """One day / week / quarter: expected tasks with done, ticked late, missed or pending."""
    enrolment = await _context(session, principal, settings)
    project = await _project(session, enrolment.id, project_id)
    start = period_start(cadence, period)
    data = await _load_tasks(session, project.id, cadence)
    summary = _period_summary(data, cadence, start)
    current = period_start(cadence, today_in_india())
    summary["is_current"] = start == current
    summary["is_future"] = start > current
    if start > current:  # nothing is expected yet; show what will recur
        summary["upcoming"] = [
            {"task_id": d.task.id, "title": d.task.title}
            for d in data
            if d.task.archived_at is None
        ]
    return summary


@student_router.get("/projects/{project_id}/history")
async def history(
    project_id: uuid.UUID,
    cadence: Cadence,
    start: Annotated[date, Query(alias="from")],
    end: Annotated[date, Query(alias="to")],
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment = await _context(session, principal, settings)
    project = await _project(session, enrolment.id, project_id)
    return await _history(session, project, cadence, start, end)


async def _history(
    session: AsyncSession, project: Phase2Project, cadence: Cadence, start: date, end: date
) -> dict[str, Any]:
    if end < start:
        raise ValidationFailedError("'to' must not be before 'from'.")
    periods = periods_between(cadence, start, end)
    if len(periods) > MAX_RANGE[cadence]:
        raise ValidationFailedError(
            f"Choose at most {MAX_RANGE[cadence]} {cadence.value} periods.", code="range_too_large"
        )
    data = await _load_tasks(session, project.id, cadence)
    return {
        "cadence": cadence.value,
        "periods": [_period_summary(data, cadence, p) for p in reversed(periods)],
    }


@student_router.get("/projects/{project_id}/missed")
async def missed(
    project_id: uuid.UUID,
    cadence: Cadence | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    """Missed tasks from past periods, newest first (history is never altered)."""
    enrolment = await _context(session, principal, settings)
    project = await _project(session, enrolment.id, project_id)
    items: list[dict[str, Any]] = []
    for d in await _load_tasks(session, project.id, cadence):
        for p in d.expected:
            if d.state(p) is State.MISSED:
                items.append(
                    {
                        "task_id": d.task.id,
                        "title": d.task.title,
                        "cadence": d.cadence.value,
                        "period_start": p,
                        "label": label(d.cadence, p),
                        "archived": d.task.archived_at is not None,
                    }
                )
    items.sort(key=lambda i: (i["period_start"], i["title"]), reverse=True)
    return {"total": len(items), "items": items[:limit]}


@student_router.get("/projects/{project_id}/progress")
async def progress(
    project_id: uuid.UUID,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment = await _context(session, principal, settings)
    return await _progress(session, await _project(session, enrolment.id, project_id))


# --- evidence -------------------------------------------------------------------------------


def _evidence_key(student_id: uuid.UUID, evidence_id: uuid.UUID, name: str) -> str:
    ext = PurePath(name.lower()).suffix
    return f"phase2/{student_id}/{evidence_id}{ext}"


def _evidence_title(title: str | None, name: str, *, single: bool) -> str:
    stem = PurePath(name).stem
    if title and single:
        out = title
    elif title:
        out = f"{title} - {stem}"
    else:
        out = stem
    return out[:150].strip() or "Evidence"


def _inspect(name: str, data: bytes) -> file_inspection.FileType:
    return file_inspection.inspect(name, data)


@student_router.get("/projects/{project_id}/evidence")
async def list_evidence(
    project_id: uuid.UUID,
    kind: EvidenceKind | None = None,
    milestone_id: uuid.UUID | None = None,
    task_id: uuid.UUID | None = None,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment = await _context(session, principal, settings)
    project = await _project(session, enrolment.id, project_id)
    return {"items": await _evidence_list(session, project.id, kind, milestone_id, task_id)}


async def _evidence_list(
    session: AsyncSession,
    project_id: uuid.UUID,
    kind: EvidenceKind | None = None,
    milestone_id: uuid.UUID | None = None,
    task_id: uuid.UUID | None = None,
) -> list[dict[str, Any]]:
    query = select(Phase2Evidence).where(
        Phase2Evidence.project_id == project_id, Phase2Evidence.deleted_at.is_(None)
    )
    if kind is not None:
        query = query.where(Phase2Evidence.kind == kind)
    if milestone_id is not None:
        query = query.where(Phase2Evidence.milestone_id == milestone_id)
    if task_id is not None:
        query = query.where(Phase2Evidence.task_id == task_id)
    rows = (await session.execute(query.order_by(Phase2Evidence.created_at.desc()))).scalars()
    return [_evidence_out(e) for e in rows]


def _evidence_message(saved: int, rejected: int) -> str:
    text = f"{saved} file{'s' if saved != 1 else ''} saved to your project."
    if rejected:
        text += f" {rejected} file{'s were' if rejected != 1 else ' was'} not accepted."
    return text


@student_router.post("/projects/{project_id}/evidence", status_code=201)
async def upload_evidence(
    project_id: uuid.UUID,
    request: Request,
    files: Annotated[list[UploadFile], File()],
    kind: Annotated[EvidenceKind, Form()],
    title: Annotated[str | None, Form(max_length=150)] = None,
    description: Annotated[str | None, Form(max_length=2000)] = None,
    milestone_id: Annotated[uuid.UUID | None, Form()] = None,
    task_id: Annotated[uuid.UUID | None, Form()] = None,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    """Upload 1-10 files. Each is checked from its content; valid files are stored, invalid ones
    are reported. Uploading never completes a task or milestone."""
    enrolment = await _context(session, principal, settings, write=True)
    project = await _project(session, enrolment.id, project_id, active=True)
    await _check_links(session, project.id, milestone_id, task_id)
    if not files:
        raise EvidenceRejectedError("Choose at least one file.", code="no_files")
    if len(files) > FILES_PER_UPLOAD:
        raise EvidenceRejectedError(
            f"Upload at most {FILES_PER_UPLOAD} files at a time.", code="too_many_files"
        )
    recent = await session.scalar(
        select(func.count())
        .select_from(Phase2Evidence)
        .where(
            Phase2Evidence.student_id == principal.id,
            Phase2Evidence.created_at > datetime.now(UTC) - timedelta(hours=1),
        )
    )
    if (recent or 0) + len(files) > UPLOADS_PER_HOUR:
        raise AppError(
            "Too many uploads in the last hour. Try again later.",
            code="too_many_uploads",
            status_code=429,
        )
    used = await session.scalar(
        select(func.coalesce(func.sum(Phase2Evidence.size_bytes), 0)).where(
            Phase2Evidence.project_id == project.id, Phase2Evidence.deleted_at.is_(None)
        )
    )

    results: list[dict[str, Any]] = []
    total = 0
    accepted: list[tuple[str, bytes, file_inspection.FileType]] = []
    for upload in files:
        name = PurePath(upload.filename or "file").name[:255] or "file"
        try:
            data = await storage.read_capped(
                upload,
                file_inspection.LARGEST,
                lambda: file_inspection.InspectionError(
                    "file_too_large",
                    f"Files can be at most {file_inspection.LARGEST // file_inspection.MB} MB.",
                ),
            )
            total += len(data)
            if total > UPLOAD_TOTAL_MAX:
                raise file_inspection.InspectionError(
                    "upload_too_large",
                    f"One upload can total at most {UPLOAD_TOTAL_MAX // file_inspection.MB} MB.",
                )
            ftype = await asyncio.wait_for(
                asyncio.to_thread(_inspect, name, data), timeout=INSPECT_TIMEOUT_SECONDS
            )
            accepted.append((name, data, ftype))
            results.append({"file": name, "ok": True})
        except file_inspection.InspectionError as exc:
            results.append({"file": name, "ok": False, "code": exc.code, "message": exc.message})
        except TimeoutError:
            results.append(
                {"file": name, "ok": False, "code": "inspection_timeout",
                 "message": "The file took too long to check."}
            )  # fmt: skip
    if (used or 0) + sum(len(d) for _, d, _t in accepted) > PROJECT_QUOTA:
        raise ConflictError(
            f"This project's evidence would exceed {PROJECT_QUOTA // file_inspection.MB} MB.",
            code="storage_quota_exceeded",
        )

    written: list[Path] = []
    created: list[Phase2Evidence] = []
    clean_title = _clean(title)
    try:
        for name, data, ftype in accepted:
            evidence_id = uuid.uuid4()
            key = _evidence_key(principal.id, evidence_id, name)
            path = storage.resolve(settings, key)
            await asyncio.to_thread(storage.write_atomic, path, data)
            written.append(path)
            e = Phase2Evidence(
                id=evidence_id,
                project_id=project.id,
                student_id=principal.id,
                milestone_id=milestone_id,
                task_id=task_id,
                kind=kind,
                title=_evidence_title(clean_title, name, single=len(accepted) == 1),
                description=_clean(description),
                storage_key=key,
                original_name=name,
                detected_type=ftype.key,
                size_bytes=len(data),
                sha256=hashlib.sha256(data).hexdigest(),
            )
            session.add(e)
            created.append(e)
        if created:
            await session.flush()
            await audit.record(
                session,
                action="phase2.evidence_uploaded",
                entity_type="phase2_project",
                entity_id=project.id,
                actor_id=principal.id,
                actor_role=UserRole.STUDENT,
                after={"files": len(created), "kind": kind.value,
                       "bytes": sum(e.size_bytes for e in created)},
                ip_address=client_ip(request),
            )  # fmt: skip
            await notifications.notify(
                session,
                principal.id,
                notifications.Kind.EVIDENCE_UPLOADED,
                "Evidence uploaded",
                _evidence_message(len(created), len(results) - len(created)),
                dedupe_key=f"evidence:{created[0].id}",
                link="/student/phase-2/evidence",
                phase=2,
            )
        await session.commit()
    except Exception:
        for path in written:
            storage.remove(path)
        raise
    by_name = iter(created)
    for r in results:
        if r["ok"]:
            r["evidence"] = _evidence_out(next(by_name))
    return {"results": results, "uploaded": len(created), "rejected": len(results) - len(created)}


async def _own_evidence(
    session: AsyncSession, enrolment_id: uuid.UUID, evidence_id: uuid.UUID
) -> tuple[Phase2Evidence, Phase2Project]:
    e = await session.get(Phase2Evidence, evidence_id)
    if e is None or e.deleted_at is not None:
        raise NotFoundError("Evidence not found.")
    project = await _project(session, enrolment_id, e.project_id)
    return e, project


@student_router.patch("/evidence/{evidence_id}")
async def edit_evidence(
    evidence_id: uuid.UUID,
    body: EvidencePatch,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment = await _context(session, principal, settings, write=True)
    e, project = await _own_evidence(session, enrolment.id, evidence_id)
    if project.status is not ProjectStatus.ACTIVE:
        raise ConflictError("This project is archived and read-only.", code="project_archived")
    data = body.model_dump(exclude_unset=True)
    await _check_links(session, project.id, data.get("milestone_id"), data.get("task_id"))
    if "title" in data and not data["title"]:
        raise ValidationFailedError("Title cannot be empty.")
    for key, value in data.items():
        if key == "kind" and value is None:
            continue
        setattr(e, key, value if value != "" else None)
    await session.commit()
    return _evidence_out(e)


@student_router.delete("/evidence/{evidence_id}")
async def delete_evidence(
    evidence_id: uuid.UUID,
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, str]:
    """Soft-delete: the record and audit trail stay; the stored file is removed."""
    enrolment = await _context(session, principal, settings, write=True)
    e, project = await _own_evidence(session, enrolment.id, evidence_id)
    if project.status is not ProjectStatus.ACTIVE:
        raise ConflictError("This project is archived and read-only.", code="project_archived")
    e.deleted_at = datetime.now(UTC)
    await audit.record(
        session,
        action="phase2.evidence_deleted",
        entity_type="phase2_evidence",
        entity_id=e.id,
        actor_id=principal.id,
        actor_role=UserRole.STUDENT,
        ip_address=client_ip(request),
    )
    await session.commit()
    storage.remove(storage.resolve(settings, e.storage_key))
    return {"status": "deleted"}


def _file_response(settings: Settings, e: Phase2Evidence) -> FileResponse:
    path = storage.resolve(settings, e.storage_key)
    if not path.is_file():
        raise NotFoundError("File not found.")
    ftype = file_inspection.TYPES[e.detected_type]
    return FileResponse(
        path,
        media_type=ftype.serve_as,
        filename=e.original_name,
        content_disposition_type="inline" if ftype.inline else "attachment",
        headers={
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "Cache-Control": "private, no-store",
        },
    )


@student_router.get("/evidence/{evidence_id}/file")
async def evidence_file(
    evidence_id: uuid.UUID,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> FileResponse:
    enrolment = await _context(session, principal, settings)
    e, _p = await _own_evidence(session, enrolment.id, evidence_id)
    return _file_response(settings, e)


# --- staff (read-only API) ------------------------------------------------------------------


async def _staff_enrolment(
    session: AsyncSession, principal: Principal, student_id: uuid.UUID
) -> Enrolment:
    await ensure_student_in_scope(session, principal, student_id)
    return await _enrolment(session, student_id)


@staff_router.get("/{student_id}/phase-2")
async def staff_overview(
    student_id: uuid.UUID,
    principal: Principal = Depends(staff),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    enrolment = await _staff_enrolment(session, principal, student_id)
    projects = list(
        (
            await session.execute(
                select(Phase2Project)
                .where(Phase2Project.enrolment_id == enrolment.id)
                .order_by(Phase2Project.created_at.desc())
            )
        ).scalars()
    )
    out = []
    for p in projects:
        bundle = await _project_bundle(session, p)
        bundle["evidence"] = await _evidence_list(session, p.id)
        out.append(bundle)
    return {"projects": out}


@staff_router.get("/{student_id}/phase-2/history")
async def staff_history(
    student_id: uuid.UUID,
    project_id: uuid.UUID,
    cadence: Cadence,
    start: Annotated[date, Query(alias="from")],
    end: Annotated[date, Query(alias="to")],
    principal: Principal = Depends(staff),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    enrolment = await _staff_enrolment(session, principal, student_id)
    project = await _project(session, enrolment.id, project_id)
    return await _history(session, project, cadence, start, end)


@staff_router.get("/{student_id}/phase-2/evidence/{evidence_id}/file")
async def staff_evidence_file(
    student_id: uuid.UUID,
    evidence_id: uuid.UUID,
    principal: Principal = Depends(staff),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> FileResponse:
    enrolment = await _staff_enrolment(session, principal, student_id)
    e, _p = await _own_evidence(session, enrolment.id, evidence_id)
    return _file_response(settings, e)
