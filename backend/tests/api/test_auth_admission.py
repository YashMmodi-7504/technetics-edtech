"""Auth, sessions, guardian consent and admission — end to end against PostgreSQL."""

import pytest
from fastapi.testclient import TestClient

from tests.api.conftest import (
    PASSWORD,
    Harness,
    complete_onboarding,
    csrf,
    dob_years_ago,
    login,
    register_payload,
    register_student,
)

pytestmark = pytest.mark.db
API = "/api/v1"
GUARDIAN = {"name": "[SYNTHETIC] Parent", "email": "parent@example.com", "relationship": "Mother"}


# --- registration, login, persistence (no email verification step) -------------------------


def test_adult_registration_login_and_persistence(client: TestClient, h: Harness) -> None:
    assert register_student(client, h, "adult@example.com") == "active"
    me = login(client, "adult@example.com")
    assert me["role"] == "student" and me["student"]["is_minor"] is False
    complete_onboarding(client)
    r = client.post(f"{API}/auth/logout", headers=csrf(client))
    assert r.status_code == 204
    assert client.get(f"{API}/me").status_code == 401
    login(client, "adult@example.com")
    profile = client.get(f"{API}/student/profile").json()
    assert profile["qualification"] == "btech" and profile["onboarding_completed_at"]  # persisted
    actions = [r[0] for r in h.sql("SELECT action FROM audit_logs ORDER BY id")]
    assert {"user.registered", "auth.login", "enrolment.applied"} <= set(actions)
    assert "user.email_verified" not in actions


def test_login_works_immediately_after_registration(client: TestClient, h: Harness) -> None:
    client.post(f"{API}/auth/register", json=register_payload("new@example.com", dob_years_ago(20)))
    r = client.post(f"{API}/auth/login", json={"email": "new@example.com", "password": PASSWORD})
    assert r.status_code == 200 and r.json()["status"] == "active"


def test_registration_does_not_reveal_existing_accounts(client: TestClient, h: Harness) -> None:
    first = client.post(
        f"{API}/auth/register", json=register_payload("dup@example.com", dob_years_ago(20))
    )
    second = client.post(
        f"{API}/auth/register", json=register_payload("dup@example.com", dob_years_ago(20))
    )
    assert first.status_code == second.status_code == 201
    assert first.json() == second.json()
    assert h.sql("SELECT count(*) FROM users WHERE email = 'dup@example.com'")[0][0] == 1


def test_weak_password_and_missing_consent_rejected(client: TestClient) -> None:
    body = register_payload("weak@example.com", dob_years_ago(20))
    body["password"] = "short"
    assert client.post(f"{API}/auth/register", json=body).status_code == 422
    body = register_payload("noconsent@example.com", dob_years_ago(20))
    body["consents"]["terms"] = False
    assert client.post(f"{API}/auth/register", json=body).status_code == 422


def test_wrong_password_is_generic_and_locks_after_threshold(
    client: TestClient, h: Harness
) -> None:
    register_student(client, h, "lock@example.com")
    unknown = client.post(
        f"{API}/auth/login", json={"email": "nobody@example.com", "password": "x" * 12}
    )
    assert unknown.status_code == 401 and unknown.json()["code"] == "invalid_credentials"
    for _ in range(5):
        r = client.post(
            f"{API}/auth/login", json={"email": "lock@example.com", "password": "wrong-password-1"}
        )
        assert r.json()["code"] == "invalid_credentials"
    r = client.post(f"{API}/auth/login", json={"email": "lock@example.com", "password": PASSWORD})
    # Locked: even the right password is refused, and the lock is recorded server-side.
    assert r.status_code == 401 and r.json()["code"] == "invalid_credentials"
    assert h.sql("SELECT locked_until > now() FROM users WHERE email = 'lock@example.com'")[0][0]
    # The locked answer is identical to the unknown-email answer (no account enumeration, F-08).
    same = {k: v for k, v in r.json().items() if k != "request_id"}
    assert same == {k: v for k, v in unknown.json().items() if k != "request_id"}


# --- age eligibility and guardian consent ---------------------------------------------------


def test_under_16_is_refused(client: TestClient, h: Harness) -> None:
    r = client.post(
        f"{API}/auth/register",
        json=register_payload("young@example.com", dob_years_ago(15, days=-1)),
    )
    assert r.status_code == 422 and r.json()["code"] == "age_ineligible"
    assert h.sql("SELECT count(*) FROM users")[0][0] == 0  # nothing stored


def test_minor_requires_guardian_details(client: TestClient) -> None:
    r = client.post(
        f"{API}/auth/register", json=register_payload("teen@example.com", dob_years_ago(17))
    )
    assert r.status_code == 422 and r.json()["code"] == "guardian_required"


def test_minor_guardian_flow_and_immediate_revocation(client: TestClient, h: Harness) -> None:
    status = register_student(client, h, "teen@example.com", dob_years_ago(16), GUARDIAN)
    assert status == "pending_guardian_consent"
    me = login(client, "teen@example.com")
    assert me["student"]["is_minor"] and me["student"]["guardian_consent_status"] == "requested"

    # Before consent: consent-dependent features are refused by the backend.
    r = client.patch(
        f"{API}/student/profile", headers=csrf(client), json={"qualification": "btech"}
    )
    assert r.status_code == 409 and r.json()["code"] == "guardian_consent_required"

    h.drain_jobs()
    grant_token = h.token_from_last_email(GUARDIAN["email"], "/guardian-consent")
    info = client.get(f"{API}/auth/guardian-consents/{grant_token}").json()
    assert info["purpose"] == "grant" and info["student_first_name"] == "[SYNTHETIC]"
    r = client.post(f"{API}/auth/guardian-consents/{grant_token}", json={
        "decision": "grant", "guardian_name": "[SYNTHETIC] Parent", "relationship": "Mother",
        "declarations": {"is_parent_or_guardian": True, "is_adult": True},
        "scopes": {"platform": True, "ai_processing": False, "recordings": False},
    })  # fmt: skip
    assert r.status_code == 200 and r.json()["status"] == "granted"
    # The grant link is single use.
    assert (
        client.post(
            f"{API}/auth/guardian-consents/{grant_token}", json={"decision": "decline"}
        ).status_code
        == 404
    )

    login(client, "teen@example.com")
    complete_onboarding(client)  # platform scope now allowed

    h.drain_jobs()  # confirmation email carries the revocation link
    revoke_token = h.token_from_last_email(GUARDIAN["email"], "/guardian-consent")
    assert client.get(f"{API}/auth/guardian-consents/{revoke_token}").json()["purpose"] == "revoke"
    r = client.post(f"{API}/auth/guardian-consents/{revoke_token}", json={"decision": "revoke"})
    assert r.status_code == 200 and r.json()["status"] == "revoked"

    # Immediately: the existing session is gone, and after signing in again features are restricted.
    assert client.get(f"{API}/student/profile").status_code == 401
    login(client, "teen@example.com")
    r = client.patch(
        f"{API}/student/profile", headers=csrf(client), json={"mobile": "+919876543210"}
    )
    assert r.status_code == 409 and r.json()["code"] == "guardian_consent_required"
    assert "guardian_consent.revoked" in [r[0] for r in h.sql("SELECT action FROM audit_logs")]


# --- sessions, refresh rotation, CSRF -------------------------------------------------------


def test_mutations_require_csrf_header(client: TestClient, h: Harness) -> None:
    register_student(client, h, "csrf@example.com")
    login(client, "csrf@example.com")
    r = client.patch(f"{API}/student/profile", json={"mobile": "+919876543210"})
    assert r.status_code == 403 and r.json()["code"] == "csrf_failed"
    r = client.patch(
        f"{API}/student/profile",
        json={"mobile": "+919876543210"},
        headers={"X-CSRF-Token": "forged"},
    )
    assert r.status_code == 403


def _set_refresh(client: TestClient, value: str) -> None:
    """Replace the refresh cookie in place (same domain/path), so only one is sent."""
    for cookie in list(client.cookies.jar):
        if cookie.name == "refresh_token":
            client.cookies.jar.clear(cookie.domain, cookie.path, cookie.name)
            client.cookies.set("refresh_token", value, domain=cookie.domain, path=cookie.path)
            return
    raise AssertionError("no refresh cookie")


def test_refresh_rotation_and_reuse_detection(client: TestClient, h: Harness) -> None:
    register_student(client, h, "rot@example.com")
    login(client, "rot@example.com")
    old_refresh = client.cookies.get("refresh_token", path="/api/v1/auth")
    assert client.post(f"{API}/auth/refresh").status_code == 204
    new_refresh = client.cookies.get("refresh_token", path="/api/v1/auth")
    assert new_refresh and new_refresh != old_refresh
    # Replaying the rotated token is treated as theft: the whole family is revoked.
    _set_refresh(client, old_refresh or "")
    r = client.post(f"{API}/auth/refresh")
    assert r.status_code == 401 and r.json()["code"] == "session_revoked"
    _set_refresh(client, new_refresh)
    assert client.post(f"{API}/auth/refresh").status_code == 401
    assert h.sql("SELECT count(*) FROM auth_sessions WHERE revoked_at IS NULL")[0][0] == 0


def test_logout_all_kills_existing_access_tokens(client: TestClient, h: Harness) -> None:
    register_student(client, h, "all@example.com")
    login(client, "all@example.com")
    stolen_access = client.cookies.get("access_token")
    assert client.post(f"{API}/auth/logout-all", headers=csrf(client)).status_code == 204
    client.cookies.set("access_token", stolen_access or "")
    assert client.get(f"{API}/me").status_code == 401


def test_session_list_and_revoke(client: TestClient, h: Harness) -> None:
    register_student(client, h, "sess@example.com")
    login(client, "sess@example.com")
    sessions = client.get(f"{API}/me/sessions").json()["items"]
    assert len(sessions) == 1 and sessions[0]["current"] is True
    r = client.delete(f"{API}/me/sessions/{sessions[0]['id']}", headers=csrf(client))
    assert r.status_code == 204
    assert client.get(f"{API}/me").status_code == 401


def test_password_reset_flow(client: TestClient, h: Harness) -> None:
    register_student(client, h, "reset@example.com")
    assert (
        client.post(f"{API}/auth/forgot-password", json={"email": "reset@example.com"}).status_code
        == 202
    )
    assert (
        client.post(f"{API}/auth/forgot-password", json={"email": "ghost@example.com"}).status_code
        == 202
    )
    h.drain_jobs()
    token = h.token_from_last_email("reset@example.com", "/reset-password")
    r = client.post(
        f"{API}/auth/reset-password", json={"token": token, "new_password": "A-brand-new-pass-9"}
    )
    assert r.status_code == 204
    assert (
        client.post(
            f"{API}/auth/reset-password", json={"token": token, "new_password": "Another-pass-99"}
        ).status_code
        == 422
    )
    login(client, "reset@example.com", "A-brand-new-pass-9")


# --- admission & mentor assignment ----------------------------------------------------------


def _applicant(client: TestClient, h: Harness, email: str = "applicant@example.com") -> str:
    register_student(client, h, email)
    me = login(client, email)
    complete_onboarding(client)
    return me["id"]  # type: ignore[no-any-return]


def test_admission_requires_mentor_and_unlocks_phase_1(client: TestClient, h: Harness) -> None:
    student_id = _applicant(client, h)
    # Before admission, the student has no phases.
    assert client.get(f"{API}/student/dashboard").json()["phases"] == []

    _, admin_email = h.create_staff("admin")
    mentor_id, mentor_email = h.create_staff("mentor", name="[SYNTHETIC] Mentor One")
    login(client, admin_email)
    queue = client.get(f"{API}/admin/admissions").json()["items"]
    assert [i["student"]["id"] for i in queue] == [student_id]

    r = client.post(
        f"{API}/admin/students/{student_id}/admission",
        headers=csrf(client),
        json={"decision": "admit"},
    )
    assert r.status_code == 422  # mentor is mandatory
    r = client.post(f"{API}/admin/students/{student_id}/admission", headers=csrf(client),
                    json={"decision": "admit", "mentor_id": str(mentor_id), "note": "Meets criteria"})  # fmt: skip
    assert r.status_code == 200 and r.json()["enrolment_status"] == "admitted"

    phases = h.sql(
        "SELECT phase_number, status::text FROM student_phase_progress ORDER BY phase_number"
    )
    assert phases == [(1, "in_progress"), (2, "locked"), (3, "locked"), (4, "locked")]
    assert h.sql("SELECT count(*) FROM phase_reviews")[0][0] == 4
    assert "admission.admit" in [r[0] for r in h.sql("SELECT action FROM audit_logs")]

    login(client, mentor_email)
    students = client.get(f"{API}/mentor/students").json()["items"]
    assert [s["student"]["id"] for s in students] == [student_id]
    assert client.get(f"{API}/staff/students/{student_id}").json()["mentor"]["id"] == str(mentor_id)

    login(client, "applicant@example.com")
    dash = client.get(f"{API}/student/dashboard").json()
    assert dash["me"]["student"]["current_phase"] == 1
    assert dash["me"]["student"]["mentor"]["id"] == str(mentor_id)


def test_unassigned_mentor_cannot_see_student(client: TestClient, h: Harness) -> None:
    student_id = _applicant(client, h)
    _, admin_email = h.create_staff("admin")
    mentor_a, _ = h.create_staff("mentor")
    _, mentor_b_email = h.create_staff("mentor")
    login(client, admin_email)
    client.post(f"{API}/admin/students/{student_id}/admission", headers=csrf(client),
                json={"decision": "admit", "mentor_id": str(mentor_a)})  # fmt: skip
    login(client, mentor_b_email)
    assert client.get(f"{API}/staff/students/{student_id}").status_code == 404
    assert client.get(f"{API}/mentor/students").json()["items"] == []


def test_minor_cannot_be_admitted_without_consent(client: TestClient, h: Harness) -> None:
    register_student(client, h, "teen2@example.com", dob_years_ago(17), GUARDIAN)
    sid = h.sql("SELECT id FROM users WHERE email = 'teen2@example.com'")[0][0]
    # Force an application row to exist, as if consent had been given then withdrawn.
    h.sql("INSERT INTO enrolments (student_id, status) VALUES (:s, 'applied')", {"s": sid})
    _, admin_email = h.create_staff("admin")
    mentor, _ = h.create_staff("mentor")
    login(client, admin_email)
    r = client.post(f"{API}/admin/students/{sid}/admission", headers=csrf(client),
                    json={"decision": "admit", "mentor_id": str(mentor)})  # fmt: skip
    assert r.status_code == 409


def test_staff_revocation_restricts_immediately(client: TestClient, h: Harness) -> None:
    register_student(client, h, "teen3@example.com", dob_years_ago(16), GUARDIAN)
    h.drain_jobs()
    token = h.token_from_last_email(GUARDIAN["email"], "/guardian-consent")
    client.post(f"{API}/auth/guardian-consents/{token}", json={
        "decision": "grant", "guardian_name": "[SYNTHETIC] Parent", "relationship": "Mother",
        "declarations": {"is_parent_or_guardian": True, "is_adult": True},
        "scopes": {"platform": True, "ai_processing": True, "recordings": False},
    })  # fmt: skip
    sid = h.sql("SELECT id FROM users WHERE email = 'teen3@example.com'")[0][0]
    _, admin_email = h.create_staff("admin")
    login(client, admin_email)
    r = client.post(f"{API}/admin/students/{sid}/guardian-consent/revoke", headers=csrf(client),
                    json={"reason": "Guardian phoned to withdraw consent"})  # fmt: skip
    assert r.status_code == 204
    login(client, "teen3@example.com")
    r = client.patch(
        f"{API}/student/profile", headers=csrf(client), json={"qualification": "btech"}
    )
    assert r.status_code == 409 and r.json()["code"] == "guardian_consent_required"


def test_suspension_blocks_access_immediately(client: TestClient, h: Harness) -> None:
    sid = _applicant(client, h, "sus@example.com")
    student_cookies = dict(client.cookies)
    _, admin_email = h.create_staff("admin")
    login(client, admin_email)
    assert client.post(f"{API}/admin/users/{sid}/suspend", headers=csrf(client),
                       json={"reason": "Policy violation test"}).status_code == 204  # fmt: skip
    client.cookies.clear()
    for k, v in student_cookies.items():
        client.cookies.set(k, v)
    assert client.get(f"{API}/me").status_code == 401


def test_invited_mentor_accepts_and_signs_in(client: TestClient, h: Harness) -> None:
    _, admin_email = h.create_staff("admin")
    login(client, admin_email)
    r = client.post(f"{API}/admin/mentors", headers=csrf(client),
                    json={"email": "newmentor@example.com", "full_name": "[SYNTHETIC] New Mentor"})  # fmt: skip
    assert r.status_code == 201
    h.drain_jobs()
    token = h.token_from_last_email("newmentor@example.com", "/accept-invitation")
    client.cookies.clear()
    assert client.get(f"{API}/auth/invitations/{token}").json()["requires_dob"] is False
    r = client.post(f"{API}/auth/accept-invitation", json={
        "token": token, "password": "Mentor-pass-2026",
        "consents": {"terms": True, "privacy": True, "ai_processing": False},
    })  # fmt: skip
    assert r.status_code == 200 and r.json()["role"] == "mentor"
    assert client.get(f"{API}/mentor/dashboard").status_code == 200
