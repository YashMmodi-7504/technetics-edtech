"""G2 / M1: a completed phase displays the requirements saved when it was completed.

- Later changes to the configured requirements (new rules, renamed rules) never change what a
  completed phase shows, for every phase (1-4) and on every display path (phase list, dashboard,
  Phase 2 completion panel, Phase 4 overview).
- Phases that are not completed are still evaluated live against today's rules.
- Completion decisions still use today's rules (a new unmet rule blocks submission).
- Showing history never writes anything: the saved review rows are unchanged.

Reference-table changes are made only in the test database through `sql_as_migrator`; the
fixture restores them before every test. All data is synthetic test data.
"""

import asyncio
import uuid
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.models.enums import PhaseStatus
from app.services import phase_view as pv
from tests.api.conftest import Harness, csrf, login
from tests.api.test_job_ready import fill_phase3, job_ready, ok, statuses, through_phase2

pytestmark = pytest.mark.db
API = "/api/v1"


def change_todays_rules(h: Harness, phases: tuple[int, ...] = (1, 2, 3, 4)) -> None:
    """Simulate a later rule change: rename every active rule and add a new, unmeetable,
    mandatory rule to each phase (its evaluator does not exist, so it is never met)."""
    h.sql_as_migrator(
        "UPDATE phase_requirements SET title = title || ' (renamed later)' WHERE is_active"
    )
    for n in phases:
        h.sql_as_migrator(
            "INSERT INTO phase_requirements (phase_number, code, title, evaluator, "  # noqa: S608
            f"is_mandatory, sort_order) VALUES ({n}, 'g2_later_rule_{n}', 'Added later', "
            "'g2_no_such_evaluator', true, 99)"
        )


def saved_snapshot(h: Harness, sid: str, n: int) -> list[dict[str, Any]]:
    rows = h.sql(
        "SELECT r.requirement_snapshot FROM phase_reviews r JOIN student_phase_progress p "
        "ON p.id = r.progress_id WHERE p.student_id = :s AND p.phase_number = :n "
        "AND r.to_status = 'completed' ORDER BY r.created_at DESC, r.id DESC",
        {"s": sid, "n": n},
    )
    return rows[0][0]["requirements"]  # type: ignore[no-any-return]


def review_rows(h: Harness, sid: str) -> list[Any]:
    return h.sql(
        "SELECT r.id, r.action::text, r.to_status::text, r.requirement_snapshot::text "
        "FROM phase_reviews r JOIN student_phase_progress p ON p.id = r.progress_id "
        "WHERE p.student_id = :s ORDER BY r.id",
        {"s": sid},
    )


def displayed(c: TestClient) -> dict[str, Any]:
    """Every student-facing display of requirements, keyed by where it appears."""
    phases = ok(c.get(f"{API}/student/phases"))
    dash = ok(c.get(f"{API}/student/dashboard"))
    return {
        "phases": {p["phase_number"]: p["requirements"] for p in phases},
        "dashboard": {p["phase_number"]: p["requirements"] for p in dash["phases"]},
        "phase2_criteria": ok(c.get(f"{API}/student/phase-2"))["completion"]["criteria"],
        "phase4_requirements": ok(c.get(f"{API}/student/phase-4"))["requirements"],
    }


def without_weight(reqs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{k: v for k, v in r.items() if k != "weight"} for r in reqs]


def test_completed_phases_show_their_saved_requirements_after_rules_change(
    client: TestClient, h: Harness
) -> None:
    sid = job_ready(client, h, "g2-history@example.com")
    assert statuses(h, sid) == ["completed"] * 4
    before = displayed(client)
    reviews_before = review_rows(h, sid)
    for n in (1, 2, 3, 4):
        saved = saved_snapshot(h, sid, n)
        assert saved and all(r["met"] for r in saved)
        assert before["phases"][n] == without_weight(saved), n

    change_todays_rules(h)

    after = displayed(client)
    assert after == before  # every display path, every phase, unchanged
    for n in (1, 2, 3, 4):
        codes = [r["code"] for r in after["phases"][n]]
        assert f"g2_later_rule_{n}" not in codes
        assert not any("(renamed later)" in r["title"] for r in after["phases"][n])
    assert after["phase4_requirements"] == saved_snapshot(h, sid, 4)  # incl. weight
    assert [c["code"] for c in after["phase2_criteria"]] == [
        r["code"] for r in saved_snapshot(h, sid, 2) if r["is_mandatory"]
    ]
    # Completion state, Job Ready and the stored history are untouched by reading.
    assert statuses(h, sid) == ["completed"] * 4
    assert h.sql("SELECT status::text FROM enrolments WHERE student_id = :s", {"s": sid}) == [
        ("completed",)
    ]
    phases = ok(client.get(f"{API}/student/phases"))
    assert all(p["progress_pct"] == 100.0 and p["allowed_actions"] == [] for p in phases)
    assert review_rows(h, sid) == reviews_before


def test_staff_see_the_same_saved_requirements(client: TestClient, h: Harness) -> None:
    sid = job_ready(client, h, "g2-staff@example.com")
    student_view = ok(client.get(f"{API}/student/phase-4"))["requirements"]
    change_todays_rules(h, phases=(4,))
    login(client, "admin-g2-staff@example.com")  # created by the admission helper
    staff = ok(client.get(f"{API}/staff/students/{sid}/phase-4"))
    assert staff["requirements"] == student_view
    assert "g2_later_rule_4" not in [r["code"] for r in staff["requirements"]]


def test_phases_in_progress_are_still_evaluated_live(client: TestClient, h: Harness) -> None:
    sid = through_phase2(client, h, "g2-live@example.com")
    assert statuses(h, sid) == ["completed", "completed", "in_progress", "locked"]
    before = ok(client.get(f"{API}/student/phases"))
    change_todays_rules(h)
    after = {p["phase_number"]: p for p in ok(client.get(f"{API}/student/phases"))}
    # Completed Phases 1 and 2: unchanged history.
    assert [after[n]["requirements"] for n in (1, 2)] == [
        p["requirements"] for p in before if p["phase_number"] in (1, 2)
    ]
    # In-progress Phase 3: today's rules, including the new unmet rule and the new titles.
    p3 = after[3]["requirements"]
    assert [r["code"] for r in p3] == ["github_repositories_submitted", "g2_later_rule_3"]
    assert p3[1]["met"] is False
    assert all(r["title"].endswith("(renamed later)") for r in p3[:1])
    # Locked Phase 4 still shows nothing, as before.
    assert after[4]["status"] == "locked" and after[4]["requirements"] == []


def test_completion_decisions_still_use_todays_rules(client: TestClient, h: Harness) -> None:
    sid = through_phase2(client, h, "g2-decision@example.com")
    fill_phase3(client)
    change_todays_rules(h, phases=(3,))
    r = client.post(f"{API}/student/phase-3/submit", headers=csrf(client))
    assert r.status_code == 409, r.text
    assert statuses(h, sid) == ["completed", "completed", "in_progress", "locked"]
    # Remove the new rule again: the same work now completes Phase 3.
    h.sql_as_migrator("DELETE FROM phase_requirements WHERE code = 'g2_later_rule_3'")
    ok(client.post(f"{API}/student/phase-3/submit", headers=csrf(client)))
    assert statuses(h, sid) == ["completed", "completed", "completed", "in_progress"]


def test_completed_row_without_a_saved_list_falls_back_to_live_evaluation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Defensive path only: every existing completed row has a saved list (G1 audit)."""
    live = [{"code": "x", "title": "X", "is_mandatory": True, "met": True, "current": 1,
             "target": 1, "weight": 1.0}]  # fmt: skip

    async def no_snapshot(session: Any, row: Any) -> None:
        return None

    async def fake_evaluate(session: Any, row: Any) -> list[dict[str, Any]]:
        return live

    monkeypatch.setattr(pv, "completion_snapshot", no_snapshot)
    monkeypatch.setattr(pv, "evaluate", fake_evaluate)
    row = SimpleNamespace(id=uuid.uuid4(), phase_number=2, status=PhaseStatus.COMPLETED)
    assert asyncio.run(pv.requirements_for_display(None, row)) == live  # type: ignore[arg-type]
    # Rows that are not completed are always evaluated live (including LOCKED rows opened
    # under the "open" access policy); the snapshot is never consulted for them.
    for status in (PhaseStatus.LOCKED, PhaseStatus.IN_PROGRESS):
        other = SimpleNamespace(id=uuid.uuid4(), phase_number=4, status=status)
        assert asyncio.run(pv.requirements_for_display(None, other)) == live  # type: ignore[arg-type]


def test_saved_entries_are_normalised_to_the_live_shape() -> None:
    assert pv._snapshot_entry({"code": "a", "title": "A", "met": True}) == {
        "code": "a", "title": "A", "is_mandatory": True, "met": True, "current": None,
        "target": None, "weight": 1.0,
    }  # fmt: skip
    full = {"code": "b", "title": "B", "is_mandatory": False, "met": False, "current": 2,
            "target": 3, "weight": 2.5}  # fmt: skip
    assert pv._snapshot_entry(full) == full
