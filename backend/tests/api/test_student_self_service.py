"""Student-only development flow: register -> verify -> login -> onboarding -> Phase 1, the
local-only DEV_AUTO_ADMIT switch, and session persistence past the access-token lifetime."""

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.core.config import Environment, Settings
from app.core.security import create_access_token
from app.main import create_app
from app.services.dev_admission import DEV_NOTE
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
def dev_client(api_settings: Settings, clean_db: None) -> Iterator[TestClient]:
    settings = api_settings.model_copy(update={"dev_auto_admit": True})
    with TestClient(create_app(settings), raise_server_exceptions=True) as c:
        yield c


def test_dev_auto_admit_lets_a_student_reach_phase1_without_staff(
    dev_client: TestClient, h: Harness
) -> None:
    register_student(dev_client, h, "solo@example.com")
    student = login(dev_client, "solo@example.com")
    assert dev_client.get(f"{API}/student/phase-1").status_code == 409  # not yet onboarded
    complete_onboarding(dev_client)

    me = dev_client.get(f"{API}/me").json()
    assert me["student"]["admission_status"] == "admitted"
    assert me["student"]["mentor"] is None
    overview = dev_client.get(f"{API}/student/phase-1")
    assert overview.status_code == 200, overview.text
    phases = dev_client.get(f"{API}/student/phases").json()
    assert [p["status"] for p in phases] == ["in_progress", "locked", "locked", "locked"]

    # Clearly marked and audited as a development admission.
    row = h.sql(
        "SELECT status::text, decided_by, decision_note FROM enrolments WHERE student_id = :s",
        {"s": student["id"]},
    )
    assert row == [("admitted", uuid.UUID(student["id"]), DEV_NOTE)]
    actions = [a for (a,) in h.sql("SELECT action FROM audit_logs")]
    assert "admission.dev_auto_admit" in actions
    # Re-completing onboarding is harmless.
    r = dev_client.post(f"{API}/student/onboarding/complete", headers=csrf(dev_client))
    assert r.status_code == 200
    assert h.sql("SELECT count(*) FROM student_phase_progress")[0][0] == 4


def test_without_the_flag_admission_still_requires_an_admin(client: TestClient, h: Harness) -> None:
    register_student(client, h, "waiting@example.com")
    login(client, "waiting@example.com")
    complete_onboarding(client)
    assert client.get(f"{API}/me").json()["student"]["admission_status"] == "applied"
    r = client.get(f"{API}/student/phase-1")
    assert r.status_code == 409 and r.json()["code"] == "not_admitted"


@pytest.mark.parametrize("env", [Environment.STAGING, Environment.PRODUCTION])
def test_dev_auto_admit_is_refused_outside_local(env: Environment) -> None:
    with pytest.raises(ValueError, match="DEV_AUTO_ADMIT"):
        Settings(_env_file=None, environment=env, dev_auto_admit=True)  # type: ignore[call-arg]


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
