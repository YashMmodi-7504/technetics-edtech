"""Phase 3 (Digital Footprint) API against PostgreSQL: access policy, instruction checkboxes,
GitHub link records (validation, canonical storage, duplicates, replace/clear), the
"accessible but not eligible" state, completion through the phase engine, read-only after
completion, isolation and staff read-only access.

All data is synthetic test data in the test database. GitHub is never contacted.
"""

import uuid
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

import app.api.v1.phase3 as phase3_module
from app.core.config import Settings
from app.main import create_app
from app.models.phase3 import STEP_KEYS
from app.services.phase3_content import STEPS
from tests.api.conftest import Harness, csrf, login
from tests.api.test_phase_access import admit

pytestmark = pytest.mark.db
API = "/api/v1"
P3 = f"{API}/student/phase-3"
CATEGORIES = ("sql", "python", "power_bi")


@pytest.fixture
def open_client(api_settings: Settings, clean_db: None) -> Iterator[TestClient]:
    settings = api_settings.model_copy(update={"phase_access_policy": "open"})
    with TestClient(create_app(settings), raise_server_exceptions=True) as c:
        yield c


def ok(r: Any, *codes: int) -> Any:
    assert r.status_code in (codes or (200,)), (r.status_code, r.text)
    return r.json()


def save(c: TestClient, category: str, slot: int, url: str, title: str = "Retail KPIs") -> Any:
    return c.put(
        f"{P3}/repositories/{category}/{slot}", headers=csrf(c), json={"title": title, "url": url}
    )


def fill_all(c: TestClient, owner: str = "example-student-dev") -> None:
    for category in CATEGORIES:
        for slot in range(1, 11):
            ok(save(c, category, slot, f"https://github.com/{owner}/{category}-project-{slot}",
                    f"{category} project {slot}"))  # fmt: skip


def unlock_phase3(h: Harness, sid: str) -> None:
    """Test set-up: unlock Phase 3 in the sequence exactly as the phase engine would (the
    database guard requires the engine flag). The application never does this itself."""
    student = uuid.UUID(sid)  # a DO block takes no bind parameters; a parsed UUID is safe
    h.sql_as_migrator(
        "DO $$ BEGIN PERFORM set_config('app.phase_engine', 'on', true); "  # noqa: S608
        "UPDATE student_phase_progress SET status = 'in_progress', unlocked_at = now() "
        f"WHERE student_id = '{student}' AND phase_number = 3; END $$"
    )


def phase_statuses(h: Harness, sid: str) -> list[str]:
    rows = h.sql(
        "SELECT status::text FROM student_phase_progress WHERE student_id = :s ORDER BY phase_number",
        {"s": sid},
    )
    return [r[0] for r in rows]


# --- content and access -------------------------------------------------------------------


def test_instruction_content_matches_the_database_step_keys() -> None:
    assert tuple(s.key for s in STEPS) == STEP_KEYS
    assert [s.number for s in STEPS] == [1, 2, 3, 4, 5, 6]
    linkedin = next(s for s in STEPS if s.key == "linkedin_sharing")
    assert "<GitHub repository link>" in linkedin.templates[0].text
    assert all(e.startswith("Example only") for s in STEPS for e in s.examples)


def test_sequential_policy_blocks_phase3(client: TestClient, h: Harness) -> None:
    admit(client, h, "seq3@example.com")
    r = client.get(P3)
    assert r.status_code == 403 and r.json()["code"] == "phase_not_accessible"


def test_open_policy_allows_phase3_without_phase1_or_2(open_client: TestClient, h: Harness) -> None:
    sid = admit(open_client, h, "open3@example.com")
    view = ok(open_client.get(P3))
    assert view["access_policy"] == "open"
    assert [s["key"] for s in view["steps"]] == list(STEP_KEYS)
    assert view["statuses"]["links_valid"] == 0 and view["statuses"]["links_total"] == 30
    assert view["submission"]["state"] == "links_incomplete"
    assert view["phase"] == {"status": "locked", "completed_at": None,
                             "completed_by_validation": False, "eligible_for_completion": False}  # fmt: skip
    assert "does not visit GitHub" in view["validation_note"]
    assert phase_statuses(h, sid) == ["in_progress", "locked", "locked", "locked"]


def test_no_upload_or_linkedin_endpoints_exist(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "nofiles@example.com")
    for path in ("/evidence", "/uploads", "/files", "/linkedin", "/screenshots"):
        assert open_client.post(f"{P3}{path}", headers=csrf(open_client)).status_code in (404, 405)
    r = open_client.put(f"{P3}/repositories/sql/1", headers=csrf(open_client),
                        json={"title": "Sales", "url": "https://github.com/a/b",
                              "linkedin_url": "https://linkedin.com/x"})  # fmt: skip
    assert r.status_code == 422  # unknown fields are refused


# --- instruction checkboxes -----------------------------------------------------------------


def test_steps_tick_untick_and_persist(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "steps3@example.com")
    view = ok(open_client.post(f"{P3}/steps/github_profile", headers=csrf(open_client)))
    assert next(s for s in view["steps"] if s["key"] == "github_profile")["completed"] is True
    assert ok(open_client.get(P3))["statuses"]["instruction_steps_completed"] == 1
    view = ok(open_client.delete(f"{P3}/steps/github_profile", headers=csrf(open_client)))
    assert view["statuses"]["instruction_steps_completed"] == 0
    assert open_client.post(f"{P3}/steps/nonsense", headers=csrf(open_client)).status_code == 404


# --- repository records ---------------------------------------------------------------------


def test_links_are_validated_and_stored_canonically(open_client: TestClient, h: Harness) -> None:
    sid = admit(open_client, h, "links3@example.com")
    out = ok(save(open_client, "sql", 1, "  http://www.github.com/Example-Student-Dev/Retail-SQL.git/tree/main  ",
                  "  Retail   sales KPIs "))  # fmt: skip
    assert out["record"]["url"] == "https://github.com/Example-Student-Dev/Retail-SQL"
    assert out["record"]["title"] == "Retail sales KPIs" and out["record"]["valid"] is True
    assert out["overview"]["statuses"]["links"]["sql"] == {"valid": 1, "total": 10}
    stored = h.sql(
        "SELECT url, repo_key, validator_version FROM phase3_repositories WHERE student_id = :s",
        {"s": sid},
    )
    assert stored == [
        (
            "https://github.com/Example-Student-Dev/Retail-SQL",
            "example-student-dev/retail-sql",
            "p3-gh-1.0",
        )
    ]
    for url, code in (
        ("https://github.com/example-student-dev", "github_profile_link"),
        ("https://gitlab.com/example-student/x", "invalid_github_url"),
        ("javascript:alert(1)", "invalid_github_url"),
        ("https://github.com/settings/profile", "not_a_repository"),
    ):
        r = save(open_client, "sql", 2, url)
        assert r.status_code == 422 and r.json()["code"] == code
        assert r.json()["errors"][0]["field"] == "url"
    r = save(open_client, "sql", 2, "https://github.com/example-student/ok", title="ab")
    assert r.status_code == 422 and r.json()["errors"][0]["field"] == "title"
    assert save(open_client, "sql", 11, "https://github.com/example-student/x").status_code == 404
    assert save(open_client, "excel", 1, "https://github.com/example-student/x").status_code == 422
    assert h.sql("SELECT count(*) FROM phase3_repositories WHERE student_id = :s", {"s": sid}) == [
        (1,)
    ]


def test_duplicates_are_refused_within_one_student_only(
    open_client: TestClient, h: Harness
) -> None:
    admit(open_client, h, "dup3a@example.com")
    ok(save(open_client, "sql", 1, "https://github.com/example-student/shared-repo"))
    r = save(open_client, "python", 4, "https://GitHub.com/EXAMPLE-STUDENT/Shared-Repo/")
    assert r.status_code == 422 and r.json()["code"] == "duplicate_repository"
    assert "SQL project 1" in r.json()["detail"]
    ok(
        save(
            open_client, "sql", 1, "https://github.com/example-student/shared-repo", "Renamed title"
        )
    )  # same slot
    # Another student may submit the same repository (Q5).
    admit(open_client, h, "dup3b@example.com")
    ok(save(open_client, "power_bi", 1, "https://github.com/example-student/shared-repo"))


def test_replace_and_clear_slots(open_client: TestClient, h: Harness) -> None:
    sid = admit(open_client, h, "replace3@example.com")
    ok(save(open_client, "python", 3, "https://github.com/example-student/first"))
    ok(save(open_client, "python", 3, "https://github.com/example-student/second", "Second title"))
    repos = ok(open_client.get(f"{P3}/repositories"))["categories"]
    assert repos["python"][2]["url"] == "https://github.com/example-student/second"
    assert repos["python"][0] is None and len(repos["python"]) == 10
    ok(open_client.delete(f"{P3}/repositories/python/3", headers=csrf(open_client)))
    assert h.sql("SELECT count(*) FROM phase3_repositories WHERE student_id = :s", {"s": sid}) == [
        (0,)
    ]
    actions = [
        a
        for (a,) in h.sql("SELECT action FROM audit_logs WHERE action LIKE 'phase3.%' ORDER BY id")
    ]
    assert actions == [
        "phase3.repository_saved",
        "phase3.repository_saved",
        "phase3.repository_cleared",
    ]


def test_save_rate_limit(
    open_client: TestClient, h: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    admit(open_client, h, "rate3@example.com")
    monkeypatch.setattr(phase3_module, "SAVES_PER_HOUR", 2)
    ok(save(open_client, "sql", 1, "https://github.com/example-student/one"))
    ok(save(open_client, "sql", 2, "https://github.com/example-student/two"))
    r = save(open_client, "sql", 3, "https://github.com/example-student/three")
    assert r.status_code == 429 and r.json()["code"] == "too_many_saves"


# --- readiness and completion ---------------------------------------------------------------


def test_accessible_but_not_eligible_never_completes(open_client: TestClient, h: Harness) -> None:
    """Open policy: Phase 3 is reachable while still locked in the sequence. All 30 valid links
    make it ready for submission, but it is not completed and no status is forced."""
    sid = admit(open_client, h, "notelig@example.com")
    r = open_client.post(f"{P3}/submit", headers=csrf(open_client))
    assert r.status_code == 409 and r.json()["code"] == "requirements_not_met"
    assert len(r.json()["errors"]) == 30
    fill_all(open_client)
    view = ok(open_client.get(P3))
    assert view["statuses"]["all_links_valid"] is True and view["statuses"]["links_valid"] == 30
    assert view["submission"]["state"] == "ready_not_eligible"  # saving the 30th didn't complete
    assert view["phase"]["status"] == "locked" and view["phase"]["eligible_for_completion"] is False
    r = open_client.post(f"{P3}/submit", headers=csrf(open_client))
    assert r.status_code == 409 and r.json()["code"] == "phase_not_unlocked"
    assert phase_statuses(h, sid) == ["in_progress", "locked", "locked", "locked"]
    reviews = h.sql(
        "SELECT count(*) FROM phase_reviews r JOIN student_phase_progress p ON p.id = r.progress_id "
        "WHERE p.student_id = :s AND p.phase_number = 3 AND r.action = 'auto_approved'",
        {"s": sid},
    )
    assert reviews == [(0,)]
    # Still editable.
    ok(save(open_client, "sql", 1, "https://github.com/example-student-dev/renamed", "Renamed"))


def test_submit_completes_an_unlocked_phase3_after_revalidation(
    open_client: TestClient, h: Harness
) -> None:
    sid = admit(open_client, h, "elig@example.com")
    unlock_phase3(h, sid)
    fill_all(open_client)
    assert ok(open_client.get(P3))["submission"]["state"] == "ready"
    # Re-validation at submit: a stored value the validator no longer accepts blocks completion.
    h.sql(
        "UPDATE phase3_repositories SET url = 'https://github.com/settings/x' "
        "WHERE student_id = :s AND category = 'sql' AND slot = 5",
        {"s": sid},
    )
    r = open_client.post(f"{P3}/submit", headers=csrf(open_client))
    assert r.status_code == 409 and r.json()["code"] == "requirements_not_met"
    assert r.json()["errors"] == [{"field": "sql.5", "message":
        "SQL project 5: the saved link is no longer valid. Paste it again."}]  # fmt: skip
    ok(
        save(
            open_client,
            "sql",
            5,
            "https://github.com/example-student-dev/sql-project-5",
            "sql project 5",
        )
    )

    view = ok(open_client.post(f"{P3}/submit", headers=csrf(open_client)))
    assert view["phase"]["status"] == "completed" and view["phase"]["completed_by_validation"]
    assert view["submission"]["state"] == "completed" and view["editable"] is False
    assert phase_statuses(h, sid) == ["in_progress", "locked", "completed", "in_progress"]
    row = h.sql(
        "SELECT completion_mode::text, completed_by FROM student_phase_progress "
        "WHERE student_id = :s AND phase_number = 3",
        {"s": sid},
    )
    assert row == [("automated_validation", None)]
    actions = {a for (a,) in h.sql("SELECT action FROM audit_logs WHERE action LIKE 'phase%'")}
    assert {"phase3.submitted", "phase.auto_completed"} <= actions
    # Read-only after completion.
    r = save(open_client, "sql", 1, "https://github.com/example-student-dev/new")
    assert r.status_code == 409 and r.json()["code"] == "phase_locked"
    assert (
        open_client.delete(f"{P3}/repositories/sql/1", headers=csrf(open_client)).status_code == 409
    )
    assert (
        open_client.post(f"{P3}/steps/footprint_why", headers=csrf(open_client)).status_code == 409
    )
    assert open_client.post(f"{P3}/submit", headers=csrf(open_client)).status_code == 409


def test_checkboxes_are_not_required_for_completion(open_client: TestClient, h: Harness) -> None:
    sid = admit(open_client, h, "nocheck@example.com")
    unlock_phase3(h, sid)
    fill_all(open_client)
    view = ok(open_client.post(f"{P3}/submit", headers=csrf(open_client)))
    assert view["statuses"]["instruction_steps_completed"] == 0
    assert view["phase"]["status"] == "completed"


# --- isolation and staff --------------------------------------------------------------------


def test_students_cannot_reach_each_others_links(open_client: TestClient, h: Harness) -> None:
    owner = admit(open_client, h, "owner3@example.com")
    ok(save(open_client, "sql", 1, "https://github.com/owner/private-ish"))
    intruder = admit(open_client, h, "intruder3@example.com")
    repos = ok(open_client.get(f"{P3}/repositories"))["categories"]
    assert all(slot is None for slots in repos.values() for slot in slots)
    ok(open_client.delete(f"{P3}/repositories/sql/1", headers=csrf(open_client)))  # their own slot
    assert h.sql(
        "SELECT count(*) FROM phase3_repositories WHERE student_id = :s", {"s": owner}
    ) == [(1,)]
    enrolment = h.sql("SELECT id FROM enrolments WHERE student_id = :s", {"s": owner})[0][0]
    with pytest.raises(Exception, match="foreign key"):
        h.sql(
            "INSERT INTO phase3_repositories (enrolment_id, student_id, category, slot, title, url, "
            "repo_key, validator_version) VALUES (:e, :s, 'sql', 2, 'Title', "
            "'https://github.com/x/y', 'x/y', 'p3-gh-1.0')",
            {"e": enrolment, "s": intruder},
        )
    with pytest.raises(Exception, match="url_canonical"):
        h.sql(
            "INSERT INTO phase3_repositories (enrolment_id, student_id, category, slot, title, url, "
            "repo_key, validator_version) VALUES (:e, :s, 'sql', 3, 'Title', "
            "'javascript:alert(1)', 'x/z', 'p3-gh-1.0')",
            {"e": enrolment, "s": owner},
        )


def test_staff_read_only_and_scoped(open_client: TestClient, h: Harness) -> None:
    sid = admit(open_client, h, "staff3@example.com")
    ok(save(open_client, "power_bi", 2, "https://github.com/example-student/pbi-sales"))
    login(open_client, "mentor-staff3@example.com")
    view = ok(open_client.get(f"{API}/staff/students/{sid}/phase-3"))
    assert (
        view["repositories"]["power_bi"][1]["url"] == "https://github.com/example-student/pbi-sales"
    )
    assert open_client.get(P3).status_code == 403
    assert (
        open_client.post(
            f"{API}/staff/students/{sid}/phase-3", headers=csrf(open_client)
        ).status_code
        == 405
    )
    _, other = h.create_staff("mentor", email="other-mentor3@example.com")
    login(open_client, other)
    assert open_client.get(f"{API}/staff/students/{sid}/phase-3").status_code == 404
