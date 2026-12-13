"""Student self-service flow: register -> verify -> login -> profile -> Phase 1 (automatic
admission on profile completion), profile-field validation, and session persistence past the
access-token lifetime."""

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.api.v1.student_account import graduation_year_range
from app.core.config import Settings
from app.core.security import create_access_token
from app.main import create_app
from app.services.admission import AUTOMATIC_NOTE
from tests.api.conftest import (
    PASSWORD,
    Harness,
    complete_onboarding,
    csrf,
    login,
    register_student,
)

pytestmark = pytest.mark.db
API = "/api/v1"


@pytest.fixture
def auto_client(api_settings: Settings, clean_db: None) -> Iterator[TestClient]:
    """The product default: completing the profile admits the student (the shared `client`
    fixture pins ADMISSION_MODE=manual so the admin admission path stays covered)."""
    settings = api_settings.model_copy(update={"admission_mode": "automatic"})
    with TestClient(create_app(settings), raise_server_exceptions=True) as c:
        yield c


def test_admission_mode_defaults_to_automatic() -> None:
    assert Settings.model_fields["admission_mode"].default == "automatic"


def test_profile_completion_opens_phase1_without_staff_or_mentor(
    auto_client: TestClient, h: Harness
) -> None:
    register_student(auto_client, h, "solo@example.com")
    student = login(auto_client, "solo@example.com")
    assert auto_client.get(f"{API}/student/phase-1").status_code == 409  # not yet onboarded
    complete_onboarding(auto_client)

    me = auto_client.get(f"{API}/me").json()
    assert me["student"]["admission_status"] == "admitted"
    assert me["student"]["admission_mode"] == "automatic"
    assert me["student"]["mentor"] is None
    overview = auto_client.get(f"{API}/student/phase-1")
    assert overview.status_code == 200, overview.text
    phases = auto_client.get(f"{API}/student/phases").json()
    assert [p["status"] for p in phases] == ["in_progress", "locked", "locked", "locked"]
    dash = auto_client.get(f"{API}/student/dashboard").json()
    assert dash["next_action"] == {
        "label": "Continue Phase 1: Core Skills",
        "href": "/student/phase-1",
    }

    # A real, attributed and audited decision; no mentor assignment and no staff record.
    row = h.sql(
        "SELECT status::text, decided_by, decision_note FROM enrolments WHERE student_id = :s",
        {"s": student["id"]},
    )
    assert row == [("admitted", uuid.UUID(student["id"]), AUTOMATIC_NOTE)]
    assert h.sql("SELECT count(*) FROM mentor_assignments")[0][0] == 0
    actions = [a for (a,) in h.sql("SELECT action FROM audit_logs")]
    assert "admission.automatic" in actions
    titles = [t for (t,) in h.sql("SELECT title FROM notifications")]
    assert "Phase 1 is now available" in titles and "Profile received" not in titles
    # Persisted: a new request (as after a page refresh) still sees Phase 1 open, and
    # re-completing the profile is harmless (no second set of phase rows).
    assert auto_client.get(f"{API}/student/phase-1").status_code == 200
    r = auto_client.post(f"{API}/student/onboarding/complete", headers=csrf(auto_client))
    assert r.status_code == 200
    assert h.sql("SELECT count(*) FROM student_phase_progress")[0][0] == 4
    assert h.sql("SELECT count(*) FROM enrolments")[0][0] == 1


def test_incomplete_profile_cannot_open_phase1(auto_client: TestClient, h: Harness) -> None:
    register_student(auto_client, h, "partial@example.com")
    login(auto_client, "partial@example.com")
    r = auto_client.patch(f"{API}/student/profile", headers=csrf(auto_client),
                          json={"institution_name_other": "Example College", "qualification": "btech"})  # fmt: skip
    assert r.status_code == 200, r.text
    r = auto_client.post(f"{API}/student/onboarding/complete", headers=csrf(auto_client))
    assert r.status_code == 422
    missing = {e["field"] for e in r.json()["errors"]}
    assert {"specialization", "passing_year", "preferred_sector"} <= missing
    assert h.sql("SELECT count(*) FROM enrolments")[0][0] == 0
    assert h.sql("SELECT count(*) FROM student_phase_progress")[0][0] == 0
    assert auto_client.get(f"{API}/student/phase-1").status_code == 409
    assert auto_client.get(f"{API}/student/phases").json() == []


def test_manual_mode_still_requires_an_admin(client: TestClient, h: Harness) -> None:
    register_student(client, h, "waiting@example.com")
    login(client, "waiting@example.com")
    complete_onboarding(client)
    me = client.get(f"{API}/me").json()["student"]
    assert me["admission_status"] == "applied" and me["admission_mode"] == "manual"
    r = client.get(f"{API}/student/phase-1")
    assert r.status_code == 409 and r.json()["code"] == "not_admitted"


def test_student_left_applied_is_admitted_by_resubmitting(
    client: TestClient, auto_client: TestClient, h: Harness
) -> None:
    """A profile completed while admission was manual opens Phase 1 once automatic admission is
    on, through the same idempotent endpoint (the dashboard's "Open Phase 1" action)."""
    register_student(client, h, "legacy@example.com")
    login(client, "legacy@example.com")
    complete_onboarding(client)  # manual mode: stays 'applied'
    login(auto_client, "legacy@example.com")
    dash = auto_client.get(f"{API}/student/dashboard").json()
    assert dash["next_action"]["label"] == "Open Phase 1"
    r = auto_client.post(f"{API}/student/onboarding/complete", headers=csrf(auto_client))
    assert r.status_code == 200, r.text
    assert auto_client.get(f"{API}/me").json()["student"]["admission_status"] == "admitted"
    assert auto_client.get(f"{API}/student/phase-1").status_code == 200


def test_college_name_is_free_text_trimmed_and_validated(client: TestClient, h: Harness) -> None:
    register_student(client, h, "college@example.com")
    login(client, "college@example.com")

    def patch(name: object) -> object:
        return client.patch(f"{API}/student/profile", headers=csrf(client),
                            json={"institution_name_other": name})  # fmt: skip

    r = patch("   Indian   Institute of  Technology,\tBombay  ")
    assert r.status_code == 200, r.text
    assert r.json()["institution_name_other"] == "Indian Institute of Technology, Bombay"
    assert r.json()["institution"] is None
    for name in ("Université de Montréal", "St. Xavier's College (Autonomous), Mumbai", "東京大学"):
        r = patch(name)
        assert r.status_code == 200, (name, r.text)
        assert r.json()["institution_name_other"] == name
    r = patch("Pasted\nCollege\r\nof Arts")
    assert r.status_code == 200 and r.json()["institution_name_other"] == "Pasted College of Arts"
    for bad in ("  ", "A", "12345", "Bell\x07College", "x" * 201):
        r = patch(bad)
        assert r.status_code == 422, (bad, r.text)
        assert r.json()["errors"][0]["field"].endswith("institution_name_other")
    # Rejected values change nothing: the last valid name is what a fresh request reads back.
    assert (
        client.get(f"{API}/student/profile").json()["institution_name_other"]
        == "Pasted College of Arts"
    )


def test_graduation_year_window(client: TestClient, h: Harness) -> None:
    register_student(client, h, "year@example.com")
    login(client, "year@example.com")
    first, last = graduation_year_range()
    options = client.get(f"{API}/reference/onboarding-options").json()
    assert options["graduation_years"] == {"min": first, "max": last}
    for year in (first, last):
        r = client.patch(
            f"{API}/student/profile", headers=csrf(client), json={"passing_year": year}
        )
        assert r.status_code == 200, r.text
        assert r.json()["passing_year"] == year
    for year in (first - 1, last + 1):
        r = client.patch(
            f"{API}/student/profile", headers=csrf(client), json={"passing_year": year}
        )
        assert r.status_code == 422, r.text
        assert f"between {first} and {last}" in r.text
    assert client.get(f"{API}/student/profile").json()["passing_year"] == last


def test_registration_rejects_duplicates_and_invalid_input(client: TestClient, h: Harness) -> None:
    register_student(client, h, "dup@example.com")
    body = {
        "email": "dup@example.com", "password": "Another-Passw0rd!", "full_name": "Dup Student",
        "date_of_birth": "2003-01-01", "consents": {"terms": True, "privacy": True, "ai_processing": False},
    }  # fmt: skip
    # Duplicate email: same neutral answer (no account enumeration) and no second account.
    r = client.post(f"{API}/auth/register", json=body)
    assert r.status_code == 201
    assert h.sql("SELECT count(*) FROM users WHERE email = 'dup@example.com'")[0][0] == 1
    for bad in (
        {**body, "email": "not-an-email"},
        {**body, "password": "short"},
        {**body, "consents": {"terms": False, "privacy": True, "ai_processing": False}},
    ):
        assert client.post(f"{API}/auth/register", json=bad).status_code == 422
    stored = h.sql("SELECT password_hash FROM users WHERE email = 'dup@example.com'")[0][0]
    assert stored.startswith("$argon2id$")
    r = client.post(
        f"{API}/auth/login", json={"email": "dup@example.com", "password": "wrong-password"}
    )
    assert r.status_code == 401


def test_session_survives_access_token_expiry(
    client: TestClient, h: Harness, api_settings: Settings
) -> None:
    register_student(client, h, "persist@example.com")
    r = client.post(
        f"{API}/auth/login", json={"email": "persist@example.com", "password": PASSWORD}
    )
    assert r.status_code == 200
    # The access cookie must outlive the 15-minute JWT; otherwise the browser drops it and the
    # API can only answer `unauthenticated`, which signs the student out.
    access = next(c for c in r.headers.get_list("set-cookie") if c.startswith("access_token="))
    assert f"Max-Age={api_settings.refresh_token_ttl_seconds}" in access

    # The browser 20 minutes later: same session, JWT already expired.
    sid, uid, ver = h.sql(
        "SELECT s.id, u.id, u.token_version FROM auth_sessions s JOIN users u ON u.id = s.user_id "
        "WHERE u.email = 'persist@example.com' AND s.revoked_at IS NULL "
        "AND s.replaced_by_id IS NULL"
    )[0]
    expired, _ = create_access_token(
        api_settings,
        user_id=uid,
        role="student",
        session_id=sid,
        token_version=ver,
        now=datetime.now(UTC) - timedelta(minutes=20),
    )
    for cookie in list(client.cookies.jar):
        if cookie.name == "access_token":
            client.cookies.set("access_token", expired, domain=cookie.domain, path=cookie.path)
    r = client.get(f"{API}/me")
    assert r.status_code == 401 and r.json()["code"] == "token_expired"
    assert client.post(f"{API}/auth/refresh", headers=csrf(client)).status_code == 204
    me = client.get(f"{API}/me")
    assert me.status_code == 200 and me.json()["email"] == "persist@example.com"
