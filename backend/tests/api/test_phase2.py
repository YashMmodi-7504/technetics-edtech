"""Phase 2 (Process Management) API against PostgreSQL: access policy, student-defined projects,
milestones, recurring daily/weekly/quarterly tasks with per-period completions (late, missed,
archive/restore windows), evidence uploads and downloads, isolation and staff read-only access.

All data is synthetic test data in the test database.
"""

from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

import app.api.v1.phase2 as phase2_module
from app.core.config import Settings
from app.core.eligibility import today_in_india
from app.engines.periods import Cadence, period_start
from app.main import create_app
from tests import evidence_factory as ef
from tests.api.conftest import Harness, csrf, login
from tests.api.test_phase_access import admit

pytestmark = pytest.mark.db
API = "/api/v1"
P2 = f"{API}/student/phase-2"


@pytest.fixture
def open_client(api_settings: Settings, clean_db: None) -> Iterator[TestClient]:
    settings = api_settings.model_copy(update={"phase_access_policy": "open"})
    with TestClient(create_app(settings), raise_server_exceptions=True) as c:
        yield c


def ok(r: Any, *codes: int) -> Any:
    assert r.status_code in (codes or (200, 201)), (r.status_code, r.text)
    return r.json()


def new_project(c: TestClient, **extra: Any) -> dict[str, Any]:
    body = {"target_role": "Data Analyst", "title": "Retail sales analysis", **extra}
    return ok(c.post(f"{P2}/projects", headers=csrf(c), json=body), 201)["project"]  # type: ignore[no-any-return]


def add_task(c: TestClient, pid: str, cadence: str, title: str, **extra: Any) -> dict[str, Any]:
    body = {"cadence": cadence, "title": title, **extra}
    return ok(c.post(f"{P2}/projects/{pid}/tasks", headers=csrf(c), json=body), 201)["task"]  # type: ignore[no-any-return]


def tick(c: TestClient, tid: str, p: date) -> Any:
    return c.put(f"{P2}/tasks/{tid}/completions/{p.isoformat()}", headers=csrf(c), json={})


def upload(c: TestClient, pid: str, files: list[tuple[str, bytes]], **form: str) -> Any:
    return c.post(
        f"{P2}/projects/{pid}/evidence",
        headers=csrf(c),
        data={"kind": "report", **form},
        files=[("files", (n, d, "application/octet-stream")) for n, d in files],
    )


TODAY = today_in_india()


def days_ago(n: int) -> date:
    return TODAY - timedelta(days=n)


# --- access ---------------------------------------------------------------------------------


def test_sequential_policy_blocks_phase2_until_unlocked(client: TestClient, h: Harness) -> None:
    admit(client, h, "seq2@example.com")
    r = client.get(P2)
    assert r.status_code == 403 and r.json()["code"] == "phase_not_accessible"
    r = client.post(f"{P2}/projects", headers=csrf(client), json={"target_role": "X", "title": "Y"})
    assert r.status_code in (403, 422)


def test_open_policy_allows_phase2_without_phase1_and_changes_no_status(
    open_client: TestClient, h: Harness
) -> None:
    sid = admit(open_client, h, "open2@example.com")
    view = ok(open_client.get(P2))
    assert view["access_policy"] == "open" and view["active"] is None
    assert view["suggestions"] == {"preferred_role": None, "core_skills": [], "tools": []}
    # Independent of Phase 1: the student types their own target role.
    project = new_project(open_client, target_role="Frontend Developer", title="Booking app")
    assert project["target_role"] == "Frontend Developer" and project["source_role_id"] is None
    statuses = h.sql(
        "SELECT status::text FROM student_phase_progress WHERE student_id = :s "
        "ORDER BY phase_number",
        {"s": sid},
    )
    assert [s[0] for s in statuses] == ["in_progress", "locked", "locked", "locked"]
    phase1_rows = h.sql(
        "SELECT (SELECT count(*) FROM phase1_student_roles WHERE student_id = :s) + "
        "(SELECT count(*) FROM phase1_step_progress WHERE student_id = :s) + "
        "(SELECT count(*) FROM phase1_pdf_submissions WHERE student_id = :s)",
        {"s": sid},
    )
    assert phase1_rows == [(0,)]


def test_not_admitted_students_cannot_use_phase2(open_client: TestClient, h: Harness) -> None:
    from tests.api.conftest import register_student

    register_student(open_client, h, "pending2@example.com")
    login(open_client, "pending2@example.com")
    r = open_client.get(P2)
    assert r.status_code == 409 and r.json()["code"] == "not_admitted"


# --- projects -------------------------------------------------------------------------------


def test_phase1_suggestions_do_not_restrict_the_project(
    open_client: TestClient, h: Harness
) -> None:
    sid = admit(open_client, h, "sugg@example.com")
    enrolment = h.sql("SELECT id FROM enrolments WHERE student_id = :s", {"s": sid})[0][0]
    h.sql(
        "INSERT INTO phase1_student_roles (enrolment_id, student_id, sequence, title, is_preferred) "
        "VALUES (:e, :s, 1, 'Data Analyst', true)",
        {"e": enrolment, "s": sid},
    )
    role_id = h.sql("SELECT id FROM phase1_student_roles WHERE student_id = :s", {"s": sid})[0][0]
    for kind, rank, name, core in (("skill", 1, "SQL", True), ("tool", 1, "Power BI", False)):
        h.sql(
            "INSERT INTO phase1_role_findings (student_role_id, kind, rank, name, is_core) "
            "VALUES (:r, CAST(:k AS skill_kind), :n, :name, :c)",
            {"r": role_id, "k": kind, "n": rank, "name": name, "c": core},
        )
    view = ok(open_client.get(P2))
    assert view["suggestions"]["preferred_role"]["title"] == "Data Analyst"
    assert view["suggestions"]["core_skills"] == ["SQL"]
    assert view["suggestions"]["tools"] == ["Power BI"]
    # The student may still choose a different direction.
    p = new_project(open_client, target_role="Business Analyst", source_role_id=str(role_id))
    assert p["target_role"] == "Business Analyst" and p["source_role_id"] == str(role_id)


def test_one_active_project_and_archive_keeps_everything(
    open_client: TestClient, h: Harness
) -> None:
    sid = admit(open_client, h, "arch@example.com")
    p = new_project(open_client, skills=["SQL", "sql", " Python "], tools=["Power BI"])
    assert p["skills"] == ["SQL", "Python"]  # cleaned and de-duplicated
    r = open_client.post(
        f"{P2}/projects",
        headers=csrf(open_client),
        json={"target_role": "X Role", "title": "Another"},
    )
    assert r.status_code == 409 and r.json()["code"] == "active_project_exists"
    ok(open_client.patch(f"{P2}/projects/{p['id']}", headers=csrf(open_client),
                         json={"problem_statement": "Which regions drive margin?"}))  # fmt: skip
    task = add_task(open_client, p["id"], "daily", "Practise one SQL problem")
    ok(tick(open_client, task["id"], TODAY))
    ok(upload(open_client, p["id"], [ef.SAMPLES["pdf"]]), 201)
    ok(open_client.post(f"{P2}/projects/{p['id']}/archive", headers=csrf(open_client)))

    # Archived: read-only, nothing lost.
    for r in (
        open_client.patch(f"{P2}/projects/{p['id']}", headers=csrf(open_client), json={"title": "New"}),
        open_client.post(f"{P2}/projects/{p['id']}/tasks", headers=csrf(open_client),
                         json={"cadence": "daily", "title": "x"}),
        tick(open_client, task["id"], TODAY),
        upload(open_client, p["id"], [ef.SAMPLES["png"]]),
    ):  # fmt: skip
        assert r.status_code == 409 and r.json()["code"] == "project_archived"
    counts = h.sql(
        "SELECT (SELECT count(*) FROM phase2_tasks WHERE student_id = :s), "
        "(SELECT count(*) FROM phase2_task_completions WHERE student_id = :s), "
        "(SELECT count(*) FROM phase2_evidence WHERE student_id = :s AND deleted_at IS NULL)",
        {"s": sid},
    )
    assert counts == [(1, 1, 1)]
    archived = ok(open_client.get(f"{P2}/projects/{p['id']}"))
    assert archived["project"]["status"] == "archived"
    assert archived["progress"]["cadences"]["daily"]["all_time"]["done"] == 1

    second = new_project(open_client, title="Customer churn study")
    items = ok(open_client.get(f"{P2}/projects"))["items"]
    assert [i["status"] for i in items] == ["active", "archived"]
    assert ok(open_client.get(P2))["active"]["project"]["id"] == second["id"]


# --- milestones ---------------------------------------------------------------------------------


def test_milestones_order_complete_and_delete(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "mile@example.com")
    p = new_project(open_client)
    for t in ("Dataset", "SQL analysis", "Power BI dashboard"):
        out = ok(open_client.post(f"{P2}/projects/{p['id']}/milestones", headers=csrf(open_client),
                                  json={"title": t}), 201)  # fmt: skip
    ids = [m["id"] for m in out["items"]]
    out = ok(open_client.patch(f"{P2}/milestones/{ids[2]}", headers=csrf(open_client),
                               json={"position": 1}))  # fmt: skip
    assert [m["title"] for m in out["items"]] == ["Power BI dashboard", "Dataset", "SQL analysis"]
    out = ok(open_client.patch(f"{P2}/milestones/{ids[0]}", headers=csrf(open_client),
                               json={"completed": True}))  # fmt: skip
    assert next(m for m in out["items"] if m["id"] == ids[0])["completed"] is True
    task = add_task(open_client, p["id"], "weekly", "KPI query pack", milestone_id=ids[1])
    out = ok(open_client.delete(f"{P2}/milestones/{ids[1]}", headers=csrf(open_client)))
    assert [m["position"] for m in out["items"]] == [1, 2]
    tasks = ok(open_client.get(f"{P2}/projects/{p['id']}/tasks"))["items"]
    assert tasks[0]["id"] == task["id"] and tasks[0]["milestone_id"] is None  # kept, unlinked
    progress = ok(open_client.get(f"{P2}/projects/{p['id']}/progress"))
    assert progress["overall"] == {"basis": "milestones", "completed": 1, "total": 2, "pct": 50.0}


# --- recurring tasks ----------------------------------------------------------------------------


def test_each_cadence_ticks_per_period_only(open_client: TestClient, h: Harness) -> None:
    sid = admit(open_client, h, "ticks@example.com")
    p = new_project(open_client)
    for cadence in Cadence:
        task = add_task(open_client, p["id"], cadence.value, f"{cadence.value} task")
        current = period_start(cadence, TODAY)
        out = ok(tick(open_client, task["id"], current))
        assert out["period"]["items"][0]["state"] == "done"
        ok(tick(open_client, task["id"], current))  # idempotent
        # The next period starts unticked; it is in the future and cannot be ticked.
        nxt = {Cadence.DAILY: current + timedelta(days=1),
               Cadence.WEEKLY: current + timedelta(days=7),
               Cadence.QUARTERLY: date(current.year + (current.month == 10),
                                       (current.month + 2) % 12 + 1, 1)}[cadence]  # fmt: skip
        r = tick(open_client, task["id"], nxt)
        assert r.status_code == 422 and r.json()["code"] == "period_in_future"
    assert h.sql(
        "SELECT cadence::text, count(*) FROM phase2_task_completions WHERE student_id = :s "
        "GROUP BY 1 ORDER BY 1",
        {"s": sid},
    ) == [("daily", 1), ("quarterly", 1), ("weekly", 1)]
    weekly = ok(open_client.get(f"{P2}/projects/{p['id']}/tasks?cadence=weekly"))["items"][0]
    monday = period_start(Cadence.WEEKLY, TODAY)
    misaligned = monday + timedelta(days=1)
    r = tick(open_client, weekly["id"], misaligned)
    assert r.status_code == 422 and r.json()["code"] == "period_misaligned"
    # Untick removes only that period's record.
    ok(
        open_client.delete(
            f"{P2}/tasks/{weekly['id']}/completions/{monday}", headers=csrf(open_client)
        )
    )
    assert h.sql(
        "SELECT count(*) FROM phase2_task_completions WHERE task_id = :t", {"t": weekly["id"]}
    ) == [(0,)]


def _backdate(h: Harness, task_id: str, start: date, closed: datetime | None = None) -> None:
    h.sql("UPDATE phase2_tasks SET active_from = :d WHERE id = :t", {"d": start, "t": task_id})
    h.sql(
        "UPDATE phase2_task_windows SET starts_on = :d, closed_at = :c WHERE task_id = :t",
        {"d": start, "c": closed, "t": task_id},
    )


def test_late_completion_missed_periods_and_history(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "late@example.com")
    p = new_project(open_client)
    task = add_task(open_client, p["id"], "daily", "Write a project log")
    _backdate(h, task["id"], days_ago(5))
    out = ok(tick(open_client, task["id"], days_ago(3)))
    assert out["period"]["items"][0]["state"] == "done_late"  # ticked after that day ended
    ok(tick(open_client, task["id"], TODAY))
    r = tick(open_client, task["id"], days_ago(6))  # before the task existed
    assert r.status_code == 422 and r.json()["code"] == "period_outside_active_window"

    history = ok(open_client.get(
        f"{P2}/projects/{p['id']}/history",
        params={"cadence": "daily", "from": days_ago(5).isoformat(), "to": TODAY.isoformat()},
    ))  # fmt: skip
    states = {x["period_start"]: x["items"][0]["state"] for x in history["periods"]}
    assert states == {
        days_ago(5).isoformat(): "missed",
        days_ago(4).isoformat(): "missed",
        days_ago(3).isoformat(): "done_late",
        days_ago(2).isoformat(): "missed",
        days_ago(1).isoformat(): "missed",
        TODAY.isoformat(): "done",
    }
    missed = ok(open_client.get(f"{P2}/projects/{p['id']}/missed?cadence=daily"))
    assert missed["total"] == 4
    assert missed["items"][0]["period_start"] == days_ago(1).isoformat()  # newest first
    rate = ok(open_client.get(f"{P2}/projects/{p['id']}/tasks"))["items"][0]["rate"]
    assert rate == {"expected": 6, "done": 2, "missed": 4, "pct": 33.3}
    r = open_client.get(
        f"{P2}/projects/{p['id']}/history",
        params={"cadence": "daily", "from": days_ago(200).isoformat(), "to": TODAY.isoformat()},
    )
    assert r.status_code == 422 and r.json()["code"] == "range_too_large"


def test_archive_and_restore_keep_history_and_skip_the_gap(
    open_client: TestClient, h: Harness
) -> None:
    admit(open_client, h, "restore@example.com")
    p = new_project(open_client)
    task = add_task(open_client, p["id"], "daily", "Practise SQL")
    ok(open_client.post(f"{P2}/tasks/{task['id']}/archive", headers=csrf(open_client)))
    r = tick(open_client, task["id"], TODAY)
    assert r.status_code == 409 and r.json()["code"] == "task_archived"
    # Simulate: active from 10 days ago, archived 6 days ago (06:00 IST), restored today.
    archived_at = datetime.combine(days_ago(6), datetime.min.time(), tzinfo=UTC)
    _backdate(h, task["id"], days_ago(10), archived_at)
    ok(
        tick_restore := open_client.post(
            f"{P2}/tasks/{task['id']}/restore", headers=csrf(open_client)
        )
    )
    assert tick_restore.json()["task"]["archived"] is False
    windows = h.sql(
        "SELECT starts_on, closed_at IS NULL FROM phase2_task_windows WHERE task_id = :t "
        "ORDER BY starts_on",
        {"t": task["id"]},
    )
    assert windows == [(days_ago(10), False), (TODAY, True)]
    rate = ok(open_client.get(f"{P2}/projects/{p['id']}/tasks"))["items"][0]["rate"]
    # 10..7 days ago (4 missed, kept) + today (pending); the archived gap is not counted.
    assert rate == {"expected": 5, "done": 0, "missed": 4, "pct": 0.0}
    tasks_archived = ok(open_client.get(f"{P2}/projects/{p['id']}/tasks"))["items"]
    assert tasks_archived[0]["archived"] is False


def test_delete_only_without_history(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "del@example.com")
    p = new_project(open_client)
    keep = add_task(open_client, p["id"], "weekly", "Weekly review")
    ok(tick(open_client, keep["id"], period_start(Cadence.WEEKLY, TODAY)))
    r = open_client.delete(f"{P2}/tasks/{keep['id']}", headers=csrf(open_client))
    assert r.status_code == 409 and r.json()["code"] == "task_has_history"
    spare = add_task(open_client, p["id"], "weekly", "Typo task")
    ok(open_client.delete(f"{P2}/tasks/{spare['id']}", headers=csrf(open_client)))
    assert [t["id"] for t in ok(open_client.get(f"{P2}/projects/{p['id']}/tasks"))["items"]] == [
        keep["id"]
    ]


def test_cadence_cannot_be_changed(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "cad@example.com")
    p = new_project(open_client)
    task = add_task(open_client, p["id"], "daily", "Read docs")
    r = open_client.patch(f"{P2}/tasks/{task['id']}", headers=csrf(open_client),
                          json={"cadence": "weekly"})  # fmt: skip
    assert r.status_code == 422


def test_today_follows_india_time(
    open_client: TestClient, h: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    admit(open_client, h, "ist@example.com")
    p = new_project(open_client)
    task = add_task(open_client, p["id"], "daily", "Daily stand-up note")
    # At 18:30 UTC it is already the next day in India: that day is "today" and tickable.
    india_tomorrow = TODAY + timedelta(days=1)
    monkeypatch.setattr(phase2_module, "today_in_india", lambda: india_tomorrow)
    view = ok(open_client.get(f"{P2}/projects/{p['id']}/periods/daily/{india_tomorrow}"))
    assert view["is_current"] is True
    ok(tick(open_client, task["id"], india_tomorrow))


def test_period_view_shows_upcoming_without_expecting_it(
    open_client: TestClient, h: Harness
) -> None:
    admit(open_client, h, "future@example.com")
    p = new_project(open_client)
    add_task(open_client, p["id"], "daily", "Practise SQL")
    future = TODAY + timedelta(days=3)
    view = ok(open_client.get(f"{P2}/projects/{p['id']}/periods/daily/{future}"))
    assert view["is_future"] and view["expected"] == 0 and view["pct"] is None
    assert [u["title"] for u in view["upcoming"]] == ["Practise SQL"]


def test_database_enforces_alignment_and_one_tick_per_period(
    open_client: TestClient, h: Harness
) -> None:
    sid = admit(open_client, h, "dbrules@example.com")
    p = new_project(open_client)
    task = add_task(open_client, p["id"], "weekly", "Weekly report")
    monday = period_start(Cadence.WEEKLY, TODAY)
    with pytest.raises(Exception, match="period_start_aligned"):
        h.sql(
            "INSERT INTO phase2_task_completions (task_id, period_start, student_id, cadence) "
            "VALUES (:t, :d, :s, 'weekly')",
            {"t": task["id"], "d": monday + timedelta(days=2), "s": sid},
        )
    with pytest.raises(Exception, match="foreign key"):  # cadence must match the task's
        h.sql(
            "INSERT INTO phase2_task_completions (task_id, period_start, student_id, cadence) "
            "VALUES (:t, :d, :s, 'daily')",
            {"t": task["id"], "d": TODAY, "s": sid},
        )
    ok(tick(open_client, task["id"], monday))
    with pytest.raises(Exception, match="duplicate key"):
        h.sql(
            "INSERT INTO phase2_task_completions (task_id, period_start, student_id, cadence) "
            "VALUES (:t, :d, :s, 'weekly')",
            {"t": task["id"], "d": monday, "s": sid},
        )
    with pytest.raises(Exception, match="permission denied"):
        h.sql("UPDATE phase2_task_completions SET note = 'x'")
    with pytest.raises(Exception, match="permission denied"):
        h.sql("DELETE FROM phase2_projects")
    with pytest.raises(Exception, match="permission denied"):
        h.sql("DELETE FROM phase2_evidence")


# --- evidence -------------------------------------------------------------------------------


def test_every_allowed_type_uploads_and_downloads_safely(
    open_client: TestClient, h: Harness, api_settings: Settings
) -> None:
    sid = admit(open_client, h, "files@example.com")
    p = new_project(open_client)
    out = ok(upload(open_client, p["id"], list(ef.SAMPLES.values()), title="Week 1"), 201)
    assert out["uploaded"] == 10 and out["rejected"] == 0
    items = ok(open_client.get(f"{P2}/projects/{p['id']}/evidence"))["items"]
    assert {i["file_type"] for i in items} == set(ef.SAMPLES)
    keys = h.sql(
        "SELECT storage_key, sha256 FROM phase2_evidence WHERE student_id = :s", {"s": sid}
    )
    assert all(k.startswith(f"phase2/{sid}/") for k, _ in keys)
    for item in items:
        _, data = ef.SAMPLES[item["file_type"]]
        r = open_client.get(f"{P2}/evidence/{item['id']}/file")
        assert r.status_code == 200 and r.content == data
        assert r.headers["x-content-type-options"] == "nosniff"
        assert "sandbox" in r.headers["content-security-policy"]
        disposition = r.headers["content-disposition"]
        if item["file_type"] in ("png", "jpeg", "webp"):
            assert disposition.startswith("inline") and item["previewable"]
        else:
            assert disposition.startswith("attachment")
        if item["file_type"] == "ipynb":
            assert r.headers["content-type"] == "application/octet-stream"  # never rendered


def test_invalid_files_are_reported_and_not_stored(open_client: TestClient, h: Harness) -> None:
    sid = admit(open_client, h, "badfiles@example.com")
    p = new_project(open_client)
    out = ok(upload(open_client, p["id"], [
        ef.SAMPLES["pdf"],
        ("dashboard.png", ef.image("JPEG")),  # wrong content for the extension
        ("tool.exe", b"MZ executable"),
        ("model.xlsx", ef.xlsx(macro=True)),
    ]), 201)  # fmt: skip
    assert out["uploaded"] == 1 and out["rejected"] == 3
    codes = [r.get("code") for r in out["results"]]
    assert codes == [None, "file_content_mismatch", "file_type_not_allowed", "macros_not_allowed"]
    assert h.sql("SELECT count(*) FROM phase2_evidence WHERE student_id = :s", {"s": sid}) == [(1,)]
    r = upload(open_client, p["id"], [ef.SAMPLES["csv"]] * 11)
    assert r.status_code == 422 and r.json()["code"] == "too_many_files"


def test_evidence_never_completes_tasks_or_milestones(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "noauto@example.com")
    p = new_project(open_client)
    m = ok(open_client.post(f"{P2}/projects/{p['id']}/milestones", headers=csrf(open_client),
                            json={"title": "Power BI"}), 201)["items"][0]  # fmt: skip
    task = add_task(open_client, p["id"], "daily", "Build a visual", milestone_id=m["id"])
    ok(upload(open_client, p["id"], [ef.SAMPLES["png"]], kind="dashboard_screenshot",
              milestone_id=m["id"], task_id=task["id"]), 201)  # fmt: skip
    view = ok(open_client.get(f"{P2}/projects/{p['id']}/periods/daily/{TODAY}"))
    assert view["items"][0]["state"] == "pending" and view["done"] == 0
    bundle = ok(open_client.get(f"{P2}/projects/{p['id']}"))
    assert bundle["milestones"][0]["completed"] is False
    assert bundle["progress"]["evidence"] == {"dashboard_screenshot": 1}


def test_delete_evidence_removes_the_file_and_keeps_the_record(
    open_client: TestClient, h: Harness, api_settings: Settings
) -> None:
    sid = admit(open_client, h, "rmfile@example.com")
    p = new_project(open_client)
    item = ok(upload(open_client, p["id"], [ef.SAMPLES["docx"]]), 201)["results"][0]["evidence"]
    key = h.sql("SELECT storage_key FROM phase2_evidence WHERE id = :e", {"e": item["id"]})[0][0]
    path = api_settings.upload_dir / key
    assert path.is_file()
    ok(open_client.patch(f"{P2}/evidence/{item['id']}", headers=csrf(open_client),
                         json={"title": "Requirements doc", "kind": "document"}))  # fmt: skip
    ok(open_client.delete(f"{P2}/evidence/{item['id']}", headers=csrf(open_client)))
    assert not path.exists()
    assert open_client.get(f"{P2}/evidence/{item['id']}/file").status_code == 404
    assert ok(open_client.get(f"{P2}/projects/{p['id']}/evidence"))["items"] == []
    row = h.sql(
        "SELECT deleted_at IS NOT NULL FROM phase2_evidence WHERE student_id = :s", {"s": sid}
    )
    assert row == [(True,)]
    actions = {a for (a,) in h.sql("SELECT action FROM audit_logs WHERE action LIKE 'phase2.%'")}
    assert {
        "phase2.project_created",
        "phase2.evidence_uploaded",
        "phase2.evidence_deleted",
    } <= actions


# --- isolation and staff --------------------------------------------------------------------


def test_students_cannot_reach_each_others_data(open_client: TestClient, h: Harness) -> None:
    owner = admit(open_client, h, "owner2@example.com")
    p = new_project(open_client)
    task = add_task(open_client, p["id"], "daily", "Owner task")
    m = ok(open_client.post(f"{P2}/projects/{p['id']}/milestones", headers=csrf(open_client),
                            json={"title": "Owner milestone"}), 201)["items"][0]  # fmt: skip
    ev = ok(upload(open_client, p["id"], [ef.SAMPLES["pdf"]]), 201)["results"][0]["evidence"]

    intruder = admit(open_client, h, "intruder2@example.com")
    for r in (
        open_client.get(f"{P2}/projects/{p['id']}"),
        open_client.get(f"{P2}/projects/{p['id']}/tasks"),
        open_client.get(f"{P2}/projects/{p['id']}/evidence"),
        open_client.patch(f"{P2}/projects/{p['id']}", headers=csrf(open_client), json={"title": "Mine"}),
        tick(open_client, task["id"], TODAY),
        open_client.post(f"{P2}/tasks/{task['id']}/archive", headers=csrf(open_client)),
        open_client.patch(f"{P2}/milestones/{m['id']}", headers=csrf(open_client), json={"completed": True}),
        open_client.get(f"{P2}/evidence/{ev['id']}/file"),
        open_client.delete(f"{P2}/evidence/{ev['id']}", headers=csrf(open_client)),
    ):  # fmt: skip
        assert r.status_code == 404, r.text
    # Linking the intruder's own project to the owner's milestone/task is refused too.
    mine = new_project(open_client, title="Intruder project")
    r = upload(open_client, mine["id"], [ef.SAMPLES["png"]], milestone_id=m["id"])
    assert r.status_code == 422
    # The database refuses cross-student rows even if the API were bypassed.
    with pytest.raises(Exception, match="foreign key"):
        h.sql(
            "INSERT INTO phase2_task_completions (task_id, period_start, student_id, cadence) "
            "VALUES (:t, :d, :s, 'daily')",
            {"t": task["id"], "d": TODAY, "s": intruder},
        )
    assert h.sql(
        "SELECT count(*) FROM phase2_task_completions WHERE student_id = :s", {"s": owner}
    ) == [(0,)]


def test_staff_read_only_and_scoped(open_client: TestClient, h: Harness) -> None:
    sid = admit(open_client, h, "staff2@example.com")
    p = new_project(open_client)
    task = add_task(open_client, p["id"], "daily", "Daily task")
    ok(tick(open_client, task["id"], TODAY))
    ev = ok(upload(open_client, p["id"], [ef.SAMPLES["png"]]), 201)["results"][0]["evidence"]
    login(open_client, "mentor-staff2@example.com")
    view = ok(open_client.get(f"{API}/staff/students/{sid}/phase-2"))
    assert view["projects"][0]["project"]["id"] == p["id"]
    assert view["projects"][0]["progress"]["cadences"]["daily"]["current"]["done"] == 1
    assert len(view["projects"][0]["evidence"]) == 1
    hist = ok(open_client.get(f"{API}/staff/students/{sid}/phase-2/history", params={
        "project_id": p["id"], "cadence": "daily", "from": TODAY.isoformat(), "to": TODAY.isoformat()
    }))  # fmt: skip
    assert hist["periods"][0]["done"] == 1
    f = open_client.get(f"{API}/staff/students/{sid}/phase-2/evidence/{ev['id']}/file")
    assert f.status_code == 200
    # Staff cannot use student routes or write anything.
    assert open_client.get(P2).status_code == 403
    assert (
        open_client.post(
            f"{API}/staff/students/{sid}/phase-2", headers=csrf(open_client)
        ).status_code
        == 405
    )
    _, other = h.create_staff("mentor", email="other-mentor2@example.com")
    login(open_client, other)
    assert open_client.get(f"{API}/staff/students/{sid}/phase-2").status_code == 404
