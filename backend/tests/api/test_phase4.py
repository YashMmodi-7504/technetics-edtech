"""Phase 4 (Communication Skills) API against PostgreSQL: access policy, written responses and
their limits, project stories tied to the student's own Phase 3 repositories (needs_review when a
repository is cleared or replaced), speaking practice log with confirmation, optional checks,
immutable baseline self-assessment, rate limit, completion through the phase engine (Job Ready),
read-only after completion, isolation, CSRF and staff read-only access.

All data is synthetic test data in the test database. No files or media exist in this phase.
"""

import uuid
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

import app.api.v1.phase4 as phase4_module
from app.core.config import Settings
from app.main import create_app
from app.services import phase4_content as content
from tests.api.conftest import Harness, csrf, login
from tests.api.test_phase_access import admit

pytestmark = pytest.mark.db
API = "/api/v1"
P3 = f"{API}/student/phase-3"
P4 = f"{API}/student/phase-4"
CATEGORIES = ("sql", "python", "power_bi")
RATINGS6 = {"pace": 3, "tone": 4, "clarity": 3, "pauses": 2, "confidence": 3, "body_language": 4}
SELF6 = {
    "introduce_self": 2, "explain_projects": 2, "speak_confidently": 2,
    "explain_simply": 3, "answer_questions": 2, "present_honestly": 4,
}  # fmt: skip


@pytest.fixture
def open_client(api_settings: Settings, clean_db: None) -> Iterator[TestClient]:
    settings = api_settings.model_copy(update={"phase_access_policy": "open"})
    with TestClient(create_app(settings), raise_server_exceptions=True) as c:
        yield c


def ok(r: Any, *codes: int) -> Any:
    assert r.status_code in (codes or (200,)), (r.status_code, r.text)
    return r.json()


def words(n: int, stem: str = "word") -> str:
    return " ".join(f"{stem}{i}" for i in range(n))


def put_response(c: TestClient, key: str, response: str, **extra: Any) -> Any:
    return c.put(f"{P4}/responses/{key}", headers=csrf(c), json={"response": response, **extra})


def add_phase3_repo(c: TestClient, category: str, slot: int, url: str | None = None) -> None:
    url = url or f"https://github.com/example-student-dev/{category}-project-{slot}"
    r = c.put(f"{P3}/repositories/{category}/{slot}", headers=csrf(c),
              json={"title": f"{category} project {slot}", "url": url})  # fmt: skip
    ok(r)


def story_body(slot: int = 1, *, confirmed: bool = True, **override: str) -> dict[str, Any]:
    body: dict[str, Any] = {f.key: words(max(f.min_words, 15)) for f in content.STORY_FIELDS}
    body.update(override)
    return {"repo_slot": slot, "honesty_confirmed": confirmed, **body}


def put_story(c: TestClient, category: str, body: dict[str, Any]) -> Any:
    return c.put(f"{P4}/project-stories/{category}", headers=csrf(c), json=body)


def log_session(c: TestClient, **override: Any) -> Any:
    body = {"exercise_key": "intro_60", "duration_seconds": 75, "ratings": RATINGS6,
            "reflection": "I spoke too fast at the start; slow down next time.",
            "confirmed": True, **override}  # fmt: skip
    return c.post(f"{P4}/practice-sessions", headers=csrf(c), json=body)


def put_assessment(c: TestClient, kind: str, confirmed: bool = True, **override: Any) -> Any:
    body = {"ratings": {**SELF6, **override}, "note": None, "confirmed": confirmed}
    return c.put(f"{P4}/self-assessments/{kind}", headers=csrf(c), json=body)


def complete_everything(c: TestClient) -> None:
    for category in CATEGORIES:
        add_phase3_repo(c, category, 1)
        ok(put_story(c, category, story_body()))
    ok(put_assessment(c, "baseline"))
    for item in content.INTRODUCTIONS + content.REWRITES + content.OUTLINE:
        ok(put_response(c, item.key, words(item.min_words)))
    for item in content.QA_PREP:
        ok(put_response(c, item.key, words(item.min_words), question=words(8, "q")))
    for group in content.INTERVIEW_GROUPS:
        for item in [i for i in content.INTERVIEW if i.group == group][:4]:
            ok(put_response(c, item.key, words(item.min_words)))
    for _ in range(3):
        ok(log_session(c), 201)
    ok(put_assessment(c, "final", explain_projects=4))


def unlock_phase4(h: Harness, sid: str) -> None:
    """Test set-up: unlock Phase 4 in the sequence exactly as the phase engine would (the
    database guard requires the engine flag). The application never does this itself."""
    student = uuid.UUID(sid)  # a DO block takes no bind parameters; a parsed UUID is safe
    h.sql_as_migrator(
        "DO $$ BEGIN PERFORM set_config('app.phase_engine', 'on', true); "  # noqa: S608
        "UPDATE student_phase_progress SET status = 'in_progress', unlocked_at = now() "
        f"WHERE student_id = '{student}' AND phase_number = 4; END $$"
    )


def phase_statuses(h: Harness, sid: str) -> list[str]:
    rows = h.sql(
        "SELECT status::text FROM student_phase_progress WHERE student_id = :s ORDER BY phase_number",
        {"s": sid},
    )
    return [r[0] for r in rows]


def module(view: dict[str, Any], key: str) -> dict[str, Any]:
    return next(m for m in view["modules"] if m["key"] == key)


# --- access and shape ---------------------------------------------------------------------------


def test_sequential_policy_blocks_phase4(client: TestClient, h: Harness) -> None:
    admit(client, h, "seq4@example.com")
    r = client.get(P4)
    assert r.status_code == 403 and r.json()["code"] == "phase_not_accessible"
    r = put_response(client, "intro.30s", words(50))
    assert r.status_code == 403


def test_open_policy_overview(open_client: TestClient, h: Harness) -> None:
    sid = admit(open_client, h, "open4@example.com")
    view = ok(open_client.get(P4))
    assert view["access_policy"] == "open" and view["editable"] is True
    assert [m["key"] for m in view["content"]["modules"]] == list(content.MODULE_KEYS)
    assert len(view["content"]["items"]) == 3 + 4 + 18 + 6 + 3
    assert [r["code"] for r in view["requirements"]] == [
        "p4_introductions", "p4_project_stories", "p4_speaking_practice",
        "p4_professional_communication", "p4_interview_answers", "p4_final_showcase",
    ]  # fmt: skip
    assert not any(r["met"] for r in view["requirements"])
    assert [(m["current"], m["target"]) for m in view["modules"]] == [
        (0, 3),
        (0, 3),
        (0, 3),
        (0, 4),
        (0, 12),
        (0, 11),
    ]
    assert view["submission"]["state"] == "incomplete"
    assert view["stories"] == {"sql": None, "python": None, "power_bi": None}
    assert view["assessments"] == {"baseline": None, "final": None}
    assert "Nothing is recorded or uploaded" in view["storage_note"]
    assert "not a guarantee of employment" in view["content"]["job_ready_note"]
    assert phase_statuses(h, sid) == ["in_progress", "locked", "locked", "locked"]


def test_unauthenticated_and_missing_csrf(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "csrf4@example.com")
    r = open_client.put(f"{P4}/responses/intro.30s", json={"response": words(50)})
    assert r.status_code == 403
    open_client.cookies.clear()
    assert open_client.get(P4).status_code == 401
    assert open_client.post(f"{P4}/submit").status_code in (401, 403)


def test_no_upload_or_media_endpoints(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "nomedia4@example.com")
    for path in ("/uploads", "/files", "/recordings", "/media", "/video", "/audio"):
        assert open_client.post(f"{P4}{path}", headers=csrf(open_client)).status_code in (404, 405)
    schema = open_client.get(f"{API}/openapi.json")
    if schema.status_code == 200:
        for path, ops in schema.json()["paths"].items():
            if path.startswith("/api/v1/student/phase-4"):
                for op in ops.values():
                    body = (op.get("requestBody") or {}).get("content", {})
                    assert set(body) <= {"application/json"}, path
    r = put_response(open_client, "intro.30s", words(50), audio_url="https://x.test/a.mp3")
    assert r.status_code == 422  # unknown fields are refused


# --- written responses --------------------------------------------------------------------------


def test_introduction_word_ranges_and_persistence(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "intro4@example.com")
    for key, lo, hi in (("intro.30s", 45, 90), ("intro.60s", 100, 170), ("intro.2min", 200, 340)):
        for n, expected in ((lo - 1, 422), (lo, 200), (hi, 200), (hi + 1, 422)):
            r = put_response(open_client, key, words(n))
            assert r.status_code == expected, (key, n, r.text)
            if expected == 422:
                assert r.json()["errors"][0]["field"] == "response"
    view = ok(open_client.get(P4))
    saved = view["responses"]["intro.60s"]
    assert saved["words"] == 170 and saved["valid"] is True
    assert saved["estimated_seconds"] == round(170 * 60 / 130)
    assert module(view, "introduction")["met"] is True
    assert next(r for r in view["requirements"] if r["code"] == "p4_introductions")["met"]
    # Editing before completion is allowed; clearing removes it.
    ok(put_response(open_client, "intro.60s", words(120)))
    view = ok(open_client.delete(f"{P4}/responses/intro.60s", headers=csrf(open_client)))
    assert "intro.60s" not in view["responses"] and module(view, "introduction")["met"] is False


@pytest.mark.parametrize(
    ("text", "code"),
    [
        ("", "required"),
        ("    \n\t   ", "required"),
        ("Hello\x00 " + words(50), "invalid_characters"),
        (words(30) + " data:audio/webm;base64,GkXfo59ChoEBQveBAULygQRC", "embedded_data"),
        (words(50) + " " + "QUJD" * 50, "unbroken_text"),
    ],
)
def test_responses_reject_empty_and_non_text(
    open_client: TestClient, h: Harness, text: str, code: str
) -> None:
    admit(open_client, h, f"bad-{code}@example.com")
    r = put_response(open_client, "intro.30s", text)
    assert r.status_code == 422 and r.json()["code"] == code


def test_item_rules_questions_and_reflections(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "items4@example.com")
    assert put_response(open_client, "intro.99s", words(50)).status_code == 404
    assert put_response(open_client, "iq.technical.7", words(50)).status_code == 404
    # Interview answers take an optional reflection; introductions do not.
    out = ok(put_response(open_client, "iq.project.2", words(40), reflection="Be more specific."))
    assert out["responses"]["iq.project.2"]["reflection"] == "Be more specific."
    r = put_response(open_client, "intro.30s", words(50), reflection="no")
    assert r.status_code == 422 and r.json()["errors"][0]["field"] == "reflection"
    r = put_response(open_client, "iq.project.2", words(40), reflection=words(151))
    assert r.status_code == 422
    assert put_response(open_client, "iq.project.3", words(39)).status_code == 422
    assert put_response(open_client, "iq.project.3", words(401)).status_code == 422
    # Q&A preparation needs the student's own question; other items refuse one.
    r = put_response(open_client, "sc.qa.1", words(30))
    assert r.status_code == 422 and r.json()["errors"][0]["field"] == "question"
    ok(put_response(open_client, "sc.qa.1", words(30), question="Why did you choose this data?"))
    assert (
        put_response(open_client, "intro.30s", words(50), question="x y z a b").status_code == 422
    )


def test_overclaiming_produces_hints_not_errors(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "hints4@example.com")
    text = "I am an expert in SQL and my dashboard is 100% accurate. " + words(40)
    out = ok(put_response(open_client, "intro.30s", text))
    saved = out["responses"]["intro.30s"]
    assert saved["valid"] is True and saved["hints"] == ["expert", "100% accurate"]


# --- project stories ----------------------------------------------------------------------------


def test_story_requires_own_phase3_repository_in_the_same_category(
    open_client: TestClient, h: Harness
) -> None:
    admit(open_client, h, "story-req4@example.com")
    r = put_story(open_client, "sql", story_body())
    assert r.status_code == 422 and r.json()["code"] == "repository_not_found"
    add_phase3_repo(open_client, "python", 2)
    r = put_story(open_client, "sql", story_body(slot=2))  # slot 2 exists only for Python
    assert r.status_code == 422 and r.json()["code"] == "repository_not_found"
    view = ok(put_story(open_client, "python", story_body(slot=2)))
    story = view["stories"]["python"]
    assert story["status"] == "complete" and story["repo_slot"] == 2
    assert story["repository"]["url"] == "https://github.com/example-student-dev/python-project-2"
    assert view["project_options"]["python"] == [
        {
            "slot": 2,
            "title": "python project 2",
            "url": "https://github.com/example-student-dev/python-project-2",
        }
    ]


def test_story_drafts_completeness_and_honesty(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "story-draft4@example.com")
    add_phase3_repo(open_client, "sql", 1)
    draft = {"repo_slot": 1, "what": "A short draft"}
    story = ok(put_story(open_client, "sql", draft))["stories"]["sql"]
    assert story["status"] == "incomplete" and "why" in story["missing_fields"]
    story = ok(put_story(open_client, "sql", story_body(confirmed=False)))["stories"]["sql"]
    assert story["status"] == "incomplete" and story["missing_fields"] == []
    story = ok(put_story(open_client, "sql", story_body()))["stories"]["sql"]
    assert story["status"] == "complete" and story["honesty_confirmed"] is True
    r = put_story(open_client, "sql", story_body(results="QUJD" * 60))
    assert r.status_code == 422 and r.json()["errors"][0]["field"] == "results"
    r = put_story(open_client, "sql", {**story_body(), "attachment": "x"})
    assert r.status_code == 422
    view = ok(open_client.delete(f"{P4}/project-stories/sql", headers=csrf(open_client)))
    assert view["stories"]["sql"] is None


def test_cleared_or_replaced_repository_marks_story_needs_review(
    open_client: TestClient, h: Harness
) -> None:
    sid = admit(open_client, h, "story-review4@example.com")
    for category in CATEGORIES:
        add_phase3_repo(open_client, category, 1)
        ok(put_story(open_client, category, story_body()))
    assert module(ok(open_client.get(P4)), "project_stories")["met"] is True

    # Cleared in Phase 3: the story and its text are kept; only the link is removed.
    ok(open_client.delete(f"{P3}/repositories/sql/1", headers=csrf(open_client)))
    view = ok(open_client.get(P4))
    sql = view["stories"]["sql"]
    assert sql["status"] == "needs_review" and sql["repo_slot"] is None
    assert sql["fields"]["what"] == story_body()["what"] and "removed" in sql["review_reason"]
    assert module(view, "project_stories")["met"] is False
    assert h.sql("SELECT count(*) FROM phase4_project_stories WHERE student_id = :s",
                 {"s": sid}) == [(3,)]  # fmt: skip

    # Replaced in Phase 3 (same slot, different repository).
    add_phase3_repo(open_client, "python", 1, "https://github.com/example-student-dev/another-repo")
    python = ok(open_client.get(P4))["stories"]["python"]
    assert python["status"] == "needs_review" and "replaced" in python["review_reason"]

    # Reconnecting (re-selecting a repository) resolves the review.
    add_phase3_repo(open_client, "sql", 3)
    ok(put_story(open_client, "sql", story_body(slot=3)))
    view = ok(put_story(open_client, "python", story_body(slot=1)))
    assert view["stories"]["sql"]["status"] == "complete"
    assert view["stories"]["python"]["status"] == "complete"
    assert module(view, "project_stories")["met"] is True


def test_database_refuses_a_story_on_another_students_repository(
    open_client: TestClient, h: Harness
) -> None:
    owner = admit(open_client, h, "repo-owner4@example.com")
    add_phase3_repo(open_client, "sql", 1)
    intruder = admit(open_client, h, "repo-intruder4@example.com")
    intruder_enrolment = h.sql("SELECT id FROM enrolments WHERE student_id = :s",
                               {"s": intruder})[0][0]  # fmt: skip
    owner_enrolment = h.sql("SELECT id FROM enrolments WHERE student_id = :s", {"s": owner})[0][0]
    with pytest.raises(Exception, match="foreign key"):
        h.sql(
            "INSERT INTO phase4_project_stories (enrolment_id, student_id, category, repo_slot, "
            "repo_key) VALUES (:e, :s, 'sql', 1, 'example-student-dev/sql-project-1')",
            {"e": intruder_enrolment, "s": intruder},
        )
    with pytest.raises(Exception, match="foreign key"):  # right slot, wrong category
        h.sql(
            "INSERT INTO phase4_project_stories (enrolment_id, student_id, category, repo_slot, "
            "repo_key) VALUES (:e, :s, 'python', 1, 'example-student-dev/sql-project-1')",
            {"e": owner_enrolment, "s": owner},
        )
    with pytest.raises(Exception, match="foreign key"):  # another student's enrolment
        h.sql(
            "INSERT INTO phase4_responses (enrolment_id, student_id, item_key, response) "
            "VALUES (:e, :s, 'intro.30s', 'text')",
            {"e": owner_enrolment, "s": intruder},
        )


# --- speaking practice --------------------------------------------------------------------------


def test_practice_sessions_need_confirmation_and_valid_fields(
    open_client: TestClient, h: Harness
) -> None:
    admit(open_client, h, "practice4@example.com")
    cases: list[tuple[dict[str, Any], str]] = [
        ({"confirmed": False}, "confirmation_required"),
        ({"exercise_key": "karaoke"}, "unknown_exercise"),
        ({"duration_seconds": 9}, "duration_out_of_range"),
        ({"duration_seconds": 901}, "duration_out_of_range"),
        ({"reflection": "   "}, "required"),
        ({"reflection": "Too short"}, "too_short"),
    ]
    for override, code in cases:
        r = log_session(open_client, **override)
        assert r.status_code == 422 and r.json()["code"] == code, (override, r.text)
    bad = log_session(open_client, ratings={**RATINGS6, "pace": 6})
    assert bad.status_code == 422
    view = ok(log_session(open_client, exercise_key="project_story", duration_seconds=95), 201)
    s = view["practice_sessions"][0]
    assert s["exercise"] == "A project story" and s["duration_seconds"] == 95
    assert s["ratings"] == RATINGS6 and s["created_at"] and s["reflection"].startswith("I spoke")
    assert view["practice_session_count"] == 1 and module(view, "speaking")["current"] == 1
    ok(log_session(open_client), 201)
    view = ok(log_session(open_client), 201)
    assert module(view, "speaking")["met"] is True
    view = ok(open_client.delete(f"{P4}/practice-sessions/{s['id']}", headers=csrf(open_client)))
    assert view["practice_session_count"] == 2 and module(view, "speaking")["met"] is False
    missing = open_client.delete(
        f"{P4}/practice-sessions/{uuid.uuid4()}", headers=csrf(open_client)
    )
    assert missing.status_code == 404


# --- checks and self-assessments ----------------------------------------------------------------


def test_optional_checks_tick_and_untick(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "checks4@example.com")
    view = ok(open_client.post(f"{P4}/checks/sc.check.own_work", headers=csrf(open_client)))
    assert view["checks"] == ["sc.check.own_work"]
    view = ok(open_client.delete(f"{P4}/checks/sc.check.own_work", headers=csrf(open_client)))
    assert view["checks"] == []
    assert (
        open_client.post(f"{P4}/checks/sc.check.nope", headers=csrf(open_client)).status_code == 404
    )


def test_baseline_is_confirmed_once_and_immutable(open_client: TestClient, h: Harness) -> None:
    sid = admit(open_client, h, "baseline4@example.com")
    r = put_assessment(open_client, "final")
    assert r.status_code == 409 and r.json()["code"] == "baseline_required"
    r = put_assessment(open_client, "baseline", confirmed=False)
    assert r.status_code == 422 and r.json()["code"] == "confirmation_required"
    assert put_assessment(open_client, "baseline", present_honestly=6).status_code == 422
    view = ok(put_assessment(open_client, "baseline"))
    assert view["assessments"]["baseline"]["locked"] is True
    assert view["assessments"]["baseline"]["ratings"] == SELF6
    r = put_assessment(open_client, "baseline", introduce_self=5)
    assert r.status_code == 409 and r.json()["code"] == "baseline_locked"
    # The database itself refuses to change or delete a baseline.
    with pytest.raises(Exception, match="immutable"):
        h.sql("UPDATE phase4_self_assessments SET introduce_self = 5 WHERE student_id = :s "
              "AND kind = 'baseline'", {"s": sid})  # fmt: skip
    with pytest.raises(Exception, match="permission denied"):  # the app role has no DELETE
        h.sql("DELETE FROM phase4_self_assessments WHERE student_id = :s", {"s": sid})
    student = uuid.UUID(sid)
    with pytest.raises(Exception, match="immutable"):  # not even the table owner
        h.sql_as_migrator(
            f"DELETE FROM phase4_self_assessments WHERE student_id = '{student}'"  # noqa: S608
        )
    # The final assessment uses the same dimensions and can be edited before completion.
    ok(put_assessment(open_client, "final", introduce_self=4))
    view = ok(put_assessment(open_client, "final", introduce_self=5))
    assert view["assessments"]["final"]["ratings"]["introduce_self"] == 5
    assert set(view["assessments"]["final"]["ratings"]) == set(SELF6)
    assert view["assessments"]["baseline"]["ratings"]["introduce_self"] == 2


# --- rate limit and audit -----------------------------------------------------------------------


def test_save_rate_limit(
    open_client: TestClient, h: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    admit(open_client, h, "rate4@example.com")
    monkeypatch.setattr(phase4_module, "SAVES_PER_HOUR", 2)
    ok(put_response(open_client, "intro.30s", words(50)))
    ok(open_client.post(f"{P4}/checks/sc.check.data", headers=csrf(open_client)))
    r = log_session(open_client)
    assert r.status_code == 429 and r.json()["code"] == "too_many_saves"


def test_audit_entries_never_contain_the_students_text(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "audit4@example.com")
    secret = "MyDistinctivePhraseAboutRetail"
    ok(put_response(open_client, "intro.30s", f"{secret} " + words(50)))
    ok(log_session(open_client, reflection=f"{secret} reflection on pace and pauses"), 201)
    rows = h.sql("SELECT action, coalesce(after::text, '') FROM audit_logs "
                 "WHERE action LIKE 'phase4.%' ORDER BY occurred_at")  # fmt: skip
    assert [a for a, _ in rows] == ["phase4.response_saved", "phase4.session_logged"]
    assert all(secret not in after for _, after in rows)


# --- readiness and completion -------------------------------------------------------------------


def test_incomplete_submit_lists_every_problem(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "incomplete4@example.com")
    ok(put_response(open_client, "intro.30s", words(50)))
    r = open_client.post(f"{P4}/submit", headers=csrf(open_client))
    assert r.status_code == 409 and r.json()["code"] == "requirements_not_met"
    fields = {e["field"] for e in r.json()["errors"]}
    assert fields == set(content.MODULE_KEYS)


def test_accessible_but_not_eligible_never_completes(open_client: TestClient, h: Harness) -> None:
    sid = admit(open_client, h, "notelig4@example.com")
    complete_everything(open_client)
    view = ok(open_client.get(P4))
    assert all(m["met"] for m in view["modules"]) and all(r["met"] for r in view["requirements"])
    assert view["submission"]["state"] == "ready_not_eligible"
    r = open_client.post(f"{P4}/submit", headers=csrf(open_client))
    assert r.status_code == 409 and r.json()["code"] == "phase_not_unlocked"
    assert phase_statuses(h, sid) == ["in_progress", "locked", "locked", "locked"]
    assert h.sql("SELECT status::text FROM enrolments WHERE student_id = :s", {"s": sid}) == [
        ("admitted",)
    ]
    ok(put_response(open_client, "intro.30s", words(60)))  # still editable


def test_submit_revalidates_and_completes_phase4_as_job_ready(
    open_client: TestClient, h: Harness
) -> None:
    sid = admit(open_client, h, "complete4@example.com")
    unlock_phase4(h, sid)
    complete_everything(open_client)
    assert ok(open_client.get(P4))["submission"]["state"] == "ready"
    # Re-validation at submit: a stored answer that no longer meets the rules blocks completion.
    h.sql("UPDATE phase4_responses SET response = 'Too short now' "
          "WHERE student_id = :s AND item_key = 'intro.2min'", {"s": sid})  # fmt: skip
    r = open_client.post(f"{P4}/submit", headers=csrf(open_client))
    assert r.status_code == 409 and r.json()["code"] == "requirements_not_met"
    assert [e["field"] for e in r.json()["errors"]] == ["introduction"]
    ok(put_response(open_client, "intro.2min", words(250)))
    # A story whose Phase 3 repository was cleared needs review and blocks completion too.
    h.sql("UPDATE phase4_project_stories SET repo_slot = NULL "
          "WHERE student_id = :s AND category = 'power_bi'", {"s": sid})  # fmt: skip
    r = open_client.post(f"{P4}/submit", headers=csrf(open_client))
    assert r.status_code == 409 and r.json()["errors"][0]["field"] == "project_stories"
    ok(put_story(open_client, "power_bi", story_body()))

    view = ok(open_client.post(f"{P4}/submit", headers=csrf(open_client)))
    assert view["phase"]["status"] == "completed" and view["phase"]["completed_by_validation"]
    assert view["submission"]["state"] == "completed" and view["editable"] is False
    assert "not a guarantee of employment" in view["submission"]["message"]
    assert phase_statuses(h, sid)[3] == "completed"
    assert h.sql(
        "SELECT status::text, completed_at IS NOT NULL FROM enrolments WHERE student_id = :s",
        {"s": sid},
    ) == [("completed", True)]
    row = h.sql("SELECT completion_mode::text, completed_by FROM student_phase_progress "
                "WHERE student_id = :s AND phase_number = 4", {"s": sid})  # fmt: skip
    assert row == [("automated_validation", None)]
    actions = {a for (a,) in h.sql("SELECT action FROM audit_logs WHERE action LIKE 'phase%'")}
    assert {"phase4.submitted", "phase.auto_completed"} <= actions

    # Read-only after completion; reads still work.
    locked = [
        put_response(open_client, "intro.30s", words(50)),
        open_client.delete(f"{P4}/responses/intro.30s", headers=csrf(open_client)),
        put_story(open_client, "sql", story_body()),
        open_client.delete(f"{P4}/project-stories/sql", headers=csrf(open_client)),
        log_session(open_client),
        open_client.post(f"{P4}/checks/sc.check.data", headers=csrf(open_client)),
        put_assessment(open_client, "final"),
        open_client.post(f"{P4}/submit", headers=csrf(open_client)),
    ]
    assert [r.status_code for r in locked] == [409] * len(locked)
    assert all(r.json()["code"] == "phase_locked" for r in locked)
    assert ok(open_client.get(P4))["phase"]["status"] == "completed"


def test_checks_are_not_required_for_completion(open_client: TestClient, h: Harness) -> None:
    sid = admit(open_client, h, "nochecks4@example.com")
    unlock_phase4(h, sid)
    complete_everything(open_client)
    view = ok(open_client.post(f"{P4}/submit", headers=csrf(open_client)))
    assert view["checks"] == [] and view["phase"]["status"] == "completed"


# --- isolation and staff ------------------------------------------------------------------------


def test_students_cannot_reach_each_others_work(open_client: TestClient, h: Harness) -> None:
    owner = admit(open_client, h, "owner4@example.com")
    ok(put_response(open_client, "intro.30s", words(50, "owner")))
    session_id = ok(log_session(open_client), 201)["practice_sessions"][0]["id"]
    ok(put_assessment(open_client, "baseline"))
    add_phase3_repo(open_client, "sql", 1)
    ok(put_story(open_client, "sql", story_body()))

    admit(open_client, h, "intruder4@example.com")
    view = ok(open_client.get(P4))
    assert view["responses"] == {} and view["practice_sessions"] == []
    assert view["stories"]["sql"] is None and view["assessments"]["baseline"] is None
    assert view["project_options"] == {"sql": [], "python": [], "power_bi": []}
    gone = open_client.delete(f"{P4}/practice-sessions/{session_id}", headers=csrf(open_client))
    assert gone.status_code == 404
    ok(open_client.delete(f"{P4}/responses/intro.30s", headers=csrf(open_client)))  # their own
    ok(open_client.delete(f"{P4}/project-stories/sql", headers=csrf(open_client)))  # their own
    r = put_story(open_client, "sql", story_body())  # cannot use the owner's repository
    assert r.status_code == 422
    counts = h.sql(
        "SELECT (SELECT count(*) FROM phase4_responses WHERE student_id = :s), "
        "(SELECT count(*) FROM phase4_practice_sessions WHERE student_id = :s), "
        "(SELECT count(*) FROM phase4_project_stories WHERE student_id = :s), "
        "(SELECT count(*) FROM phase4_self_assessments WHERE student_id = :s)",
        {"s": owner},
    )
    assert counts == [(1, 1, 1, 1)]


def test_staff_read_only_and_scoped(open_client: TestClient, h: Harness) -> None:
    sid = admit(open_client, h, "staff4@example.com")
    ok(put_response(open_client, "intro.30s", words(50)))
    login(open_client, "mentor-staff4@example.com")
    view = ok(open_client.get(f"{API}/staff/students/{sid}/phase-4"))
    assert view["responses"]["intro.30s"]["words"] == 50
    assert open_client.get(P4).status_code == 403
    r = open_client.post(f"{API}/staff/students/{sid}/phase-4", headers=csrf(open_client))
    assert r.status_code == 405
    _, other = h.create_staff("mentor", email="other-mentor4@example.com")
    login(open_client, other)
    assert open_client.get(f"{API}/staff/students/{sid}/phase-4").status_code == 404
