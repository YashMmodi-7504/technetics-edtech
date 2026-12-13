"""Phase 4 (Communication Skills) module status, computed from the database.

One source of truth for the student overview, the six requirement evaluators and submit-time
revalidation: every stored answer is re-checked with the same rules used when it was saved.
"""

import uuid
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.engines.phase4_rules import TextError, check_words, clean_text, word_count
from app.models.phase3 import Phase3Repository, RepoCategory
from app.models.phase4 import (
    RESPONSE_MAX,
    AssessmentKind,
    Phase4PracticeSession,
    Phase4ProjectStory,
    Phase4Response,
    Phase4SelfAssessment,
)
from app.services import phase4_content as content

DEFAULT_MIN_SESSIONS = 3


@dataclass(slots=True)
class Phase4State:
    responses: dict[str, Phase4Response] = field(default_factory=dict)
    stories: dict[RepoCategory, Phase4ProjectStory] = field(default_factory=dict)
    repos: dict[tuple[RepoCategory, int], Phase3Repository] = field(default_factory=dict)
    session_count: int = 0
    assessments: dict[AssessmentKind, Phase4SelfAssessment] = field(default_factory=dict)


async def load_responses(
    session: AsyncSession, enrolment_id: uuid.UUID
) -> dict[str, Phase4Response]:
    rows = (
        await session.execute(
            select(Phase4Response).where(Phase4Response.enrolment_id == enrolment_id)
        )
    ).scalars()
    return {r.item_key: r for r in rows}


async def load_stories(
    session: AsyncSession, enrolment_id: uuid.UUID
) -> tuple[
    dict[RepoCategory, Phase4ProjectStory], dict[tuple[RepoCategory, int], Phase3Repository]
]:
    stories = {
        s.category: s
        for s in (
            await session.execute(
                select(Phase4ProjectStory).where(Phase4ProjectStory.enrolment_id == enrolment_id)
            )
        ).scalars()
    }
    repos = {
        (r.category, r.slot): r
        for r in (
            await session.execute(
                select(Phase3Repository).where(Phase3Repository.enrolment_id == enrolment_id)
            )
        ).scalars()
    }
    return stories, repos


async def count_sessions(session: AsyncSession, enrolment_id: uuid.UUID) -> int:
    n = await session.scalar(
        select(func.count())
        .select_from(Phase4PracticeSession)
        .where(Phase4PracticeSession.enrolment_id == enrolment_id)
    )
    return n or 0


async def load_assessments(
    session: AsyncSession, enrolment_id: uuid.UUID
) -> dict[AssessmentKind, Phase4SelfAssessment]:
    rows = (
        await session.execute(
            select(Phase4SelfAssessment).where(Phase4SelfAssessment.enrolment_id == enrolment_id)
        )
    ).scalars()
    return {a.kind: a for a in rows}


async def load_state(session: AsyncSession, enrolment_id: uuid.UUID) -> Phase4State:
    stories, repos = await load_stories(session, enrolment_id)
    return Phase4State(
        responses=await load_responses(session, enrolment_id),
        stories=stories,
        repos=repos,
        session_count=await count_sessions(session, enrolment_id),
        assessments=await load_assessments(session, enrolment_id),
    )


# --- item and story checks ----------------------------------------------------------------------


def item_problem(item: content.Item, row: Phase4Response | None) -> str | None:
    """None when the stored answer is valid; otherwise a message for the student."""
    if row is None:
        return f"{item.title}: not written yet."
    try:
        text = clean_text(row.response, max_chars=RESPONSE_MAX)
    except TextError as exc:
        return f"{item.title}: {exc.message}"
    err = check_words(text, item.min_words, item.max_words, item.title)
    if err is not None:
        return err.message
    if item.has_question:
        q = check_words(
            row.question or "", content.QUESTION_MIN_WORDS, content.QUESTION_MAX_WORDS,
            f"{item.title} (question)",
        )  # fmt: skip
        if q is not None:
            return q.message
    if row.reflection and word_count(row.reflection) > content.REFLECTION_MAX_WORDS:
        return f"{item.title}: keep the reflection to {content.REFLECTION_MAX_WORDS} words."
    return None


def story_review(
    story: Phase4ProjectStory | None, repos: dict[tuple[RepoCategory, int], Any]
) -> dict[str, Any]:
    """Status of one project story: missing, incomplete, needs_review or complete."""
    if story is None:
        return {"status": "missing", "missing_fields": [], "review_reason": None}
    review_reason = None
    if story.repo_slot is None:
        review_reason = (
            "The Phase 3 repository for this story was removed. Choose a repository again."
        )
    else:
        repo = repos.get((story.category, story.repo_slot))
        if repo is None:
            review_reason = "The linked Phase 3 repository no longer exists. Choose it again."
        elif repo.repo_key != story.repo_key:
            review_reason = (
                "The repository in this Phase 3 slot was replaced. Review your story and "
                "confirm the repository again."
            )
    missing: list[str] = []
    for f in content.STORY_FIELDS:
        value = getattr(story, f.key) or ""
        try:
            clean_text(value, max_chars=f.max_chars)
        except TextError:
            missing.append(f.key)
            continue
        if word_count(value) < f.min_words:
            missing.append(f.key)
    if review_reason is not None:
        status = "needs_review"
    elif missing or story.honesty_confirmed_at is None:
        status = "incomplete"
    else:
        status = "complete"
    return {"status": status, "missing_fields": missing, "review_reason": review_reason}


# --- module results -----------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class ModuleResult:
    met: bool
    current: int
    target: int
    problems: tuple[str, ...] = ()


def _items_result(items: tuple[content.Item, ...], responses: dict[str, Any]) -> ModuleResult:
    problems = [p for i in items if (p := item_problem(i, responses.get(i.key))) is not None]
    return ModuleResult(not problems, len(items) - len(problems), len(items), tuple(problems))


def introductions(state: Phase4State) -> ModuleResult:
    return _items_result(content.INTRODUCTIONS, state.responses)


def project_stories(state: Phase4State) -> ModuleResult:
    problems: list[str] = []
    done = 0
    for c in RepoCategory:
        label = {"sql": "SQL", "python": "Python", "power_bi": "Power BI"}[c.value]
        r = story_review(state.stories.get(c), state.repos)
        if r["status"] == "complete":
            done += 1
        elif r["status"] == "missing":
            problems.append(f"{label} project story: not started.")
        elif r["status"] == "needs_review":
            problems.append(f"{label} project story: {r['review_reason']}")
        else:
            problems.append(
                f"{label} project story: complete every field and confirm the results are your own."
            )
    return ModuleResult(done == 3, done, 3, tuple(problems))


def speaking(state: Phase4State, params: dict[str, Any]) -> ModuleResult:
    target = int(params.get("min_sessions", DEFAULT_MIN_SESSIONS))
    met = state.session_count >= target
    problems = () if met else (f"Log {target - state.session_count} more practice session(s).",)
    return ModuleResult(met, min(state.session_count, target), target, problems)


def professional(state: Phase4State) -> ModuleResult:
    return _items_result(content.REWRITES, state.responses)


def interview(state: Phase4State, params: dict[str, Any]) -> ModuleResult:
    """Interview Preparation is met once the target job role is saved (Step 1). Questions and
    answers are prepared outside the platform and never stored. `params` is accepted for the
    shared evaluator signature; the old `per_group` setting no longer applies."""
    del params
    row = state.responses.get(content.JOB_KEYS["role"])
    if row is not None and job_role_valid(row.response):
        return ModuleResult(True, 1, 1, ())
    return ModuleResult(False, 0, 1, ("Save your job details in Interview Preparation, Step 1.",))


def job_role_valid(raw: str) -> bool:
    try:
        text = clean_text(raw, max_chars=content.JOB_MAX["role"], multiline=False)
    except TextError:
        return False
    return len(text) >= content.JOB_ROLE_MIN


def showcase(state: Phase4State) -> ModuleResult:
    items = content.OUTLINE + content.QA_PREP
    base = _items_result(items, state.responses)
    problems = list(base.problems)
    current = base.current
    for kind, label in (
        (AssessmentKind.BASELINE, "Starting-point self-assessment"),
        (AssessmentKind.FINAL, "Final self-assessment"),
    ):
        if kind in state.assessments:
            current += 1
        else:
            problems.append(f"{label}: not completed yet.")
    target = len(items) + 2
    return ModuleResult(not problems, current, target, tuple(problems))


def all_results(
    state: Phase4State, params: dict[str, dict[str, Any]] | None = None
) -> dict[str, ModuleResult]:
    p = params or {}
    return {
        "introduction": introductions(state),
        "project_stories": project_stories(state),
        "speaking": speaking(state, p.get("phase4_speaking_practice", {})),
        "professional": professional(state),
        "interview": interview(state, p.get("phase4_interview", {})),
        "showcase": showcase(state),
    }
