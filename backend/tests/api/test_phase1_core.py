"""Phase 1 Core Skills end to end against PostgreSQL: checkboxes -> consolidated PDF upload ->
automated validation and extraction (roles, listings, top skills/tools saved in one
transaction) -> preferred role -> core skills -> Phase 1 completed -> Phase 2 unlocked.
Includes permission, isolation, rejection/resubmission, atomicity and bypass tests.

All data is synthetic test data ("Test Role 1", "Test Company 1-1") in the test database.
"""

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.services.phase1_content import MASTER_PROMPT_1, MASTER_PROMPT_2
from tests.api.conftest import Harness, complete_onboarding, csrf, login, register_student
from tests.pdf_factory import Analysis, Record, build_pdf, role_titles

pytestmark = pytest.mark.db
API = "/api/v1"
P1 = f"{API}/student/phase-1"
TITLES = role_titles()


def _ok(r: Any, *codes: int) -> Any:
    assert r.status_code in (codes or (200, 201)), (r.status_code, r.text)
    return r.json()


def _admit(client: TestClient, h: Harness, email: str = "core1@example.com") -> dict[str, Any]:
    register_student(client, h, email)
    student = login(client, email)
    complete_onboarding(client)
    _, admin_email = h.create_staff("admin", email=f"admin-{email}")
    mentor_id, mentor_email = h.create_staff("mentor", name="Test Mentor", email=f"mentor-{email}")
    login(client, admin_email)
    _ok(
        client.post(
            f"{API}/admin/students/{student['id']}/admission",
            headers=csrf(client),
            json={"decision": "admit", "mentor_id": str(mentor_id)},
        )
    )
    login(client, email)
    return {"student": student, "email": email, "admin": admin_email, "mentor": mentor_email}


def _upload(client: TestClient, data: bytes, name: str = "research.pdf") -> Any:
    return client.post(
        f"{P1}/submissions",
        headers=csrf(client),
        files={"file": (name, data, "application/pdf")},
    )


def _approve(client: TestClient) -> dict[str, Any]:
    out = _ok(_upload(client, build_pdf(TITLES)), 201)
    assert out["submission"]["status"] == "approved", out["submission"]["errors"]
    return out  # type: ignore[no-any-return]


def _choose(client: TestClient, role_index: int = 0, n_core: int = 2) -> dict[str, Any]:
    roles = _ok(client.get(f"{P1}/roles"))["items"]
    role = roles[role_index]
    _ok(client.put(f"{P1}/preferred-role", headers=csrf(client), json={"role_id": role["id"]}))
    core = [f["id"] for f in role["skills"][:n_core]]
    return _ok(  # type: ignore[no-any-return]
        client.put(f"{P1}/core-skills", headers=csrf(client), json={"finding_ids": core})
    )


def _phase_statuses(client: TestClient) -> list[str]:
    return [p["status"] for p in _ok(client.get(f"{API}/student/phases"))]


def _counts(h: Harness, sid: str) -> tuple[int, int, int]:
    row = h.sql(
        "SELECT (SELECT count(*) FROM phase1_student_roles WHERE student_id = :s), "
        "(SELECT count(*) FROM phase1_role_findings f JOIN phase1_student_roles r "
        " ON r.id = f.student_role_id WHERE r.student_id = :s), "
        "(SELECT count(*) FROM phase1_role_listings WHERE student_id = :s)",
        {"s": sid},
    )
    return tuple(row[0])  # type: ignore[return-value]


# --- access ---------------------------------------------------------------------------------


def test_anonymous_and_non_admitted_access(client: TestClient, h: Harness) -> None:
    assert client.get(P1).status_code == 401
    register_student(client, h, "pending@example.com")
    login(client, "pending@example.com")
    complete_onboarding(client)
    r = client.get(P1)
    assert r.status_code == 409 and r.json()["code"] == "not_admitted"
    assert _upload(client, build_pdf(TITLES)).status_code == 409


def test_staff_cannot_use_student_routes(client: TestClient, h: Harness) -> None:
    ctx = _admit(client, h)
    login(client, ctx["mentor"])
    assert client.get(P1).status_code == 403
    assert _upload(client, build_pdf(TITLES)).status_code == 403


def test_manual_role_and_findings_entry_is_gone(client: TestClient, h: Harness) -> None:
    _admit(client, h)
    r = client.post(f"{P1}/roles", headers=csrf(client), json={"title": "Test Role 1"})
    assert r.status_code == 405
    some_id = "00000000-0000-0000-0000-000000000001"
    r = client.put(f"{P1}/roles/{some_id}/findings", headers=csrf(client), json={})
    assert r.status_code in (404, 405)
    r = client.patch(f"{P1}/roles/{some_id}", headers=csrf(client), json={})
    assert r.status_code in (404, 405)
    assert client.delete(f"{P1}/roles/{some_id}", headers=csrf(client)).status_code in (404, 405)


def test_overview_shows_steps_and_exact_master_prompts(client: TestClient, h: Harness) -> None:
    _admit(client, h)
    view = _ok(client.get(P1))
    assert [s["number"] for s in view["steps"]] == list(range(1, 11))
    assert [s["completion"] for s in view["steps"]] == ["self"] * 9 + ["auto"]
    assert view["submission"]["status"] == "not_submitted"
    assert view["phase"]["status"] == "in_progress"
    p1 = next(s for s in view["steps"] if s["number"] == 2)["prompt"]
    expected = (
        MASTER_PROMPT_1.replace("[Name]", "[SYNTHETIC] Student Example")
        .replace("[Branch]", "Computer Science")
        .replace("[College Name]", "[SYNTHETIC] Example College")
        .replace("[Private/Government]", "Private")
    )
    assert p1["missing_fields"] == []
    assert p1["text"] == expected
    p2 = next(s for s in view["steps"] if s["number"] == 8)["prompt"]
    assert p2["text"] == MASTER_PROMPT_2
    assert view["next_action"]["step"] == 1
    # The PDF is the data entry: it can be uploaded without any manual prerequisites.
    assert view["upload"] == {"ready": True, "missing": []}
    assert view["statuses"] == {
        "instruction_steps_completed": 0,
        "instruction_steps_total": 9,
        "pdf_uploaded": False,
        "pdf_validated": False,
        "data_saved": False,
        "selection_complete": False,
        "phase_complete": False,
    }


@pytest.mark.parametrize("key", ["roles_discovered", "all_roles_researched", "findings"])
def test_steps_2_7_and_9_are_checkboxes_that_persist(
    client: TestClient, h: Harness, key: str
) -> None:
    _admit(client, h)
    view = _ok(client.post(f"{P1}/steps/{key}", headers=csrf(client)))
    step = next(s for s in view["steps"] if s["key"] == key)
    assert step["completed"] is True and step["completed_at"] is not None
    reloaded = _ok(client.get(P1))
    assert next(s for s in reloaded["steps"] if s["key"] == key)["completed"] is True
    assert reloaded["statuses"]["instruction_steps_completed"] == 1
    # A checkbox never stands in for validation or extraction.
    assert reloaded["statuses"]["pdf_validated"] is False
    assert reloaded["statuses"]["data_saved"] is False
    view = _ok(client.delete(f"{P1}/steps/{key}", headers=csrf(client)))
    assert next(s for s in view["steps"] if s["key"] == key)["completed"] is False


def test_step_10_cannot_be_ticked_and_unknown_keys_are_rejected(
    client: TestClient, h: Harness
) -> None:
    _admit(client, h)
    assert client.post(f"{P1}/steps/pdf_upload", headers=csrf(client)).status_code == 404
    assert client.post(f"{P1}/steps/nonsense", headers=csrf(client)).status_code == 404


# --- upload, validation and extraction ------------------------------------------------------


def test_file_checks_before_storage(client: TestClient, h: Harness) -> None:
    _admit(client, h)
    r = _upload(client, build_pdf(TITLES), name="research.docx")
    assert r.status_code == 422 and r.json()["code"] == "not_pdf"
    r = _upload(client, b"PK\x03\x04 not a pdf", name="research.pdf")
    assert r.status_code == 422 and r.json()["code"] == "not_pdf"
    r = _upload(client, b"", name="research.pdf")
    assert r.status_code == 422
    h.sql_as_migrator(
        "UPDATE system_settings SET value = '1'::jsonb WHERE key = 'phase1.pdf_max_mb'"
    )
    r = _upload(client, b"%PDF-1.7\n" + b"0" * (1024 * 1024 + 10))
    assert r.status_code == 413 and r.json()["code"] == "file_too_large"
    assert _ok(client.get(f"{P1}/submissions"))["items"] == []


def test_malformed_pdf_is_stored_and_rejected(client: TestClient, h: Harness) -> None:
    _admit(client, h)
    out = _ok(_upload(client, b"%PDF-1.7\nthis is not really a pdf\n"), 201)
    assert out["submission"]["status"] == "rejected"
    assert out["submission"]["errors"][0]["code"] == "malformed"
    assert _phase_statuses(client) == ["in_progress", "locked", "locked", "locked"]


def test_valid_pdf_is_extracted_and_saved_automatically(client: TestClient, h: Harness) -> None:
    ctx = _admit(client, h)
    sid = ctx["student"]["id"]
    out = _approve(client)
    view = out["overview"]
    assert view["statuses"]["pdf_uploaded"] and view["statuses"]["pdf_validated"]
    assert view["statuses"]["data_saved"] is True
    assert view["statuses"]["selection_complete"] is False
    # Not complete yet: the student still chooses a preferred role and core skills.
    assert view["phase"]["status"] == "in_progress"
    assert view["next_action"]["step"] == 9
    assert view["preferred_role"] is None  # never chosen for the student
    assert view["selection"]["ready"] is True
    assert next(s for s in view["steps"] if s["number"] == 10)["completed"] is True
    assert _counts(h, sid) == (20, 200, 40)

    roles = _ok(client.get(f"{P1}/roles"))["items"]
    assert [r["title"] for r in roles] == TITLES
    assert roles[4]["listings_count"] == 2 and roles[4]["findings_complete"] is True
    assert [f["name"] for f in roles[4]["skills"]] == [f"Test Skill 5-{k}" for k in range(1, 6)]
    assert [f["name"] for f in roles[4]["tools"]] == [f"Test Tool 5-{k}" for k in range(1, 6)]
    assert not any(f["is_core"] for r in roles for f in r["skills"])
    listings = _ok(client.get(f"{P1}/roles/{roles[4]['id']}/listings"))["items"]
    assert [x["company_name"] for x in listings] == ["Test Company 5-1", "Test Company 5-2"]
    assert listings[0]["job_title"] == "Test Position 5-1"
    assert listings[0]["job_description"].endswith("Reference 5-1.")
    assert listings[0]["key_skills"] == "Skill A, Skill B, Tool C"
    assert listings[0]["page_number"] >= 1
    # Listings point at the approved submission (evidence); the report does not duplicate text.
    approved_id = out["submission"]["id"]
    assert h.sql(
        "SELECT DISTINCT submission_id::text FROM phase1_role_listings WHERE student_id = :s",
        {"s": sid},
    ) == [(approved_id,)]
    assert "extracted" not in out["submission"]["report"]


@pytest.mark.parametrize(
    ("label", "kwargs", "code"),
    [
        ("missing role", {"skip_roles": {12}}, "role_missing"),
        ("duplicate listing", {"mutate": lambda r, recs: [*recs, dict(recs[0])] if r == 2 else recs},
         "duplicate_record"),
        ("missing analysis", {"mutate_analysis": lambda r, a: {**a, "tools": a["tools"][:2]}
                              if r == 6 else a}, "analysis_incomplete"),
    ],
)  # fmt: skip
def test_invalid_pdf_saves_nothing(
    client: TestClient, h: Harness, label: str, kwargs: dict[str, Any], code: str
) -> None:
    ctx = _admit(client, h)
    out = _ok(_upload(client, build_pdf(TITLES, **kwargs)), 201)
    sub = out["submission"]
    assert sub["status"] == "rejected", label
    assert code in [e["code"] for e in sub["errors"]]
    assert out["overview"]["statuses"]["pdf_uploaded"] is True
    assert out["overview"]["statuses"]["pdf_validated"] is False
    assert out["overview"]["statuses"]["data_saved"] is False
    assert out["overview"]["next_action"]["step"] == 10
    assert _counts(h, ctx["student"]["id"]) == (0, 0, 0)
    assert _ok(client.get(f"{P1}/roles"))["items"] == []


@pytest.mark.parametrize("field", ["company", "job_title", "description", "key_skills"])
def test_missing_field_rejects(client: TestClient, h: Harness, field: str) -> None:
    _admit(client, h)

    def drop(role: int, recs: list[Record]) -> list[Record]:
        if role == 4:
            recs[0] = {k: v for k, v in recs[0].items() if k != field}
        return recs

    out = _ok(_upload(client, build_pdf(TITLES, mutate=drop)), 201)
    sub = out["submission"]
    assert sub["status"] == "rejected"
    err = next(e for e in sub["errors"] if e["code"] == "record_incomplete")
    assert err["role"] == 4 and err["missing"] == [field]
    assert out["overview"]["phase"]["status"] == "in_progress"


def test_selection_requires_an_approved_pdf(client: TestClient, h: Harness) -> None:
    _admit(client, h)
    some_id = "00000000-0000-0000-0000-000000000001"
    r = client.put(f"{P1}/preferred-role", headers=csrf(client), json={"role_id": some_id})
    assert r.status_code == 409 and r.json()["code"] == "pdf_not_approved"
    r = client.put(f"{P1}/core-skills", headers=csrf(client), json={"finding_ids": []})
    assert r.status_code == 409 and r.json()["code"] == "pdf_not_approved"


def test_core_skills_must_come_from_preferred_role(client: TestClient, h: Harness) -> None:
    _admit(client, h)
    _approve(client)
    roles = _ok(client.get(f"{P1}/roles"))["items"]
    r = client.put(f"{P1}/core-skills", headers=csrf(client), json={"finding_ids": []})
    assert r.status_code == 409 and r.json()["code"] == "preferred_role_required"
    _ok(client.put(f"{P1}/preferred-role", headers=csrf(client), json={"role_id": roles[0]["id"]}))
    other = roles[1]["skills"][0]["id"]
    tool = roles[0]["tools"][0]["id"]
    for bad in ([other], [tool], []):
        r = client.put(f"{P1}/core-skills", headers=csrf(client), json={"finding_ids": bad})
        assert r.status_code == 422
    # Changing the preferred role clears the previous core-skill choice.
    _ok(
        client.put(
            f"{P1}/core-skills",
            headers=csrf(client),
            json={"finding_ids": [roles[0]["skills"][0]["id"]]},
        )
    )


def test_reject_then_resubmit_then_select_completes_phase1(client: TestClient, h: Harness) -> None:
    ctx = _admit(client, h)
    sid = ctx["student"]["id"]

    # Phase 2 is locked before approval, and the generic submit path cannot bypass validation.
    assert _phase_statuses(client) == ["in_progress", "locked", "locked", "locked"]
    r = client.post(f"{API}/student/phases/1/submit", headers=csrf(client), json={})
    assert r.status_code == 409 and r.json()["code"] == "requirements_not_met"

    # Attempt 1: a role's analysis is incomplete -> rejected, with the exact role named.
    def cut(role: int, found: Analysis) -> Analysis:
        return {**found, "skills": found["skills"][:3]} if role == 12 else found

    out = _ok(_upload(client, build_pdf(TITLES, mutate_analysis=cut)), 201)
    sub1 = out["submission"]
    assert sub1["status"] == "rejected" and sub1["attempt_no"] == 1
    assert sub1["errors"][0]["code"] == "analysis_incomplete" and sub1["errors"][0]["role"] == 12

    # Attempt 2: corrected -> approved -> data saved; the phase waits for the student's choice.
    out = _approve(client)
    sub2 = out["submission"]
    assert sub2["attempt_no"] == 2 and sub2["errors"] == []
    assert sub2["report"]["summary"]["roles_found"] == 20
    assert out["overview"]["phase"]["status"] == "in_progress"
    assert _phase_statuses(client) == ["in_progress", "locked", "locked", "locked"]

    # Choosing a preferred role alone does not complete the phase.
    roles = _ok(client.get(f"{P1}/roles"))["items"]
    view = _ok(
        client.put(f"{P1}/preferred-role", headers=csrf(client), json={"role_id": roles[2]["id"]})
    )
    assert view["phase"]["status"] == "in_progress"
    assert view["statuses"]["selection_complete"] is False

    # Core skills complete it: Phase 1 completed by validation, Phase 2 unlocked.
    core = [roles[2]["skills"][0]["id"], roles[2]["skills"][3]["id"]]
    view = _ok(client.put(f"{P1}/core-skills", headers=csrf(client), json={"finding_ids": core}))
    assert view["phase"]["status"] == "completed" and view["phase"]["completed_by_validation"]
    assert view["statuses"]["selection_complete"] and view["statuses"]["phase_complete"]
    assert view["preferred_role"]["title"] == "Test Role 3"
    assert view["core_skills"] == ["Test Skill 3-1", "Test Skill 3-4"]
    assert _phase_statuses(client) == ["completed", "in_progress", "locked", "locked"]

    row = h.sql(
        "SELECT completion_mode::text, completed_by FROM student_phase_progress "
        "WHERE student_id = :s AND phase_number = 1",
        {"s": sid},
    )
    assert row == [("automated_validation", None)]
    reviews = h.sql(
        "SELECT r.action::text, p.phase_number FROM phase_reviews r "
        "JOIN student_phase_progress p ON p.id = r.progress_id "
        "WHERE p.student_id = :s ORDER BY r.created_at, p.phase_number",
        {"s": sid},
    )
    assert ("auto_approved", 1) in reviews and ("unlocked", 2) in reviews
    actions = {a for (a,) in h.sql("SELECT action FROM audit_logs WHERE action LIKE 'phase%'")}
    assert {"phase1.pdf_submitted", "phase1.pdf_validated", "phase.auto_completed"} <= actions

    # History and the original file remain available to the student.
    items = _ok(client.get(f"{P1}/submissions"))["items"]
    assert [i["status"] for i in items] == ["approved", "rejected"]
    f = client.get(f"{P1}/submissions/{sub2['id']}/file")
    assert f.status_code == 200 and f.content.startswith(b"%PDF-")

    # After completion everything is locked.
    r = client.put(f"{P1}/preferred-role", headers=csrf(client), json={"role_id": roles[0]["id"]})
    assert r.status_code == 409 and r.json()["code"] == "phase_locked"
    r = _upload(client, build_pdf(TITLES))
    assert r.status_code == 409 and r.json()["code"] == "phase_locked"


def test_approved_data_cannot_be_overwritten_by_another_upload(
    client: TestClient, h: Harness
) -> None:
    ctx = _admit(client, h)
    _approve(client)
    before = _counts(h, ctx["student"]["id"])
    r = _upload(client, build_pdf(TITLES, skip_roles={1}))
    assert r.status_code == 409 and r.json()["code"] == "already_approved"
    assert _counts(h, ctx["student"]["id"]) == before
    view = _ok(client.get(P1))
    assert view["upload"]["ready"] is False and view["upload"]["missing"]


def test_existing_draft_roles_are_reused_not_deleted(client: TestClient, h: Harness) -> None:
    # Roles typed under the earlier manual-entry flow keep their rows; the PDF's data replaces
    # their titles, skills and tools by role number.
    ctx = _admit(client, h)
    sid = ctx["student"]["id"]
    enrolment = h.sql("SELECT id FROM enrolments WHERE student_id = :s", {"s": sid})[0][0]
    for seq, title in ((1, "Test Role 2"), (2, "Old Draft Role")):
        h.sql(
            "INSERT INTO phase1_student_roles (enrolment_id, student_id, sequence, title, notes,"
            " is_preferred) VALUES (:e, :s, :q, :t, 'draft note', :p)",
            {"e": enrolment, "s": sid, "q": seq, "t": title, "p": seq == 1},
        )
    ids = h.sql(
        "SELECT sequence, id FROM phase1_student_roles WHERE student_id = :s ORDER BY sequence",
        {"s": sid},
    )
    _approve(client)
    after = h.sql(
        "SELECT sequence, id, title, notes, is_preferred FROM phase1_student_roles "
        "WHERE student_id = :s AND sequence <= 2 ORDER BY sequence",
        {"s": sid},
    )
    assert [(a[0], a[1]) for a in after] == [(i[0], i[1]) for i in ids]
    assert [a[2] for a in after] == ["Test Role 1", "Test Role 2"]
    assert [a[3] for a in after] == [None, None]  # notes about a different role are cleared
    assert not any(a[4] for a in after)  # never pre-selects a preferred role
    assert _counts(h, sid) == (20, 200, 40)


# --- isolation and integrity ----------------------------------------------------------------


def test_other_students_data_is_not_reachable(client: TestClient, h: Harness) -> None:
    owner = _admit(client, h, "owner@example.com")
    out = _approve(client)
    role = _ok(client.get(f"{P1}/roles"))["items"][0]
    sub_id = out["submission"]["id"]

    _admit(client, h, "intruder@example.com")
    assert client.get(f"{P1}/roles/{role['id']}/listings").status_code == 404
    assert client.get(f"{P1}/submissions/{sub_id}").status_code == 404
    assert client.get(f"{P1}/submissions/{sub_id}/file").status_code == 404
    r = client.put(f"{P1}/preferred-role", headers=csrf(client), json={"role_id": role["id"]})
    assert r.status_code == 409  # the intruder has no approved PDF of their own
    assert _ok(client.get(f"{P1}/roles"))["items"] == []
    view = _ok(client.get(P1))
    assert view["roles"]["count"] == 0 and view["statuses"]["data_saved"] is False

    # The intruder's own valid PDF creates their own separate records.
    _approve(client)
    r = client.put(f"{P1}/preferred-role", headers=csrf(client), json={"role_id": role["id"]})
    assert r.status_code == 404
    assert _counts(h, owner["student"]["id"]) == (20, 200, 40)


def test_listing_owner_must_match_role_owner_and_rows_are_insert_only(
    client: TestClient, h: Harness
) -> None:
    owner = _admit(client, h, "owner@example.com")
    _approve(client)
    other = _admit(client, h, "other@example.com")
    role_id = h.sql(
        "SELECT id FROM phase1_student_roles WHERE student_id = :s AND sequence = 1",
        {"s": owner["student"]["id"]},
    )[0][0]
    sub_id = h.sql(
        "SELECT submission_id FROM phase1_role_listings WHERE student_id = :s LIMIT 1",
        {"s": owner["student"]["id"]},
    )[0][0]
    with pytest.raises(Exception, match="foreign key"):
        h.sql(
            "INSERT INTO phase1_role_listings (student_role_id, student_id, submission_id,"
            " listing_no, company_name, job_title, job_description, key_skills, page_number,"
            " content_hash) VALUES (:r, :s, :sub, 99, 'C', 'T', 'D', 'K', 1, :hash)",
            {"r": role_id, "s": other["student"]["id"], "sub": sub_id, "hash": "a" * 64},
        )
    with pytest.raises(Exception, match="permission denied"):
        h.sql("UPDATE phase1_role_listings SET company_name = 'x'")
    with pytest.raises(Exception, match="permission denied"):
        h.sql("DELETE FROM phase1_role_listings")


def test_no_client_side_bypass(client: TestClient, h: Harness) -> None:
    ctx = _admit(client, h)
    # Extra form fields cannot influence the decision.
    r = client.post(
        f"{P1}/submissions",
        headers=csrf(client),
        data={"status": "approved", "decision": "approved"},
        files={"file": ("research.pdf", build_pdf(TITLES, skip_roles={1}), "application/pdf")},
    )
    sub = _ok(r, 201)["submission"]
    assert sub["status"] == "rejected"
    for method in ("put", "patch", "delete"):
        r = getattr(client, method)(f"{P1}/submissions/{sub['id']}", headers=csrf(client))
        assert r.status_code == 405
    r = client.post(
        f"{P1}/submissions", files={"file": ("r.pdf", build_pdf(TITLES), "application/pdf")}
    )
    assert r.status_code == 403  # no CSRF header
    login(client, ctx["mentor"])
    r = client.post(
        f"{API}/mentor/students/{ctx['student']['id']}/phases/1/review",
        headers=csrf(client),
        json={"decision": "approved", "comment": "Trying to approve without the PDF."},
    )
    assert r.status_code == 409
    login(client, ctx["email"])
    assert _phase_statuses(client) == ["in_progress", "locked", "locked", "locked"]
    with pytest.raises(Exception, match="phase"):
        h.sql(
            "UPDATE student_phase_progress SET status = 'in_progress', unlocked_at = now() "
            "WHERE student_id = :s AND phase_number = 2",
            {"s": ctx["student"]["id"]},
        )


def test_staff_read_only_view_is_scoped(client: TestClient, h: Harness) -> None:
    ctx = _admit(client, h)
    rejected = _ok(_upload(client, build_pdf(TITLES, skip_roles={3})), 201)["submission"]
    _approve(client)
    sid = ctx["student"]["id"]
    login(client, ctx["mentor"])
    view = _ok(client.get(f"{API}/staff/students/{sid}/phase-1"))
    assert len(view["roles"]) == 20 and view["roles"][0]["listings_count"] == 2
    assert [s["status"] for s in view["submissions"]] == ["approved", "rejected"]
    detail = _ok(client.get(f"{API}/staff/students/{sid}/phase-1/submissions/{rejected['id']}"))
    assert detail["errors"][0]["role"] == 3
    f = client.get(f"{API}/staff/students/{sid}/phase-1/submissions/{rejected['id']}/file")
    assert f.status_code == 200 and f.content.startswith(b"%PDF-")
    _, other_mentor = h.create_staff("mentor", email="other-mentor@example.com")
    login(client, other_mentor)
    assert client.get(f"{API}/staff/students/{sid}/phase-1").status_code == 404
    login(client, ctx["admin"])
    assert client.get(f"{API}/staff/students/{sid}/phase-1").status_code == 200


def test_failed_save_rolls_back_everything(
    client: TestClient, h: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Saving fails after some rows were written: approval and all extracted rows roll back and
    # the attempt is recorded as rejected, so partial data is never marked complete.
    from sqlalchemy.exc import DBAPIError

    import app.api.v1.phase1_core as module

    real_save = module._save_extracted

    async def failing_save(*args: Any, **kwargs: Any) -> None:
        await real_save(*args, **kwargs)
        await args[0].flush()  # roles, findings and listings are now written in the transaction
        raise DBAPIError("INSERT ...", {}, Exception("simulated failure"))

    monkeypatch.setattr(module, "_save_extracted", failing_save)
    ctx = _admit(client, h)
    out = _ok(_upload(client, build_pdf(TITLES)), 201)
    assert out["submission"]["status"] == "rejected"
    assert [e["code"] for e in out["submission"]["errors"]] == ["save_failed"]
    assert out["overview"]["statuses"]["pdf_validated"] is False
    assert out["overview"]["statuses"]["data_saved"] is False
    assert _counts(h, ctx["student"]["id"]) == (0, 0, 0)

    monkeypatch.setattr(module, "_save_extracted", real_save)
    _approve(client)  # the student can simply upload again
    assert _counts(h, ctx["student"]["id"]) == (20, 200, 40)
