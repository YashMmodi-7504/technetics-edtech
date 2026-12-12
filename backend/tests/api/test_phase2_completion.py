"""Phase 2 completion (migration 0014): the eight server-evaluated criteria, the evaluator on its
own (`phase2_completion.load_facts`) and through the phase engine (`POST /student/phase-2/submit`
→ `complete_by_validation` → Phase 3 unlocked).

All data is synthetic test data in the test database. Test-only set-up, labelled where used:
unlocking Phase 2 in the sequence (as the phase engine would after Phase 1) and backdating a new
task's window so past periods exist.
"""

import uuid
from collections.abc import Iterator
from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.engines.periods import Cadence, next_period, period_start
from app.main import create_app
from app.services import phase2_completion
from tests import evidence_factory as ef
from tests.api.conftest import Harness, csrf, login
from tests.api.test_phase2 import TODAY, _backdate, add_task, new_project, ok, tick, upload
from tests.api.test_phase_access import admit

pytestmark = pytest.mark.db
API = "/api/v1"
P2 = f"{API}/student/phase-2"
CODES = [c.code for c in phase2_completion.CRITERIA]
CURRENT = {c: period_start(c, TODAY) for c in Cadence}


@pytest.fixture
def open_client(api_settings: Settings, clean_db: None) -> Iterator[TestClient]:
    settings = api_settings.model_copy(update={"phase_access_policy": "open"})
    with TestClient(create_app(settings), raise_server_exceptions=True) as c:
        yield c


def unlock_phase2(h: Harness, sid: str) -> None:
    """Test set-up: unlock Phase 2 in the sequence exactly as the phase engine does after Phase 1
    (the database guard requires the engine flag). The application never does this itself."""
    student = uuid.UUID(sid)  # a DO block takes no bind parameters; a parsed UUID is safe
    h.sql_as_migrator(
        "DO $$ BEGIN PERFORM set_config('app.phase_engine', 'on', true); "  # noqa: S608
        "UPDATE student_phase_progress SET status = 'in_progress', unlocked_at = now() "
        f"WHERE student_id = '{student}' AND phase_number = 2; END $$"
    )


def statuses(h: Harness, sid: str) -> list[str]:
    rows = h.sql(
        "SELECT status::text FROM student_phase_progress WHERE student_id = :s ORDER BY phase_number",
        {"s": sid},
    )
    return [r[0] for r in rows]


def criteria(c: TestClient) -> dict[str, tuple[int, int, bool]]:
    view = ok(c.get(P2))["completion"]
    return {x["code"]: (x["current"], x["target"], x["met"]) for x in view["criteria"]}


def facts(h: Harness, sid: str) -> phase2_completion.Phase2Facts:
    """The evaluator's snapshot, computed directly (not through the API)."""
    enrolment = h.sql("SELECT id FROM enrolments WHERE student_id = :s", {"s": sid})[0][0]

    async def go(session: Any) -> phase2_completion.Phase2Facts:
        return await phase2_completion.load_facts(session, enrolment)

    return h.run(h._with_session(go))  # type: ignore[no-any-return]


def milestones(c: TestClient, pid: str, n: int) -> None:
    for i in range(n):
        ok(c.post(f"{P2}/projects/{pid}/milestones", headers=csrf(c), json={"title": f"M{i + 1}"}))


def build(
    c: TestClient,
    *,
    n_milestones: int = 3,
    cadences: tuple[str, ...] = ("daily", "daily", "weekly", "quarterly", "weekly"),
    ticks: tuple[str, ...] = ("daily", "weekly", "quarterly"),
    evidence: bool = True,
) -> dict[str, Any]:
    """A project built through the API: milestones, tasks, current-period ticks, evidence."""
    pid = new_project(c)["id"]
    milestones(c, pid, n_milestones)
    tasks = [add_task(c, pid, cad, f"[TEST] {cad} task {i + 1}") for i, cad in enumerate(cadences)]
    ticked: list[dict[str, Any]] = []
    for cad in ticks:
        t = next(x for x in tasks if x["cadence"] == cad and x not in ticked)
        ok(tick(c, t["id"], CURRENT[Cadence(cad)]))
        ticked.append(t)
    if evidence and ticked:
        ok(upload(c, pid, [("report.pdf", ef.pdf())], task_id=ticked[0]["id"]), 201)
    return {"project": pid, "tasks": tasks, "ticked": ticked}


def met_all(c: TestClient) -> bool:
    return all(v[2] for v in criteria(c).values())


# --- requirement rows and reporting -----------------------------------------------------------


def test_requirements_are_the_eight_approved_criteria(client: TestClient, h: Harness) -> None:
    rows = h.sql(
        "SELECT code, evaluator, params->>'min', is_mandatory, is_active FROM phase_requirements "
        "WHERE phase_number = 2 ORDER BY is_active DESC, sort_order"
    )
    active = [r for r in rows if r[4]]
    assert [r[0] for r in active] == CODES
    assert [int(r[2]) for r in active] == [1, 3, 5, 1, 1, 1, 3, 1]
    assert all(r[3] for r in active)
    assert [(r[0], r[4]) for r in rows if not r[4]] == [("released_tasks_approved", False)]


def test_no_project_every_criterion_unmet_and_submit_refused(
    client: TestClient, h: Harness
) -> None:
    sid = admit(client, h, "p2c-none@example.com")
    unlock_phase2(h, sid)
    got = criteria(client)
    assert list(got) == CODES and all(cur == 0 and not met for cur, _, met in got.values())
    assert facts(h, sid) == phase2_completion.Phase2Facts()
    view = ok(client.get(P2))["completion"]
    assert view["state"] == "incomplete" and view["met"] == 0 and view["total"] == 8
    assert all(c["hint"] for c in view["criteria"])
    r = client.post(f"{P2}/submit", headers=csrf(client))
    assert r.status_code == 409 and r.json()["code"] == "requirements_not_met"
    assert {e["field"] for e in r.json()["errors"]} == set(CODES)
    assert statuses(h, sid) == ["in_progress", "in_progress", "locked", "locked"]


def test_archived_project_only_does_not_qualify(client: TestClient, h: Harness) -> None:
    sid = admit(client, h, "p2c-archived@example.com")
    unlock_phase2(h, sid)
    p = build(client)
    assert met_all(client)
    ok(client.post(f"{P2}/projects/{p['project']}/archive", headers=csrf(client)))
    got = criteria(client)
    assert all(cur == 0 and not met for cur, _, met in got.values())
    assert facts(h, sid).project_id is None


def test_milestone_and_task_thresholds(client: TestClient, h: Harness) -> None:
    sid = admit(client, h, "p2c-thresholds@example.com")
    unlock_phase2(h, sid)
    p = build(client, n_milestones=2, cadences=("daily", "weekly", "quarterly", "daily"))
    got = criteria(client)
    assert got["p2_milestones"] == (2, 3, False) and got["p2_active_tasks"] == (4, 5, False)
    milestones(client, p["project"], 1)
    add_task(client, p["project"], "weekly", "[TEST] fifth task")
    got = criteria(client)
    assert got["p2_milestones"] == (3, 3, True) and got["p2_active_tasks"] == (5, 5, True)
    assert met_all(client)
    assert facts(h, sid).milestones == 3 and facts(h, sid).active_tasks == 5


@pytest.mark.parametrize("missing", ["daily", "weekly", "quarterly"])
def test_each_cadence_completion_is_required(client: TestClient, h: Harness, missing: str) -> None:
    sid = admit(client, h, f"p2c-miss-{missing}@example.com")
    unlock_phase2(h, sid)
    build(client, ticks=tuple(c for c in ("daily", "weekly", "quarterly") if c != missing))
    got = criteria(client)
    assert got[f"p2_{missing}_completion"] == (0, 1, False)
    assert got["p2_completed_periods"] == (2, 3, False)
    r = client.post(f"{P2}/submit", headers=csrf(client))
    assert r.status_code == 409 and r.json()["code"] == "requirements_not_met"
    assert statuses(h, sid) == ["in_progress", "in_progress", "locked", "locked"]  # no Phase 3


def test_completions_in_the_same_period_count_once(client: TestClient, h: Harness) -> None:
    sid = admit(client, h, "p2c-same@example.com")
    unlock_phase2(h, sid)
    build(client, cadences=("daily", "daily", "daily", "weekly", "quarterly"),
          ticks=("daily", "daily", "daily"))  # fmt: skip
    f = facts(h, sid)
    assert f.done_by_cadence[Cadence.DAILY] == 1 and f.distinct_periods == 1
    assert criteria(client)["p2_completed_periods"] == (1, 3, False)


def test_three_distinct_periods_meet_the_total(client: TestClient, h: Harness) -> None:
    sid = admit(client, h, "p2c-distinct@example.com")
    unlock_phase2(h, sid)
    build(client)
    f = facts(h, sid)
    assert f.distinct_periods == 3
    assert {c: f.done_by_cadence[c] for c in Cadence} == dict.fromkeys(Cadence, 1)
    assert criteria(client)["p2_completed_periods"] == (3, 3, True)


def test_late_completion_counts_and_future_never_counts(client: TestClient, h: Harness) -> None:
    sid = admit(client, h, "p2c-late@example.com")
    unlock_phase2(h, sid)
    p = build(client)
    daily = p["ticked"][0]
    _backdate(h, daily["id"], TODAY - timedelta(days=3))  # test set-up: the task existed earlier
    ok(tick(client, daily["id"], TODAY - timedelta(days=2)))  # late, per the existing rules
    assert facts(h, sid).done_by_cadence[Cadence.DAILY] == 2
    assert criteria(client)["p2_completed_periods"] == (4, 3, True)
    # The API refuses a future period, and a future row (never creatable through the API) is
    # ignored by the evaluator rather than counted.
    tomorrow = next_period(Cadence.DAILY, TODAY)
    r = tick(client, daily["id"], tomorrow)
    assert r.status_code == 422 and r.json()["code"] == "period_in_future"
    h.sql(
        "INSERT INTO phase2_task_completions (task_id, period_start, student_id, cadence) "
        "VALUES (:t, :p, :s, 'daily')",
        {"t": daily["id"], "p": tomorrow, "s": sid},
    )
    assert facts(h, sid).done_by_cadence[Cadence.DAILY] == 2


def test_archived_task_completions_are_excluded(client: TestClient, h: Harness) -> None:
    sid = admit(client, h, "p2c-archtask@example.com")
    unlock_phase2(h, sid)
    p = build(client, evidence=False)
    quarterly = next(t for t in p["ticked"] if t["cadence"] == "quarterly")
    ok(client.post(f"{P2}/tasks/{quarterly['id']}/archive", headers=csrf(client)))
    got = criteria(client)
    assert got["p2_quarterly_completion"] == (0, 1, False)
    assert got["p2_active_tasks"] == (4, 5, False)
    assert facts(h, sid).distinct_periods == 2
    # History is kept: the completion row is still there.
    assert h.sql(
        "SELECT count(*) FROM phase2_task_completions WHERE task_id = :t", {"t": quarterly["id"]}
    ) == [(1,)]


def test_evidence_must_be_on_a_completed_task(client: TestClient, h: Harness) -> None:
    sid = admit(client, h, "p2c-evidence@example.com")
    unlock_phase2(h, sid)
    p = build(client, evidence=False)
    unticked = next(t for t in p["tasks"] if t not in p["ticked"])
    key = "p2_evidence_on_completed_task"
    assert criteria(client)[key] == (0, 1, False)  # missing
    ok(upload(client, p["project"], [("a.pdf", ef.pdf())]), 201)  # not linked to a task
    ok(upload(client, p["project"], [("b.pdf", ef.pdf())], task_id=unticked["id"]), 201)
    assert criteria(client)[key] == (0, 1, False)  # linked to an incomplete task
    done = ok(upload(client, p["project"], [("c.png", ef.image())], task_id=p["ticked"][1]["id"]))
    assert criteria(client)[key] == (1, 1, True)
    ok(client.delete(f"{P2}/evidence/{done['results'][0]['evidence']['id']}", headers=csrf(client)))
    assert criteria(client)[key] == (0, 1, False)  # removed evidence never counts
    assert facts(h, sid).evidence_on_completed_task == 0


def test_another_students_data_never_counts_or_links(client: TestClient, h: Harness) -> None:
    sid_b = admit(client, h, "p2c-b@example.com")
    unlock_phase2(h, sid_b)
    b = build(client)
    assert met_all(client)
    sid_a = admit(client, h, "p2c-a@example.com")
    unlock_phase2(h, sid_a)
    assert facts(h, sid_a) == phase2_completion.Phase2Facts()
    a = build(client, ticks=(), evidence=False)
    b_task = b["ticked"][0]["id"]
    assert tick(client, b_task, TODAY).status_code == 404  # cannot tick B's task
    r = upload(client, a["project"], [("x.pdf", ef.pdf())], task_id=b_task)
    assert r.status_code in (404, 422)  # cannot link evidence to B's task
    got = criteria(client)
    assert got["p2_evidence_on_completed_task"][0] == 0 and got["p2_completed_periods"][0] == 0
    assert facts(h, sid_b).evidence_on_completed_task == 1  # B unchanged


# --- completion through the phase engine ------------------------------------------------------


def test_submit_completes_phase2_unlocks_phase3_and_locks_phase2(
    client: TestClient, h: Harness
) -> None:
    sid = admit(client, h, "p2c-done@example.com")
    unlock_phase2(h, sid)
    p = build(client)
    view = ok(client.get(P2))["completion"]
    assert view["state"] == "ready" and view["met"] == 8
    assert client.post(f"{P2}/submit").status_code == 403  # CSRF still enforced
    done = ok(client.post(f"{P2}/submit", headers=csrf(client)))["completion"]
    assert done["state"] == "completed" and done["status"] == "completed"
    st = statuses(h, sid)
    assert st[1] == "completed" and st[2] == "in_progress" and st[3] == "locked"
    assert h.sql(
        "SELECT completion_mode::text, completed_by IS NULL FROM student_phase_progress "
        "WHERE student_id = :s AND phase_number = 2",
        {"s": sid},
    ) == [("automated_validation", True)]
    assert h.sql(
        "SELECT count(*) FROM audit_logs WHERE action IN ('phase2.submitted', "
        "'phase.auto_completed') AND (actor_id = :s OR entity_id IN (SELECT id FROM "
        "student_phase_progress WHERE student_id = :s))",
        {"s": sid},
    ) == [(2,)]
    assert client.get(f"{API}/student/phase-3").status_code == 200  # sequential: now open
    # Phase 2 is read-only after completion.
    for r in (
        tick(client, p["tasks"][1]["id"], TODAY),
        client.post(f"{P2}/projects/{p['project']}/tasks", headers=csrf(client),
                    json={"cadence": "daily", "title": "late add"}),
        upload(client, p["project"], [("late.pdf", ef.pdf())]),
        client.post(f"{P2}/projects/{p['project']}/archive", headers=csrf(client)),
    ):  # fmt: skip
        assert r.status_code == 409 and r.json()["code"] == "phase_locked", r.text
    assert ok(client.get(P2))["completion"]["state"] == "completed"  # reads still work


def test_duplicate_submission_is_idempotent(client: TestClient, h: Harness) -> None:
    sid = admit(client, h, "p2c-dup@example.com")
    unlock_phase2(h, sid)
    build(client)
    first = ok(client.post(f"{P2}/submit", headers=csrf(client)))["completion"]
    second = ok(client.post(f"{P2}/submit", headers=csrf(client)))["completion"]
    assert first["completed_at"] == second["completed_at"] and second["state"] == "completed"
    assert h.sql(
        "SELECT count(*) FROM phase_reviews r JOIN student_phase_progress p ON p.id = r.progress_id "
        "WHERE p.student_id = :s AND p.phase_number = 2 AND r.action = 'auto_approved'",
        {"s": sid},
    ) == [(1,)]
    assert h.sql(
        "SELECT count(*) FROM audit_logs WHERE action = 'phase2.submitted' AND actor_id = :s",
        {"s": sid},
    ) == [(1,)]
    assert statuses(h, sid)[2] == "in_progress"


def test_open_policy_ready_but_not_unlocked_is_refused(open_client: TestClient, h: Harness) -> None:
    sid = admit(open_client, h, "p2c-open@example.com")
    build(open_client)
    view = ok(open_client.get(P2))["completion"]
    assert view["met"] == 8 and view["state"] == "ready_not_eligible"
    r = open_client.post(f"{P2}/submit", headers=csrf(open_client))
    assert r.status_code == 409 and r.json()["code"] == "phase_not_unlocked"
    assert statuses(h, sid) == ["in_progress", "locked", "locked", "locked"]


def test_generic_review_submit_cannot_be_used_for_phase2(client: TestClient, h: Harness) -> None:
    sid = admit(client, h, "p2c-generic@example.com")
    unlock_phase2(h, sid)
    build(client)
    phases = ok(client.get(f"{API}/student/phases"))
    p2 = next(p for p in (phases["items"] if isinstance(phases, dict) else phases)
              if p["phase_number"] == 2)  # fmt: skip
    assert all(r["met"] for r in p2["requirements"]) and p2["allowed_actions"] == []
    r = client.post(f"{API}/student/phases/2/submit", headers=csrf(client), json={})
    assert r.status_code == 409 and r.json()["code"] == "invalid_state_transition"
    assert statuses(h, sid)[1] == "in_progress"  # never pending_review


def test_staff_read_only_view_still_works(client: TestClient, h: Harness) -> None:
    sid = admit(client, h, "p2c-staff@example.com")
    unlock_phase2(h, sid)
    build(client)
    _, admin = h.create_staff("admin", email="p2c-admin@example.com")
    login(client, admin)
    assert client.get(f"{API}/staff/students/{sid}/phase-2").status_code == 200
