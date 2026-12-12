"""LEGACY Phase 1 "career discovery" flow (superseded on 2026-11-21 by Phase 1 Core Skills,
see test_phase1_core.py). Migration 0009 deactivated these requirements but kept the endpoints;
these tests re-activate the legacy requirement set for their own scope (reference tables are
restored after every test) so the mentor submit/review mechanics stay covered.

Phase 1 end to end against PostgreSQL: research -> evidence -> recommendations ->
selection -> roadmap -> submit -> mentor return -> resubmit -> approve -> Phase 2 unlocked.

All listings here are [SYNTHETIC] and exist only in the test database.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from tests.api.conftest import Harness, complete_onboarding, csrf, login, register_student

pytestmark = pytest.mark.db
API = "/api/v1"


def _post(client: TestClient, path: str, body: Any = None) -> Any:
    r = client.post(f"{API}{path}", json=body, headers=csrf(client))
    assert r.status_code in (200, 201, 202), (path, r.status_code, r.text)
    return r.json()


def _use_legacy_requirements(h: Harness) -> None:
    h.sql_as_migrator(
        "UPDATE phase_requirements SET is_system = false, is_active = false "
        "WHERE phase_number = 1 AND code IN ('roles_recorded', 'findings_recorded', "
        "'preferred_role_selected', 'core_skills_selected', 'research_pdf_approved')"
    )
    h.sql_as_migrator(
        "UPDATE phase_requirements SET is_system = true, is_active = true "
        "WHERE phase_number = 1 AND code IN ('profile_complete', 'recommendations_generated', "
        "'role_selected', 'roadmap_accepted')"
    )


def _setup(client: TestClient, h: Harness) -> dict[str, Any]:
    _use_legacy_requirements(h)
    register_student(client, h, "p1student@example.com")
    student = login(client, "p1student@example.com")
    complete_onboarding(client)
    _, admin_email = h.create_staff("admin")
    mentor_id, mentor_email = h.create_staff("mentor", name="[SYNTHETIC] Mentor")
    login(client, admin_email)
    _post(
        client,
        f"/admin/students/{student['id']}/admission",
        {"decision": "admit", "mentor_id": str(mentor_id)},
    )
    skills = {
        n: _post(client, "/admin/skills", {"name": n, "kind": k})["id"]
        for n, k in [("SQL", "skill"), ("Python", "skill"), ("Power BI", "tool"), ("Excel", "tool")]
    }
    role = _post(
        client,
        "/admin/roles",
        {
            "title": "Data Analyst",
            "sector": "private",
            "summary": "[SYNTHETIC] Turns data into decisions.",
            "description": "[SYNTHETIC] Collects, cleans and analyses data to answer business questions.",
            "eligibility_text": "Graduates with analytical aptitude.",
            "eligibility_criteria": {
                "qualifications": ["btech", "bsc"],
                "related_interests": ["data_analytics"],
            },
        },
    )
    client.put(
        f"{API}/admin/roles/{role['id']}/skills",
        headers=csrf(client),
        json={
            "items": [
                {"skill_id": skills["SQL"], "importance": "core"},
                {"skill_id": skills["Power BI"], "importance": "core"},
                {"skill_id": skills["Excel"], "importance": "secondary"},
            ]
        },
    )
    _post(client, f"/admin/roles/{role['id']}/publish")
    return {
        "student": student,
        "admin": admin_email,
        "mentor": mentor_email,
        "role": role,
        "skills": skills,
    }


def _listing(
    client: TestClient, org_id: str, role_id: str, skill_ids: list[str], n: int
) -> dict[str, Any]:
    return _post(
        client,
        "/admin/research/listings",
        {
            "organization_id": org_id,
            "title": f"[SYNTHETIC] Data Analyst {n}",
            "description": f"[SYNTHETIC] Listing {n}: analyse sales data with SQL and build dashboards for stakeholders.",
            "source_url": f"https://example.com/jobs/{n}",
            "retrieved_at": (datetime.now(UTC) - timedelta(days=n)).isoformat(),
            "role_ids": [role_id],
            "skill_ids": skill_ids,
        },
    )


def test_phase1_full_journey(client: TestClient, h: Harness) -> None:
    ctx = _setup(client, h)
    role_id, sk = ctx["role"]["id"], ctx["skills"]

    # Before any research: the role can be recommended but is NOT selectable; nothing is invented.
    login(client, "p1student@example.com")
    run = _post(client, "/student/recommendations/runs")
    assert run["method"] == "rule_based"
    latest = client.get(f"{API}/student/recommendations/runs/latest").json()
    assert (
        latest["provenance"]["kind"] == "rule_based"
        and "AI not configured" in latest["provenance"]["label"]
    )
    assert [r["role"]["title"] for r in latest["recommendations"]] == ["Data Analyst"]
    detail = client.get(
        f"{API}/student/roles/{role_id}?recommendation_id={latest['recommendations'][0]['id']}"
    ).json()
    assert detail["selectable"] is False and detail["market_analysis"] is None
    r = client.post(
        f"{API}/student/career-selection", headers=csrf(client), json={"career_role_id": role_id}
    )
    assert r.status_code == 409 and r.json()["code"] == "role_not_selectable"

    # Admin research: listings start unverified; verification needs tags; analysis is deterministic.
    login(client, ctx["admin"])
    org_a = _post(client, "/admin/organizations", {"name": "[SYNTHETIC] Org A"})["id"]
    org_b = _post(client, "/admin/organizations", {"name": "[SYNTHETIC] Org B"})["id"]
    l1 = _listing(client, org_a, role_id, [sk["SQL"], sk["Power BI"]], 1)
    l2 = _listing(client, org_b, role_id, [sk["SQL"], sk["Python"]], 2)
    l3 = _listing(client, org_b, role_id, [sk["Excel"]], 3)
    assert l1["verification_status"] == "unverified"
    r = client.post(f"{API}/admin/roles/{role_id}/analyses", headers=csrf(client))
    assert (
        r.status_code == 409 and r.json()["code"] == "no_evidence"
    )  # unverified evidence never counts
    assert (
        _post(
            client,
            "/admin/research/listings/verify",
            {"listing_ids": [l1["id"], l2["id"]], "decision": "verified"},
        )["updated"]
        == 2
    )
    _post(
        client,
        "/admin/research/listings/verify",
        {"listing_ids": [l3["id"]], "decision": "rejected", "reason": "Wrong role"},
    )
    analysis = _post(client, f"/admin/roles/{role_id}/analyses")
    assert analysis["listings_analyzed"] == 2 and analysis["organizations_covered"] == 2
    assert analysis["top_skills"][0]["name"] == "SQL" and analysis["top_skills"][0]["pct"] == 100.0
    assert analysis["provenance"]["kind"] == "verified_evidence"
    assert h.sql("SELECT count(*) FROM analysis_listings")[0][0] == 2  # frozen evidence set
    _post(client, f"/admin/analyses/{analysis['id']}/publish")

    # Student: evidence shows only verified listings, with source URL and retrieval date.
    login(client, "p1student@example.com")
    evidence = client.get(f"{API}/student/roles/{role_id}/evidence").json()
    assert evidence["total"] == 2
    assert all(
        i["source_url"].startswith("https://") and i["first_retrieved_at"]
        for i in evidence["items"]
    )
    assert all(
        "description" not in i for i in evidence["items"]
    )  # display policy: link_and_summary
    detail = client.get(f"{API}/student/roles/{role_id}").json()
    assert detail["selectable"] is True and detail["market_analysis"]["version"] == 1

    sel = _post(client, "/student/career-selection", {"career_role_id": role_id})
    assert sel["role"]["title"] == "Data Analyst"
    r = client.post(
        f"{API}/student/career-selection", headers=csrf(client), json={"career_role_id": role_id}
    )
    assert r.status_code == 409  # one active selection
    roadmap = client.get(f"{API}/student/roadmap").json()
    assert roadmap["status"] == "draft" and roadmap["method"] == "rule_based"
    assert (
        roadmap["items"][0]["title"] == "Learn SQL"
        and roadmap["items"][0]["provenance"]["kind"] == "rule_based"
    )

    # Submitting before accepting the roadmap is refused by the server.
    r = client.post(f"{API}/student/phases/1/submit", headers=csrf(client), json={})
    assert r.status_code == 409 and r.json()["code"] == "requirements_not_met"
    _post(client, "/student/roadmap/accept")
    phases = client.get(f"{API}/student/phases").json()
    assert phases[0]["allowed_actions"] == ["submit"] and all(
        r["met"] for r in phases[0]["requirements"]
    )
    _post(client, "/student/phases/1/submit", {"note": "Ready for review"})

    # Mentor returns with a reason, student resubmits, mentor approves -> Phase 2 unlocked.
    login(client, ctx["mentor"])
    pending = client.get(f"{API}/mentor/phase-reviews").json()["items"]
    assert len(pending) == 1 and pending[0]["requirements_met"] is True
    sid = ctx["student"]["id"]
    r = client.post(
        f"{API}/mentor/students/{sid}/phases/1/review",
        headers=csrf(client),
        json={"decision": "changes_requested", "comment": "short"},
    )
    assert r.status_code == 409  # a return needs a real explanation
    _post(
        client,
        f"/mentor/students/{sid}/phases/1/review",
        {
            "decision": "changes_requested",
            "comment": "Please review the roadmap priorities with me first.",
        },
    )
    login(client, "p1student@example.com")
    history = client.get(f"{API}/student/phases/1/history").json()
    assert (
        history[-1]["action"] == "changes_requested"
        and "roadmap priorities" in history[-1]["comment"]
    )
    # The student is notified; the reviewer's comment stays on the Progress page only.
    notes = client.get(f"{API}/notifications").json()["items"]
    [returned] = [n for n in notes if n["type"] == "changes_requested"]
    assert returned["phase"] == 1 and returned["link_path"] == "/student/progress"
    assert "roadmap priorities" not in (returned["body"] or "")
    _post(client, "/student/phases/1/submit", {"note": "Discussed and updated"})
    login(client, ctx["mentor"])
    _post(
        client,
        f"/mentor/students/{sid}/phases/1/review",
        {"decision": "approved", "comment": "Well prepared."},
    )

    login(client, "p1student@example.com")
    phases = client.get(f"{API}/student/phases").json()
    assert [p["status"] for p in phases] == ["completed", "in_progress", "locked", "locked"]
    assert client.get(f"{API}/student/dashboard").json()["me"]["student"]["current_phase"] == 2
    actions = {r[0] for r in h.sql("SELECT action FROM audit_logs")}
    assert {
        "listing.verified",
        "analysis.published",
        "career.role_selected",
        "phase.submitted",
        "phase.approved",
    } <= actions


def test_student_cannot_approve_own_phase_or_skip_ahead(client: TestClient, h: Harness) -> None:
    ctx = _setup(client, h)
    login(client, "p1student@example.com")
    sid = ctx["student"]["id"]
    assert (
        client.post(
            f"{API}/mentor/students/{sid}/phases/1/review",
            headers=csrf(client),
            json={"decision": "approved"},
        ).status_code
        == 403
    )
    r = client.post(f"{API}/student/phases/2/submit", headers=csrf(client), json={})
    assert r.status_code == 409 and r.json()["code"] == "invalid_state_transition"


def test_other_mentor_cannot_review(client: TestClient, h: Harness) -> None:
    ctx = _setup(client, h)
    _, other_mentor = h.create_staff("mentor")
    login(client, other_mentor)
    r = client.post(
        f"{API}/mentor/students/{ctx['student']['id']}/phases/1/review",
        headers=csrf(client),
        json={"decision": "approved"},
    )
    assert r.status_code == 404
