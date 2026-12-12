"""Job Ready (completed enrolment) visibility and generic-submission rules.

- A student whose enrolment is `completed` (set by the phase engine after Phase 4) keeps seeing
  their finished journey (me, phases list, dashboard, every phase page) but cannot change it.
- Applied, on-hold and rejected students are unaffected.
- The generic submit-for-review path refuses Phases 2, 3 and 4 (they complete through their own
  submit endpoints); Phase 1 keeps its existing behaviour.

The journey here goes through the real phase engine: Phase 1 (valid PDF + role + core skills) →
Phase 2 → Phase 3 → Phase 4, with no test-only unlocking. All data is synthetic test data.
"""

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.services import phase4_content as content
from tests.api.conftest import Harness, complete_onboarding, csrf, login, register_student
from tests.api.test_phase1_core import _admit, _approve, _choose
from tests.api.test_phase2_completion import build
from tests.api.test_phase4 import (
    CATEGORIES,
    add_phase3_repo,
    log_session,
    put_assessment,
    put_response,
    put_story,
    story_body,
    words,
)

pytestmark = pytest.mark.db
API = "/api/v1"


def ok(r: Any, *codes: int) -> Any:
    assert r.status_code in (codes or (200, 201)), (r.status_code, r.text)
    return r.json()


def statuses(h: Harness, sid: str) -> list[str]:
    rows = h.sql(
        "SELECT status::text FROM student_phase_progress WHERE student_id = :s ORDER BY phase_number",
        {"s": sid},
    )
    return [r[0] for r in rows]


def phase_view(c: TestClient, n: int) -> dict[str, Any]:
    return next(p for p in ok(c.get(f"{API}/student/phases")) if p["phase_number"] == n)  # type: ignore[no-any-return]


def through_phase2(c: TestClient, h: Harness, email: str) -> str:
    """Admit, complete Phase 1 and Phase 2 through their real endpoints. Phase 3 is then open."""
    sid = str(_admit(c, h, email)["student"]["id"])
    _approve(c)
    _choose(c)
    assert statuses(h, sid) == ["completed", "in_progress", "locked", "locked"]
    build(c)
    ok(c.post(f"{API}/student/phase-2/submit", headers=csrf(c)))
    assert statuses(h, sid) == ["completed", "completed", "in_progress", "locked"]
    return sid


def fill_phase3(c: TestClient) -> None:
    for category in CATEGORIES:
        for slot in range(1, 11):
            add_phase3_repo(c, category, slot)


def fill_phase4(c: TestClient) -> None:
    """Every Phase 4 requirement, using the Phase 3 repositories already saved (slot 1)."""
    for category in CATEGORIES:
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


def job_ready(c: TestClient, h: Harness, email: str) -> str:
    sid = through_phase2(c, h, email)
    fill_phase3(c)
    ok(c.post(f"{API}/student/phase-3/submit", headers=csrf(c)))
    fill_phase4(c)
    ok(c.post(f"{API}/student/phase-4/submit", headers=csrf(c)))
    return sid


# --- Fix D: completed (Job Ready) enrolments -------------------------------------------------


def test_job_ready_student_sees_the_completed_journey(client: TestClient, h: Harness) -> None:
    sid = job_ready(client, h, "jobready@example.com")
    assert statuses(h, sid) == ["completed"] * 4
    assert h.sql("SELECT status::text FROM enrolments WHERE student_id = :s", {"s": sid}) == [
        ("completed",)
    ]
    me = ok(client.get(f"{API}/me"))["student"]
    assert me["admission_status"] == "completed" and me["current_phase"] == 4
    phases = ok(client.get(f"{API}/student/phases"))
    assert [p["status"] for p in phases] == ["completed"] * 4
    assert all(p["accessible"] and p["allowed_actions"] == [] for p in phases)
    dash = ok(client.get(f"{API}/student/dashboard"))
    assert dash["next_action"] == {
        "label": "Job Ready: all four phases are complete",
        "href": "/student/progress",
    }
    assert [p["status"] for p in dash["phases"]] == ["completed"] * 4
    # Every completed phase stays readable under the sequential policy.
    for path in ("phase-1", "phase-2", "phase-3", "phase-4"):
        assert client.get(f"{API}/student/{path}").status_code == 200, path
    assert ok(client.get(f"{API}/student/phase-2"))["completion"]["state"] == "completed"


def test_job_ready_student_cannot_change_anything(client: TestClient, h: Harness) -> None:
    sid = job_ready(client, h, "jobready-ro@example.com")
    role = h.sql(
        "SELECT id FROM phase1_student_roles WHERE student_id = :s AND sequence = 1", {"s": sid}
    )[0][0]
    pid = h.sql(
        "SELECT id FROM phase2_projects WHERE student_id = :s AND status = 'active'", {"s": sid}
    )[0][0]
    writes = [
        client.put(f"{API}/student/phase-1/preferred-role", headers=csrf(client),
                   json={"role_id": str(role)}),
        client.post(f"{API}/student/phase-2/projects/{pid}/milestones", headers=csrf(client),
                    json={"title": "after Job Ready"}),
        client.put(f"{API}/student/phase-3/repositories/sql/1", headers=csrf(client),
                   json={"title": "after", "url": "https://github.com/a/b"}),
        client.put(f"{API}/student/phase-4/responses/intro.30s", headers=csrf(client),
                   json={"response": words(60), "question": None, "reflection": None}),
        *[client.post(f"{API}/student/phases/{n}/submit", headers=csrf(client), json={})
          for n in (1, 2, 3, 4)],
    ]  # fmt: skip
    assert [r.status_code for r in writes] == [409] * len(writes), [r.text for r in writes]
    # Repeating onboarding never opens a second application or a second set of phase rows.
    ok(client.post(f"{API}/student/onboarding/complete", headers=csrf(client)))
    assert h.sql("SELECT count(*) FROM enrolments WHERE student_id = :s", {"s": sid}) == [(1,)]
    assert h.sql(
        "SELECT count(*) FROM student_phase_progress WHERE student_id = :s", {"s": sid}
    ) == [(4,)]
    assert statuses(h, sid) == ["completed"] * 4
    assert ok(client.get(f"{API}/me"))["student"]["admission_status"] == "completed"


def test_mentor_and_admin_still_see_the_completed_students_phases(
    client: TestClient, h: Harness
) -> None:
    sid = job_ready(client, h, "jobready-staff@example.com")
    login(client, "admin-jobready-staff@example.com")
    item = next(s for s in ok(client.get(f"{API}/admin/students"))["items"] if str(s["id"]) == sid)
    assert item["admission_status"] == "completed" and item["current_phase"] == 4


@pytest.mark.parametrize("decision", [None, "hold", "reject"])
def test_unadmitted_on_hold_and_rejected_students_are_unchanged(
    client: TestClient, h: Harness, decision: str | None
) -> None:
    email = f"not-admitted-{decision}@example.com"
    register_student(client, h, email)
    student = login(client, email)
    complete_onboarding(client)
    if decision:
        _, admin = h.create_staff("admin", email=f"admin-{email}")
        login(client, admin)
        ok(client.post(f"{API}/admin/students/{student['id']}/admission", headers=csrf(client),
                       json={"decision": decision, "note": "Test decision note."}))  # fmt: skip
        login(client, email)
    expected = {None: "applied", "hold": "on_hold", "reject": "rejected"}[decision]
    me = ok(client.get(f"{API}/me"))["student"]
    assert me["admission_status"] == expected and me["current_phase"] is None
    assert ok(client.get(f"{API}/student/phases")) == []
    label = ok(client.get(f"{API}/student/dashboard"))["next_action"]["label"]
    assert ("not accepted" if decision == "reject" else "being reviewed") in label
    assert client.get(f"{API}/student/phase-4").status_code in (403, 409)


# --- Fix B: the generic review path refuses Phases 2-4 ---------------------------------------


def test_generic_review_submit_is_refused_for_phases_3_and_4(
    client: TestClient, h: Harness
) -> None:
    sid = through_phase2(client, h, "generic34@example.com")
    fill_phase3(client)
    p3 = phase_view(client, 3)
    assert all(r["met"] for r in p3["requirements"]) and p3["allowed_actions"] == []
    r = client.post(f"{API}/student/phases/3/submit", headers=csrf(client), json={})
    assert r.status_code == 409 and r.json()["code"] == "invalid_state_transition"
    assert statuses(h, sid)[2] == "in_progress"  # never pending_review
    ok(client.post(f"{API}/student/phase-3/submit", headers=csrf(client)))  # dedicated path
    assert statuses(h, sid)[2:] == ["completed", "in_progress"]
    fill_phase4(client)
    p4 = phase_view(client, 4)
    assert all(r["met"] for r in p4["requirements"]) and p4["allowed_actions"] == []
    r = client.post(f"{API}/student/phases/4/submit", headers=csrf(client), json={})
    assert r.status_code == 409 and r.json()["code"] == "invalid_state_transition"
    assert statuses(h, sid)[3] == "in_progress"
    ok(client.post(f"{API}/student/phase-4/submit", headers=csrf(client)))  # dedicated path
    assert statuses(h, sid) == ["completed"] * 4
    assert h.sql(
        "SELECT count(*) FROM phase_reviews r JOIN student_phase_progress p "
        "ON p.id = r.progress_id WHERE p.student_id = :s AND r.action = 'submitted'",
        {"s": sid},
    ) == [(0,)]
