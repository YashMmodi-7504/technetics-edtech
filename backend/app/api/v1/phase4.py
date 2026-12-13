"""Phase 4 — Communication Skills (doc phase-4-implementation-plan.md §4).

Six modules: introductions, project stories (built on the student's own Phase 3 repositories),
speaking practice, professional communication, interview Q&A and the final showcase, plus a
before/after self-assessment.

Integrity rules enforced here:
- Structured plain text, ratings and timestamps only. No uploads, media, recordings, binary or
  base64 content, and no external services (AI, speech or storage).
- Access follows the phase access policy. Completion goes through the phase engine
  (`complete_by_validation`) only when Phase 4 is actually unlocked, after all six requirements
  are re-evaluated on the server. Completing Phase 4 sets the existing Job Ready enrolment status.
- The baseline self-assessment is saved only with explicit confirmation and is then immutable
  (also enforced by a database trigger). Practice sessions need explicit confirmation.
- Students only ever see and change their own enrolment's records.
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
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
from app.core.errors import AppError, ConflictError, NotFoundError, ValidationFailedError
from app.engines.phase4_rules import (
    RULES_VERSION,
    TextError,
    check_words,
    clean_text,
    overclaim_phrases,
    speaking_seconds,
    word_count,
)
from app.models import (
    AuditLog,
    Enrolment,
    Notification,
    PhaseRequirement,
    StudentPhaseProgress,
    StudentProfile,
)
from app.models.enums import EnrolmentStatus, PhaseStatus, UserRole
from app.models.phase3 import RepoCategory
from app.models.phase4 import (
    ASSESSMENT_COLUMNS,
    QUESTION_MAX,
    REFLECTION_MAX,
    RESPONSE_MAX,
    SESSION_REFLECTION_MAX,
    SPEAKING_COLUMNS,
    AssessmentKind,
    Phase4Check,
    Phase4PracticeSession,
    Phase4ProjectStory,
    Phase4Response,
    Phase4SelfAssessment,
)
from app.services import audit, notifications, phase_access, phases
from app.services import phase4_content as content
from app.services import phase4_status as status
from app.services.consent import require_scope
from app.services.phase_view import requirements_for_display

student_only = require_roles(UserRole.STUDENT)
staff = require_roles(UserRole.MENTOR, UserRole.ADMIN, UserRole.SUPER_ADMIN)
student_router = APIRouter(
    prefix="/student/phase-4",
    tags=["phase4"],
    dependencies=[Depends(student_only), Depends(require_csrf)],
)
staff_router = APIRouter(
    prefix="/staff/students",
    tags=["phase4"],
    dependencies=[Depends(staff), Depends(require_csrf)],
)

SAVES_PER_HOUR = 300
SESSIONS_LISTED = 100
CATEGORY_LABEL = {
    RepoCategory.SQL: "SQL",
    RepoCategory.PYTHON: "Python",
    RepoCategory.POWER_BI: "Power BI",
}
COMPLETABLE = (PhaseStatus.IN_PROGRESS, PhaseStatus.CHANGES_REQUESTED)


class NotAdmittedError(AppError):
    status_code, code, title = 409, "not_admitted", "Not admitted"


# --- context ------------------------------------------------------------------------------------


async def _enrolment_and_row(
    session: AsyncSession, student_id: uuid.UUID, *, lock: bool = False
) -> tuple[Enrolment, StudentPhaseProgress | None]:
    enrolment = (
        await session.execute(
            select(Enrolment).where(
                Enrolment.student_id == student_id,
                Enrolment.status.in_((EnrolmentStatus.ADMITTED, EnrolmentStatus.COMPLETED)),
            )
        )
    ).scalar_one_or_none()
    if enrolment is None:
        raise NotAdmittedError("Phase 4 opens after your admission is confirmed.")
    query = select(StudentPhaseProgress).where(
        StudentPhaseProgress.enrolment_id == enrolment.id,
        StudentPhaseProgress.phase_number == 4,
    )
    if lock:
        query = query.with_for_update()
    return enrolment, (await session.execute(query)).scalar_one_or_none()


async def _context(
    session: AsyncSession,
    principal: Principal,
    settings: Settings,
    *,
    write: bool = False,
    lock: bool = False,
) -> tuple[Enrolment, StudentPhaseProgress]:
    """Admission + phase access policy (+ consent, not completed and rate limit, for writes)."""
    if write:
        profile = await session.get(StudentProfile, principal.id)
        if profile is None:
            raise NotFoundError("Student profile not found.")
        await require_scope(session, profile, "platform")
    enrolment, row = await _enrolment_and_row(session, principal.id, lock=lock)
    if row is None or not phase_access.can_access(settings.phase_access_policy, row):
        raise phase_access.PhaseNotAccessibleError("Phase 4 is not open yet.")
    if write and row.status is PhaseStatus.COMPLETED:
        raise ConflictError(
            "Phase 4 is complete; your work can no longer be changed.", code="phase_locked"
        )
    return enrolment, row


async def _rate_limit(session: AsyncSession, student_id: uuid.UUID) -> None:
    recent = await session.scalar(
        select(func.count())
        .select_from(AuditLog)
        .where(
            AuditLog.actor_id == student_id,
            AuditLog.action.like("phase4.%"),
            AuditLog.occurred_at > datetime.now(UTC) - timedelta(hours=1),
        )
    )
    if (recent or 0) >= SAVES_PER_HOUR:
        raise AppError(
            "Too many saves in the last hour. Try again later.",
            code="too_many_saves",
            status_code=429,
        )


async def _audit(
    session: AsyncSession,
    request: Request,
    principal: Principal,
    enrolment: Enrolment,
    action: str,
    after: dict[str, Any] | None = None,
) -> None:
    """Audit entries record keys and counts only, never the student's text."""
    await audit.record(
        session,
        action=action,
        entity_type="enrolment",
        entity_id=enrolment.id,
        actor_id=principal.id,
        actor_role=UserRole.STUDENT,
        after=after,
        ip_address=client_ip(request),
    )


def _field_error(field: str, exc: TextError) -> ValidationFailedError:
    return ValidationFailedError(
        exc.message,
        code=exc.code,
        errors=[{"field": field, "code": exc.code, "message": exc.message}],
    )


def _clean(field: str, raw: str, max_chars: int) -> str:
    try:
        return clean_text(raw, max_chars=max_chars)
    except TextError as exc:
        raise _field_error(field, exc) from exc


def _clean_line(field: str, raw: str, max_chars: int) -> str:
    try:
        return clean_text(raw, max_chars=max_chars, multiline=False)
    except TextError as exc:
        raise _field_error(field, exc) from exc


# --- serialisers --------------------------------------------------------------------------------


def _content() -> dict[str, Any]:
    return {
        "modules": [
            {
                "number": m.number,
                "key": m.key,
                "title": m.title,
                "summary": m.summary,
                "intro": list(m.intro),
                "lessons": [
                    {
                        "key": lesson.key,
                        "title": lesson.title,
                        "points": list(lesson.points),
                        "appropriate": list(lesson.appropriate),
                        "inappropriate": list(lesson.inappropriate),
                    }
                    for lesson in m.lessons
                ],
            }
            for m in content.MODULES
        ],
        "items": [
            {
                "key": i.key,
                "module": i.module,
                "group": i.group,
                "title": i.title,
                "prompt": i.prompt,
                "min_words": i.min_words,
                "max_words": i.max_words,
                "hint": i.hint,
                "example": i.example,
                "original": i.original,
                "has_question": i.has_question,
                "allows_reflection": i.allows_reflection,
                "target_seconds": i.target_seconds,
            }
            for i in content.ITEMS
        ],
        "checks": [{"key": c.key, "module": c.module, "label": c.label} for c in content.CHECKS],
        "story_fields": [
            {
                "key": f.key,
                "label": f.label,
                "prompt": f.prompt,
                "min_words": f.min_words,
                "max_chars": f.max_chars,
            }
            for f in content.STORY_FIELDS
        ],
        "story_example": content.STORY_EXAMPLE,
        "interview_groups": [
            {"key": g, "label": content.INTERVIEW_GROUP_LABEL[g]} for g in content.INTERVIEW_GROUPS
        ],
        "exercises": [{"key": k, "label": v} for k, v in content.EXERCISES.items()],
        "speaking_dimensions": [
            {"key": k, "label": v} for k, v in content.SPEAKING_DIMENSIONS.items()
        ],
        "assessment_dimensions": [
            {"key": k, "label": v} for k, v in content.ASSESSMENT_DIMENSIONS.items()
        ],
        "baseline_explanation": content.BASELINE_EXPLANATION,
        "words_per_minute": content.WORDS_PER_MINUTE,
        "limits": {
            "question_words": [content.QUESTION_MIN_WORDS, content.QUESTION_MAX_WORDS],
            "reflection_max_words": content.REFLECTION_MAX_WORDS,
            "session_seconds": [content.SESSION_DURATION_MIN, content.SESSION_DURATION_MAX],
            "session_reflection_words": [
                content.SESSION_REFLECTION_MIN_WORDS,
                content.SESSION_REFLECTION_MAX_WORDS,
            ],
            "assessment_note_chars": content.ASSESSMENT_NOTE_MAX,
        },
        "overclaim_phrases": list(content.OVERCLAIM_PHRASES),
        "humility_hint": content.HUMILITY_HINT,
        "job_ready_note": content.JOB_READY_NOTE,
    }


def _hints(*texts: str | None) -> list[str]:
    found: list[str] = []
    for t in texts:
        for p in overclaim_phrases(t or "", content.OVERCLAIM_PHRASES):
            if p not in found:
                found.append(p)
    return found


def _response_out(item: content.Item, row: Phase4Response) -> dict[str, Any]:
    words = word_count(row.response)
    problem = status.item_problem(item, row)
    return {
        "question": row.question,
        "response": row.response,
        "reflection": row.reflection,
        "words": words,
        "estimated_seconds": speaking_seconds(words, content.WORDS_PER_MINUTE),
        "valid": problem is None,
        "problem": problem,
        "hints": _hints(row.question, row.response, row.reflection),
        "updated_at": row.updated_at,
    }


def _story_out(
    story: Phase4ProjectStory | None, repos: dict[tuple[RepoCategory, int], Any]
) -> dict[str, Any] | None:
    if story is None:
        return None
    review = status.story_review(story, repos)
    repo = repos.get((story.category, story.repo_slot)) if story.repo_slot else None
    fields = {f.key: getattr(story, f.key) for f in content.STORY_FIELDS}
    return {
        "category": story.category.value,
        "repo_slot": story.repo_slot,
        "repository": {"title": repo.title, "url": repo.url} if repo is not None else None,
        "fields": fields,
        "honesty_confirmed": story.honesty_confirmed_at is not None,
        "hints": _hints(*fields.values()),
        "updated_at": story.updated_at,
        **review,
    }


def _session_out(s: Phase4PracticeSession) -> dict[str, Any]:
    return {
        "id": str(s.id),
        "exercise_key": s.exercise_key,
        "exercise": content.EXERCISES.get(s.exercise_key, s.exercise_key),
        "duration_seconds": s.duration_seconds,
        "ratings": {c: getattr(s, c) for c in SPEAKING_COLUMNS},
        "reflection": s.reflection,
        "created_at": s.created_at,
    }


def _assessment_out(a: Phase4SelfAssessment | None) -> dict[str, Any] | None:
    if a is None:
        return None
    return {
        "ratings": {c: getattr(a, c) for c in ASSESSMENT_COLUMNS},
        "note": a.note,
        "confirmed_at": a.confirmed_at,
        "updated_at": a.updated_at,
        "locked": a.kind is AssessmentKind.BASELINE,
    }


async def _params(session: AsyncSession) -> dict[str, dict[str, Any]]:
    rows = (
        await session.execute(
            select(PhaseRequirement).where(
                PhaseRequirement.phase_number == 4, PhaseRequirement.is_active.is_(True)
            )
        )
    ).scalars()
    return {r.evaluator: dict(r.params or {}) for r in rows}


async def _overview(
    session: AsyncSession, enrolment: Enrolment, row: StudentPhaseProgress, settings: Settings
) -> dict[str, Any]:
    state = await status.load_state(session, enrolment.id)
    results = status.all_results(state, await _params(session))
    requirements = await requirements_for_display(session, row)
    sessions = (
        await session.execute(
            select(Phase4PracticeSession)
            .where(Phase4PracticeSession.enrolment_id == enrolment.id)
            .order_by(Phase4PracticeSession.created_at.desc())
            .limit(SESSIONS_LISTED)
        )
    ).scalars()
    checks = (
        await session.execute(
            select(Phase4Check.check_key).where(Phase4Check.enrolment_id == enrolment.id)
        )
    ).scalars()
    completed = row.status is PhaseStatus.COMPLETED
    eligible = row.status in COMPLETABLE
    all_met = bool(requirements) and all(r["met"] for r in requirements if r["is_mandatory"])
    modules_done = sum(1 for r in results.values() if r.met)
    if completed:
        submission = {
            "state": "completed",
            "message": "Phase 4 is complete. " + content.JOB_READY_NOTE,
        }
    elif not all_met:
        submission = {
            "state": "incomplete",
            "message": f"{modules_done} of 6 modules are complete. Finish the rest to submit.",
        }
    elif not eligible:
        submission = {
            "state": "ready_not_eligible",
            "message": "All six modules are complete. Phase 4 can be submitted once it is "
            "unlocked in the phase sequence (it is open for testing, not yet unlocked).",
        }
    else:
        submission = {"state": "ready", "message": "All six modules are complete. Submit Phase 4."}
    titles = {m.key: m.title for m in content.MODULES}
    return {
        "access_policy": settings.phase_access_policy,
        "phase": {
            "status": row.status.value,
            "completed_at": row.completed_at,
            "completed_by_validation": row.completion_mode is not None
            and row.completion_mode.value == "automated_validation",
            "eligible_for_completion": eligible,
        },
        "editable": not completed,
        "content": _content(),
        "responses": {
            key: _response_out(content.ITEMS_BY_KEY[key], r)
            for key, r in state.responses.items()
            if key in content.ITEMS_BY_KEY
        },
        "stories": {c.value: _story_out(state.stories.get(c), state.repos) for c in RepoCategory},
        "project_options": _project_options(state.repos),
        "practice_sessions": [_session_out(s) for s in sessions],
        "practice_session_count": state.session_count,
        "checks": sorted(k for k in checks if k in content.CHECK_KEYS),
        "assessments": {k.value: _assessment_out(state.assessments.get(k)) for k in AssessmentKind},
        "modules": [
            {
                "key": key,
                "title": titles[key],
                "met": r.met,
                "current": r.current,
                "target": r.target,
                "problems": list(r.problems),
            }
            for key, r in results.items()
        ],
        "requirements": requirements,
        "submission": submission,
        "interview_job": _job_out(state.responses),
        "storage_note": "Only your written text, ratings, practice log and target job are saved. "
        "Voice recordings stay in this browser and are never uploaded, and timers run only in "
        "your browser.",
        "rules_version": RULES_VERSION,
    }


def _job_out(responses: dict[str, Phase4Response]) -> dict[str, Any] | None:
    """Step 1 of Interview Preparation: the saved target job, or None when no role is saved."""
    rows = {name: responses.get(key) for name, key in content.JOB_KEYS.items()}
    role = rows["role"]
    if role is None:
        return None
    out: dict[str, Any] = {name: (r.response if r else "") for name, r in rows.items()}
    out["updated_at"] = max(r.updated_at for r in rows.values() if r is not None)
    return out


def _project_options(
    repos: dict[tuple[RepoCategory, int], Any],
) -> dict[str, list[dict[str, Any]]]:
    out: dict[str, list[dict[str, Any]]] = {c.value: [] for c in RepoCategory}
    for (category, slot), r in sorted(repos.items(), key=lambda kv: (kv[0][0].value, kv[0][1])):
        out[category.value].append({"slot": slot, "title": r.title, "url": r.url})
    return out


async def _fresh(session: AsyncSession, principal: Principal, settings: Settings) -> dict[str, Any]:
    session.expire_all()
    enrolment, row = await _enrolment_and_row(session, principal.id)
    if row is None:  # pragma: no cover - checked by _context
        raise NotFoundError("Phase 4 not found.")
    view = await _overview(session, enrolment, row, settings)
    if view["editable"]:
        await _notify_modules(session, principal.id, enrolment.id, view["modules"])
    return view


MODULE_PAGES = {
    "introduction": "introduction",
    "project_stories": "project-stories",
    "speaking": "speaking",
    "professional": "professional",
    "interview": "interview",
    "showcase": "showcase",
}


async def _notify_modules(
    session: AsyncSession,
    student_id: uuid.UUID,
    enrolment_id: uuid.UUID,
    modules: list[dict[str, Any]],
) -> None:
    """After a saved change: notify once per module the first time it is complete."""
    prefix = f"module:{enrolment_id}:"
    done = [m for m in modules if m["met"]]
    if not done:
        return
    sent = set(
        (
            await session.execute(
                select(Notification.dedupe_key).where(
                    Notification.user_id == student_id,
                    Notification.dedupe_key.like(f"{prefix}%"),
                )
            )
        ).scalars()
    )
    new = [m for m in done if f"{prefix}{m['key']}" not in sent]
    for m in new:
        await notifications.notify(
            session,
            student_id,
            notifications.Kind.MODULE_COMPLETE,
            f"{m['title']} complete",
            f"{len(done)} of {len(modules)} Phase 4 modules are complete."
            + (" Submit Phase 4 from its overview." if len(done) == len(modules) else ""),
            dedupe_key=f"{prefix}{m['key']}",
            link=f"/student/phase-4/{MODULE_PAGES.get(m['key'], '')}".rstrip("/"),
            phase=4,
            data={"module": m["key"]},
        )
    if new:
        await notifications.commit_after_event(session)


# --- routes: overview ---------------------------------------------------------------------------


@student_router.get("")
async def overview(
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment, row = await _context(session, principal, settings)
    return await _overview(session, enrolment, row, settings)


@student_router.get("/project-options")
async def project_options(
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment, _row = await _context(session, principal, settings)
    _stories, repos = await status.load_stories(session, enrolment.id)
    return {"categories": _project_options(repos)}


# --- routes: written responses ------------------------------------------------------------------


class ResponseIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    response: str = Field(max_length=RESPONSE_MAX * 2)
    question: str | None = Field(default=None, max_length=QUESTION_MAX * 2)
    reflection: str | None = Field(default=None, max_length=REFLECTION_MAX * 2)


def _item(item_key: str) -> content.Item:
    item = content.ITEMS_BY_KEY.get(item_key)
    if item is None:
        raise NotFoundError("Unknown item.")
    return item


@student_router.put("/responses/{item_key}")
async def save_response(
    item_key: str,
    body: ResponseIn,
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    """Save one written answer. Length and plain-text rules are enforced on every save."""
    item = _item(item_key)
    enrolment, _row = await _context(session, principal, settings, write=True)
    await _rate_limit(session, principal.id)
    errors: list[dict[str, str]] = []

    def check(field: str, raw: str | None, max_chars: int, lo: int, hi: int, label: str) -> str:
        try:
            text = clean_text(raw or "", max_chars=max_chars)
        except TextError as exc:
            errors.append({"field": field, "code": exc.code, "message": exc.message})
            return ""
        err = check_words(text, lo, hi, label)
        if err is not None:
            errors.append({"field": field, "code": err.code, "message": err.message})
        return text

    response = check("response", body.response, RESPONSE_MAX, item.min_words, item.max_words,
                     item.title)  # fmt: skip
    question = None
    if item.has_question:
        question = check("question", body.question, QUESTION_MAX, content.QUESTION_MIN_WORDS,
                         content.QUESTION_MAX_WORDS, "Question")  # fmt: skip
    elif body.question:
        errors.append({"field": "question", "code": "not_allowed",
                       "message": "This item does not take a question."})  # fmt: skip
    reflection = None
    if body.reflection and body.reflection.strip():
        if not item.allows_reflection:
            errors.append({"field": "reflection", "code": "not_allowed",
                           "message": "This item does not take a reflection."})  # fmt: skip
        else:
            reflection = check("reflection", body.reflection, REFLECTION_MAX, 1,
                               content.REFLECTION_MAX_WORDS, "Reflection") or None  # fmt: skip
    if errors:
        raise ValidationFailedError(errors[0]["message"], code=errors[0]["code"], errors=errors)

    existing = await session.get(Phase4Response, (enrolment.id, item.key))
    if existing is None:
        session.add(
            Phase4Response(
                enrolment_id=enrolment.id, item_key=item.key, student_id=principal.id,
                question=question, response=response, reflection=reflection,
            )
        )  # fmt: skip
    else:
        existing.question, existing.response, existing.reflection = question, response, reflection
    await _audit(session, request, principal, enrolment, "phase4.response_saved",
                 {"item": item.key, "words": word_count(response)})  # fmt: skip
    await session.commit()
    return await _fresh(session, principal, settings)


@student_router.delete("/responses/{item_key}")
async def clear_response(
    item_key: str,
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    item = _item(item_key)
    enrolment, _row = await _context(session, principal, settings, write=True)
    await _rate_limit(session, principal.id)
    result = await session.execute(
        delete(Phase4Response).where(
            Phase4Response.enrolment_id == enrolment.id, Phase4Response.item_key == item.key
        )
    )
    if getattr(result, "rowcount", 0):
        await _audit(session, request, principal, enrolment, "phase4.response_cleared",
                     {"item": item.key})  # fmt: skip
    await session.commit()
    return await _fresh(session, principal, settings)


# --- routes: Interview Preparation, Step 1 (target job) ----------------------------------------


class JobIn(BaseModel):
    """Only the target job is stored. Interview questions and answers never reach the server."""

    model_config = ConfigDict(extra="forbid")
    role: str = Field(max_length=1000)
    company: str = Field(default="", max_length=1000)
    description: str = Field(default="", max_length=8000)
    details: str = Field(default="", max_length=4000)
    link: str = Field(default="", max_length=2000)


def _job_link(raw: str) -> str:
    link = raw.strip()
    if not link:
        return ""
    parts = urlsplit(link)
    if (
        parts.scheme not in ("https", "http")
        or not parts.netloc
        or any(ch.isspace() for ch in link)
        or len(link) > content.JOB_MAX["link"]
    ):
        raise ValidationFailedError(
            "Enter a full link that starts with https://, or leave it empty.",
            code="invalid_link",
            errors=[{"field": "link", "code": "invalid_link",
                     "message": "Enter a full link that starts with https://, or leave it empty."}],
        )  # fmt: skip
    return link


@student_router.put("/interview-prep/job")
async def save_job(
    body: JobIn,
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    """Save Step 1. The role is required (2 to 150 characters); every other field is optional
    and an empty field removes what was saved before."""
    enrolment, _row = await _context(session, principal, settings, write=True)
    await _rate_limit(session, principal.id)
    values: dict[str, str] = {}
    for name, max_chars, multiline in content.JOB_FIELDS:
        raw = getattr(body, name)
        values[name] = (
            _job_link(raw) if name == "link"
            else _clean(name, raw, max_chars) if multiline
            else _clean_line(name, raw, max_chars)
        )  # fmt: skip
    if len(values["role"]) < content.JOB_ROLE_MIN:
        message = "Enter the job role you are preparing for, for example Data Analyst."
        raise ValidationFailedError(
            message, code="required",
            errors=[{"field": "role", "code": "required", "message": message}],
        )  # fmt: skip
    for name, text in values.items():
        key = content.JOB_KEYS[name]
        existing = await session.get(Phase4Response, (enrolment.id, key))
        if not text:
            if existing is not None:
                await session.delete(existing)
        elif existing is None:
            session.add(Phase4Response(enrolment_id=enrolment.id, item_key=key,
                                       student_id=principal.id, response=text))  # fmt: skip
        else:
            existing.response = text
    await _audit(session, request, principal, enrolment, "phase4.job_saved",
                 {"fields": sorted(n for n, t in values.items() if t)})  # fmt: skip
    await session.commit()
    return await _fresh(session, principal, settings)


@student_router.delete("/interview-prep/job")
async def clear_job(
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment, _row = await _context(session, principal, settings, write=True)
    await _rate_limit(session, principal.id)
    result = await session.execute(
        delete(Phase4Response).where(
            Phase4Response.enrolment_id == enrolment.id,
            Phase4Response.item_key.in_(tuple(content.JOB_KEYS.values())),
        )
    )
    if getattr(result, "rowcount", 0):
        await _audit(session, request, principal, enrolment, "phase4.job_cleared")
    await session.commit()
    return await _fresh(session, principal, settings)


# --- routes: project stories --------------------------------------------------------------------


class StoryIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    repo_slot: int = Field(ge=1, le=10)
    honesty_confirmed: bool = False
    what: str = Field(default="", max_length=4000)
    why: str = Field(default="", max_length=4000)
    who: str = Field(default="", max_length=4000)
    when_text: str = Field(default="", max_length=4000)
    where_text: str = Field(default="", max_length=4000)
    how: str = Field(default="", max_length=4000)
    problem: str = Field(default="", max_length=4000)
    dataset_source: str = Field(default="", max_length=4000)
    tools: str = Field(default="", max_length=4000)
    methodology: str = Field(default="", max_length=4000)
    challenges: str = Field(default="", max_length=4000)
    solutions: str = Field(default="", max_length=4000)
    results: str = Field(default="", max_length=4000)
    limitations: str = Field(default="", max_length=4000)
    improvements: str = Field(default="", max_length=4000)


@student_router.put("/project-stories/{category}")
async def save_story(
    category: RepoCategory,
    body: StoryIn,
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    """Create or update the story for one category. Drafts may be saved; completeness is judged
    by the module status. Re-selecting the repository reconnects a story that needs review."""
    enrolment, _row = await _context(session, principal, settings, write=True)
    await _rate_limit(session, principal.id)
    _stories, repos = await status.load_stories(session, enrolment.id)
    repo = repos.get((category, body.repo_slot))
    if repo is None:
        msg = (
            f"Choose one of your own {CATEGORY_LABEL[category]} repositories from Phase 3 "
            f"(slot {body.repo_slot} is empty)."
        )
        raise ValidationFailedError(
            msg, code="repository_not_found",
            errors=[{"field": "repo_slot", "code": "repository_not_found", "message": msg}],
        )  # fmt: skip
    cleaned: dict[str, str] = {}
    errors: list[dict[str, str]] = []
    for f in content.STORY_FIELDS:
        try:
            cleaned[f.key] = clean_text(getattr(body, f.key), max_chars=f.max_chars)
        except TextError as exc:
            message = f"{f.label}: {exc.message}"
            errors.append({"field": f.key, "code": exc.code, "message": message})
    if errors:
        raise ValidationFailedError(errors[0]["message"], code=errors[0]["code"], errors=errors)

    story = (
        await session.execute(
            select(Phase4ProjectStory).where(
                Phase4ProjectStory.enrolment_id == enrolment.id,
                Phase4ProjectStory.category == category,
            )
        )
    ).scalar_one_or_none()
    if story is None:
        story = Phase4ProjectStory(
            enrolment_id=enrolment.id, student_id=principal.id, category=category,
            repo_slot=body.repo_slot, repo_key=repo.repo_key,
        )  # fmt: skip
        session.add(story)
    story.repo_slot, story.repo_key = body.repo_slot, repo.repo_key
    for key, value in cleaned.items():
        setattr(story, key, value)
    if body.honesty_confirmed:
        story.honesty_confirmed_at = story.honesty_confirmed_at or datetime.now(UTC)
    else:
        story.honesty_confirmed_at = None
    await _audit(session, request, principal, enrolment, "phase4.story_saved",
                 {"category": category.value, "repo_slot": body.repo_slot,
                  "words": sum(word_count(v) for v in cleaned.values())})  # fmt: skip
    try:
        await session.commit()
    except IntegrityError as exc:  # the Phase 3 slot was cleared concurrently
        await session.rollback()
        raise ConflictError(
            "That repository was just changed in Phase 3. Reload and choose again.",
            code="repository_changed",
        ) from exc
    return await _fresh(session, principal, settings)


@student_router.delete("/project-stories/{category}")
async def clear_story(
    category: RepoCategory,
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment, _row = await _context(session, principal, settings, write=True)
    await _rate_limit(session, principal.id)
    result = await session.execute(
        delete(Phase4ProjectStory).where(
            Phase4ProjectStory.enrolment_id == enrolment.id,
            Phase4ProjectStory.category == category,
        )
    )
    if getattr(result, "rowcount", 0):
        await _audit(session, request, principal, enrolment, "phase4.story_cleared",
                     {"category": category.value})  # fmt: skip
    await session.commit()
    return await _fresh(session, principal, settings)


# --- routes: speaking practice ------------------------------------------------------------------


class SpeakingRatings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pace: int = Field(ge=1, le=5)
    tone: int = Field(ge=1, le=5)
    clarity: int = Field(ge=1, le=5)
    pauses: int = Field(ge=1, le=5)
    confidence: int = Field(ge=1, le=5)
    body_language: int = Field(ge=1, le=5)


class SessionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    exercise_key: str = Field(max_length=40)
    duration_seconds: int
    ratings: SpeakingRatings
    reflection: str = Field(max_length=SESSION_REFLECTION_MAX * 2)
    confirmed: bool = False


@student_router.post("/practice-sessions", status_code=201)
async def log_session(
    body: SessionIn,
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    """Log one completed practice (timer duration, self-ratings, short reflection). The timer
    runs in the browser; nothing is recorded. Requires explicit confirmation."""
    enrolment, _row = await _context(session, principal, settings, write=True)
    await _rate_limit(session, principal.id)
    errors: list[dict[str, str]] = []
    if not body.confirmed:
        errors.append({"field": "confirmed", "code": "confirmation_required",
                       "message": "Confirm that you completed this practice session."})  # fmt: skip
    if body.exercise_key not in content.EXERCISES:
        errors.append({"field": "exercise_key", "code": "unknown_exercise",
                       "message": "Choose an exercise from the list."})  # fmt: skip
    lo, hi = content.SESSION_DURATION_MIN, content.SESSION_DURATION_MAX
    if not lo <= body.duration_seconds <= hi:
        errors.append({"field": "duration_seconds", "code": "duration_out_of_range",
                       "message": f"A practice session lasts {lo} seconds to {hi // 60} "
                                  "minutes."})  # fmt: skip
    reflection = ""
    try:
        reflection = clean_text(body.reflection, max_chars=SESSION_REFLECTION_MAX)
        err = check_words(
            reflection, content.SESSION_REFLECTION_MIN_WORDS,
            content.SESSION_REFLECTION_MAX_WORDS, "Reflection",
        )  # fmt: skip
        if err is not None:
            errors.append({"field": "reflection", "code": err.code, "message": err.message})
    except TextError as exc:
        errors.append({"field": "reflection", "code": exc.code, "message": exc.message})
    if errors:
        raise ValidationFailedError(errors[0]["message"], code=errors[0]["code"], errors=errors)
    session.add(
        Phase4PracticeSession(
            enrolment_id=enrolment.id, student_id=principal.id,
            exercise_key=body.exercise_key, duration_seconds=body.duration_seconds,
            reflection=reflection, confirmed_at=datetime.now(UTC),
            **body.ratings.model_dump(),
        )
    )  # fmt: skip
    await _audit(session, request, principal, enrolment, "phase4.session_logged",
                 {"exercise": body.exercise_key, "seconds": body.duration_seconds})  # fmt: skip
    await session.commit()
    return await _fresh(session, principal, settings)


@student_router.delete("/practice-sessions/{session_id}")
async def delete_session(
    session_id: uuid.UUID,
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    enrolment, _row = await _context(session, principal, settings, write=True)
    await _rate_limit(session, principal.id)
    result = await session.execute(
        delete(Phase4PracticeSession).where(
            Phase4PracticeSession.id == session_id,
            Phase4PracticeSession.enrolment_id == enrolment.id,
        )
    )
    if not getattr(result, "rowcount", 0):
        raise NotFoundError("Practice session not found.")
    await _audit(session, request, principal, enrolment, "phase4.session_deleted")
    await session.commit()
    return await _fresh(session, principal, settings)


# --- routes: optional checklist ticks -----------------------------------------------------------


def _check_key(check_key: str) -> str:
    if check_key not in content.CHECK_KEYS:
        raise NotFoundError("Unknown checklist item.")
    return check_key


@student_router.post("/checks/{check_key}")
async def tick(
    check_key: str,
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    key = _check_key(check_key)
    enrolment, _row = await _context(session, principal, settings, write=True)
    await _rate_limit(session, principal.id)
    if await session.get(Phase4Check, (enrolment.id, key)) is None:
        session.add(Phase4Check(enrolment_id=enrolment.id, check_key=key, student_id=principal.id))
        await _audit(session, request, principal, enrolment, "phase4.check_ticked", {"check": key})
        await session.commit()
    return await _fresh(session, principal, settings)


@student_router.delete("/checks/{check_key}")
async def untick(
    check_key: str,
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    key = _check_key(check_key)
    enrolment, _row = await _context(session, principal, settings, write=True)
    await _rate_limit(session, principal.id)
    result = await session.execute(
        delete(Phase4Check).where(
            Phase4Check.enrolment_id == enrolment.id, Phase4Check.check_key == key
        )
    )
    if getattr(result, "rowcount", 0):
        await _audit(
            session, request, principal, enrolment, "phase4.check_unticked", {"check": key}
        )
    await session.commit()
    return await _fresh(session, principal, settings)


# --- routes: self-assessments -------------------------------------------------------------------


class AssessmentRatings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    introduce_self: int = Field(ge=1, le=5)
    explain_projects: int = Field(ge=1, le=5)
    speak_confidently: int = Field(ge=1, le=5)
    explain_simply: int = Field(ge=1, le=5)
    answer_questions: int = Field(ge=1, le=5)
    present_honestly: int = Field(ge=1, le=5)


class AssessmentIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ratings: AssessmentRatings
    note: str | None = Field(default=None, max_length=content.ASSESSMENT_NOTE_MAX * 2)
    confirmed: bool = False


@student_router.put("/self-assessments/{kind}")
async def save_assessment(
    kind: AssessmentKind,
    body: AssessmentIn,
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    """The baseline is saved once, with explicit confirmation, and is then immutable. The final
    assessment uses the same six dimensions, needs the baseline first and can be edited until
    Phase 4 is complete."""
    enrolment, _row = await _context(session, principal, settings, write=True)
    await _rate_limit(session, principal.id)
    note = _clean("note", body.note or "", content.ASSESSMENT_NOTE_MAX) or None
    existing = await status.load_assessments(session, enrolment.id)
    ratings = body.ratings.model_dump()
    if kind is AssessmentKind.BASELINE:
        if AssessmentKind.BASELINE in existing:
            raise ConflictError(
                "Your starting-point self-assessment is already saved and cannot be changed.",
                code="baseline_locked",
            )
        if not body.confirmed:
            msg = "Confirm that this is your starting point before saving it."
            raise ValidationFailedError(
                msg, code="confirmation_required",
                errors=[{"field": "confirmed", "code": "confirmation_required", "message": msg}],
            )  # fmt: skip
        session.add(
            Phase4SelfAssessment(
                enrolment_id=enrolment.id, kind=kind, student_id=principal.id, note=note,
                confirmed_at=datetime.now(UTC), **ratings,
            )
        )  # fmt: skip
    else:
        if AssessmentKind.BASELINE not in existing:
            raise ConflictError(
                "Complete your starting-point self-assessment first.", code="baseline_required"
            )
        final = existing.get(AssessmentKind.FINAL)
        if final is None:
            session.add(
                Phase4SelfAssessment(
                    enrolment_id=enrolment.id, kind=kind, student_id=principal.id, note=note,
                    confirmed_at=datetime.now(UTC) if body.confirmed else None, **ratings,
                )
            )  # fmt: skip
        else:
            for k, v in ratings.items():
                setattr(final, k, v)
            final.note = note
            final.confirmed_at = datetime.now(UTC) if body.confirmed else final.confirmed_at
    await _audit(session, request, principal, enrolment, "phase4.self_assessment_saved",
                 {"kind": kind.value})  # fmt: skip
    try:
        await session.commit()
    except IntegrityError as exc:  # a concurrent baseline save
        await session.rollback()
        raise ConflictError(
            "Your starting-point self-assessment is already saved and cannot be changed.",
            code="baseline_locked",
        ) from exc
    return await _fresh(session, principal, settings)


# --- route: submit ------------------------------------------------------------------------------


@student_router.post("/submit")
async def submit(
    request: Request,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    """Re-validate all six module requirements and complete Phase 4 through the phase engine,
    only when the phase is eligible (unlocked in the sequence). Never forces a status."""
    enrolment, row = await _context(session, principal, settings, write=True, lock=True)
    state = await status.load_state(session, enrolment.id)
    results = status.all_results(state, await _params(session))
    problems = [(key, p) for key, r in results.items() for p in r.problems]
    if problems:
        raise ConflictError(
            f"{sum(1 for r in results.values() if not r.met)} of 6 modules still need work.",
            code="requirements_not_met",
            errors=[{"field": key, "message": p} for key, p in problems],
        )
    if row.status not in COMPLETABLE:
        raise ConflictError(
            "All six modules are complete, but Phase 4 is not unlocked in the phase sequence "
            "yet, so it cannot be completed. It is open for testing only.",
            code="phase_not_unlocked",
        )
    try:
        await phases.complete_by_validation(session, principal.id, 4, evidence_id=enrolment.id)
    except (phases.RequirementsNotMetError, phases.PhaseStateError) as exc:
        await session.rollback()
        raise ConflictError(exc.detail, code="requirements_not_met") from exc
    await _audit(session, request, principal, enrolment, "phase4.submitted",
                 {"modules": 6, "rules_version": RULES_VERSION})  # fmt: skip
    await session.commit()
    return await _fresh(session, principal, settings)


# --- staff (read-only API) ----------------------------------------------------------------------


@staff_router.get("/{student_id}/phase-4")
async def staff_overview(
    student_id: uuid.UUID,
    principal: Principal = Depends(staff),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    await ensure_student_in_scope(session, principal, student_id)
    enrolment, row = await _enrolment_and_row(session, student_id)
    if row is None:
        raise NotFoundError("Phase 4 not found.")
    return await _overview(session, enrolment, row, settings)
