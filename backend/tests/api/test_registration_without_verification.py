"""Registration without email verification: an account can sign in immediately; nothing is
emailed to the student; accounts left in `pending_verification` by the old flow are moved out of
it on their next successful sign-in; every other security and admission rule is unchanged.

All data is synthetic test data in the test database.
"""

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.services import jobs
from tests.api.conftest import (
    PASSWORD,
    Harness,
    csrf,
    dob_years_ago,
    login,
    register_payload,
    register_student,
)

pytestmark = pytest.mark.db
API = "/api/v1"
GUARDIAN = {"name": "[SYNTHETIC] Parent", "email": "parent2@example.com", "relationship": "Father"}


def emails_to(h: Harness, address: str) -> list[Any]:
    h.drain_jobs()
    return [m for m in h.outbox.outbox if m.to.lower() == address.lower()]


def make_legacy_unverified(h: Harness, email: str) -> None:
    """Test set-up: put an account into the state the old flow left it in before verification."""
    h.sql(
        "UPDATE users SET status = 'pending_verification', email_verified_at = NULL "
        "WHERE email = :e",
        {"e": email},
    )


def test_new_student_registers_and_signs_in_immediately(client: TestClient, h: Harness) -> None:
    r = client.post(
        f"{API}/auth/register", json=register_payload("now@example.com", dob_years_ago(20))
    )
    assert r.status_code == 201
    assert r.json()["message"] == (
        "Registration received. Sign in with your email address and password."
    )
    row = h.sql(
        "SELECT status::text, email_verified_at IS NULL, password_hash FROM users "
        "WHERE email = 'now@example.com'"
    )[0]
    assert row[0] == "active" and row[1] is True and row[2].startswith("$argon2id$")
    me = login(client, "now@example.com")  # no verification step
    assert me["status"] == "active" and me["role"] == "student"
    # A session was created: cookies set, /me works, one live session row.
    assert {"access_token", "refresh_token", "csrf_token"} <= set(client.cookies.keys())
    assert client.get(f"{API}/me").status_code == 200
    assert h.sql(
        "SELECT count(*) FROM auth_sessions s JOIN users u ON u.id = s.user_id "
        "WHERE u.email = 'now@example.com' AND s.revoked_at IS NULL"
    ) == [(1,)]


def test_no_verification_email_is_sent(client: TestClient, h: Harness) -> None:
    register_student(client, h, "quiet@example.com")
    assert emails_to(h, "quiet@example.com") == []
    assert h.sql("SELECT count(*) FROM email_deliveries WHERE template = 'verify_email'") == [(0,)]
    assert h.sql(
        "SELECT count(*) FROM background_jobs WHERE payload->>'template' = 'verify_email'"
    ) == [(0,)]


def test_verification_endpoints_are_gone(client: TestClient) -> None:
    assert client.post(f"{API}/auth/verify-email", json={"token": "x" * 43}).status_code == 404
    r = client.post(f"{API}/auth/resend-verification", json={"email": "a@example.com"})
    assert r.status_code == 404


def test_a_verify_email_job_queued_before_the_change_sends_nothing(
    client: TestClient, h: Harness
) -> None:
    register_student(client, h, "legacyjob@example.com")
    uid = h.sql("SELECT id FROM users WHERE email = 'legacyjob@example.com'")[0][0]

    async def go(session: Any) -> None:
        jobs.enqueue(session, "send_email", {"template": "verify_email", "user_id": str(uid)})

    h.run(h._with_session(go))
    assert emails_to(h, "legacyjob@example.com") == []
    assert h.sql(
        "SELECT status FROM background_jobs WHERE payload->>'template' = 'verify_email'"
    ) == [("succeeded",)]


def test_existing_verified_student_still_signs_in(client: TestClient, h: Harness) -> None:
    register_student(client, h, "verified@example.com")
    h.sql("UPDATE users SET email_verified_at = now() WHERE email = 'verified@example.com'")
    assert login(client, "verified@example.com")["status"] == "active"


def test_existing_unverified_adult_is_moved_to_active_on_sign_in(
    client: TestClient, h: Harness
) -> None:
    register_student(client, h, "legacy@example.com")
    make_legacy_unverified(h, "legacy@example.com")
    # A wrong password changes nothing.
    r = client.post(f"{API}/auth/login", json={"email": "legacy@example.com", "password": "nope"})
    assert r.status_code == 401
    assert h.sql("SELECT status::text FROM users WHERE email = 'legacy@example.com'") == [
        ("pending_verification",)
    ]
    me = login(client, "legacy@example.com")
    assert me["status"] == "active"
    row = h.sql(
        "SELECT status::text, email_verified_at IS NULL FROM users WHERE email = 'legacy@example.com'"
    )[0]
    assert row == ("active", True)  # never recorded as verified
    audit = h.sql(
        "SELECT before->>'status', after->>'status' FROM audit_logs "
        "WHERE action = 'user.verification_waived'"
    )
    assert audit == [("pending_verification", "active")]
    assert emails_to(h, "legacy@example.com") == []


def test_existing_unverified_minor_still_needs_guardian_consent(
    client: TestClient, h: Harness
) -> None:
    status = register_student(client, h, "teenlegacy@example.com", dob_years_ago(16), GUARDIAN)
    assert status == "pending_guardian_consent"
    make_legacy_unverified(h, "teenlegacy@example.com")
    me = login(client, "teenlegacy@example.com")
    assert me["status"] == "pending_guardian_consent"
    r = client.patch(
        f"{API}/student/profile", headers=csrf(client), json={"qualification": "btech"}
    )
    assert r.status_code == 409 and r.json()["code"] == "guardian_consent_required"


def test_minor_registration_emails_only_the_guardian(client: TestClient, h: Harness) -> None:
    status = register_student(client, h, "teennew@example.com", dob_years_ago(16), GUARDIAN)
    assert status == "pending_guardian_consent"
    assert emails_to(h, "teennew@example.com") == []
    guardian_mail = emails_to(h, GUARDIAN["email"])
    assert len(guardian_mail) == 1 and "/guardian-consent" in guardian_mail[0].body
    assert login(client, "teennew@example.com")["status"] == "pending_guardian_consent"


def test_duplicate_email_never_creates_or_changes_an_account(
    client: TestClient, h: Harness
) -> None:
    first = client.post(
        f"{API}/auth/register", json=register_payload("dup2@example.com", dob_years_ago(20))
    )
    other = register_payload("dup2@example.com", dob_years_ago(20))
    other["password"] = "Another-Strong-Pass-9!"
    second = client.post(f"{API}/auth/register", json=other)
    assert first.status_code == second.status_code == 201
    assert first.json() == second.json()  # no account enumeration
    assert h.sql("SELECT count(*) FROM users WHERE email = 'dup2@example.com'") == [(1,)]
    r = client.post(
        f"{API}/auth/login",
        json={"email": "dup2@example.com", "password": "Another-Strong-Pass-9!"},
    )
    assert r.status_code == 401  # the existing account's password was not replaced
    assert login(client, "dup2@example.com", PASSWORD)["status"] == "active"


def test_invalid_email_and_password_are_rejected(client: TestClient, h: Harness) -> None:
    body = register_payload("not-an-email", dob_years_ago(20))
    assert client.post(f"{API}/auth/register", json=body).status_code == 422
    body = register_payload("weak2@example.com", dob_years_ago(20))
    body["password"] = "short"
    assert client.post(f"{API}/auth/register", json=body).status_code == 422
    assert h.sql(
        "SELECT count(*) FROM users WHERE email IN ('not-an-email', 'weak2@example.com')"
    ) == [(0,)]


def test_csrf_roles_admission_and_phase_access_are_unchanged(
    client: TestClient, h: Harness
) -> None:
    register_student(client, h, "guarded@example.com")
    login(client, "guarded@example.com")
    # CSRF: a write without the token is refused.
    r = client.patch(f"{API}/student/profile", json={"qualification": "btech"})
    assert r.status_code == 403
    # Roles: a student cannot use staff routes.
    assert client.get(f"{API}/admin/students").status_code == 403
    assert client.get(f"{API}/mentor/students").status_code == 403
    # Admission: signing in does not admit anyone; no phase is reachable.
    me = client.get(f"{API}/me").json()["student"]
    assert me["admission_status"] is None and me["current_phase"] is None
    assert client.get(f"{API}/student/phases").json() == []
    for n in (1, 2, 3, 4):
        assert client.get(f"{API}/student/phase-{n}").status_code in (403, 409), n
    assert h.sql(
        "SELECT count(*) FROM enrolments e JOIN users u ON u.id = e.student_id "
        "WHERE u.email = 'guarded@example.com'"
    ) == [(0,)]


def test_suspended_account_still_cannot_sign_in(client: TestClient, h: Harness) -> None:
    register_student(client, h, "susp2@example.com")
    h.sql("UPDATE users SET status = 'suspended' WHERE email = 'susp2@example.com'")
    r = client.post(f"{API}/auth/login", json={"email": "susp2@example.com", "password": PASSWORD})
    assert r.status_code == 403 and r.json()["code"] == "account_unavailable"
