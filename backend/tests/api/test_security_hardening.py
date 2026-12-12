"""Security regression tests (audit 2026-11-28).

Authentication: server-side logout, session reuse, lockout. Authorisation: mass-assignment and
phase manipulation. Input: SQL-injection / XSS payloads are inert, path traversal in upload
names, invalid JSON, oversized fields. Exposure: no password hashes, token hashes or signing
keys in API responses; one-time tokens never reach the access logs; 500s reveal nothing.
All data is synthetic test data.
"""

import asyncio
import json
import logging
from collections.abc import Iterator
from typing import Any

import pytest
import structlog
import structlog.testing
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.errors import _unhandled_handler
from app.core.logging import install_access_log_redaction, redact_url
from app.main import create_app
from tests import evidence_factory as ef
from tests.api.conftest import (
    PASSWORD,
    Harness,
    complete_onboarding,
    csrf,
    login,
    register_student,
)
from tests.api.test_phase2 import new_project, upload
from tests.api.test_phase_access import admit

pytestmark = pytest.mark.db
API = "/api/v1"


@pytest.fixture
def open_client(api_settings: Settings, clean_db: None) -> Iterator[TestClient]:
    settings = api_settings.model_copy(update={"phase_access_policy": "open"})
    with TestClient(create_app(settings), raise_server_exceptions=True) as c:
        yield c


# --- authentication --------------------------------------------------------------------------


def test_logout_invalidates_the_session_server_side(client: TestClient, h: Harness) -> None:
    register_student(client, h, "sec-logout@example.com")
    login(client, "sec-logout@example.com")
    stolen = dict(client.cookies.items())  # what an attacker might have copied
    assert client.post(f"{API}/auth/logout", headers=csrf(client)).status_code == 204
    client.cookies.clear()
    for name, value in stolen.items():  # replay the copied cookies after logout
        client.cookies.set(name, value)
    assert client.get(f"{API}/me").status_code == 401  # the session is revoked server-side
    refreshed = client.post(f"{API}/auth/refresh")
    assert refreshed.status_code == 401  # the refresh token cannot resurrect it


def test_repeated_wrong_passwords_lock_the_account(client: TestClient, h: Harness) -> None:
    register_student(client, h, "sec-lock@example.com")
    for _ in range(5):
        r = client.post(
            f"{API}/auth/login", json={"email": "sec-lock@example.com", "password": "wrong-pass-1"}
        )
        assert r.status_code == 401
    # Even the right password is refused while locked, and no session is created.
    r = client.post(
        f"{API}/auth/login", json={"email": "sec-lock@example.com", "password": PASSWORD}
    )
    assert r.status_code == 401 and r.json()["code"] == "invalid_credentials"
    assert "access_token" not in r.cookies
    assert h.sql("SELECT locked_until > now() FROM users WHERE email = 'sec-lock@example.com'")[0][
        0
    ]


def test_lockout_does_not_reveal_that_an_account_exists(client: TestClient, h: Harness) -> None:
    """F-08: six failed sign-ins for a real (now locked) account and for an unknown email must
    produce the same status, code, title and message, so the lockout is not an existence oracle."""
    register_student(client, h, "sec-enum@example.com")

    def attempts(email: str) -> list[tuple[int, dict[str, object]]]:
        out = []
        for _ in range(6):
            r = client.post(f"{API}/auth/login", json={"email": email, "password": "wrong-pass-1"})
            out.append((r.status_code, {k: v for k, v in r.json().items() if k != "request_id"}))
        return out

    real, unknown = attempts("sec-enum@example.com"), attempts("nobody-enum@example.com")
    assert h.sql("SELECT locked_until > now() FROM users WHERE email = 'sec-enum@example.com'")[0][
        0
    ]
    assert real == unknown
    assert {code for code, _ in real} == {401}
    assert all(body["code"] == "invalid_credentials" for _, body in real)
    assert "paused" in str(real[-1][1]["detail"])  # a locked-out user is still told to wait


def test_anonymous_and_cross_site_requests_are_refused(client: TestClient, h: Harness) -> None:
    assert client.get(f"{API}/me").status_code == 401
    assert client.post(f"{API}/notifications/read-all").status_code == 401  # auth before CSRF
    r = client.post(
        f"{API}/auth/login",
        json={"email": "x@example.com", "password": "x"},
        headers={"Origin": "http://evil.example"},
    )
    assert r.status_code == 403 and r.json()["code"] == "origin_rejected"
    register_student(client, h, "sec-csrf@example.com")
    login(client, "sec-csrf@example.com")
    r = client.post(f"{API}/notifications/read-all", headers={"X-CSRF-Token": "forged"})
    assert r.status_code == 403


# --- authorisation ---------------------------------------------------------------------------


def test_students_cannot_escalate_or_unlock_through_the_api(client: TestClient, h: Harness) -> None:
    register_student(client, h, "sec-escalate@example.com")
    login(client, "sec-escalate@example.com")
    for field, value in (("role", "admin"), ("status", "active"), ("admission_status", "admitted")):
        r = client.patch(f"{API}/student/profile", headers=csrf(client), json={field: value})
        assert r.status_code == 422, (field, r.text)  # unknown fields are refused, not ignored
    complete_onboarding(client)  # applies; tests never auto-admit
    assert client.get(f"{API}/me").json()["role"] == "student"
    assert client.get(f"{API}/admin/students").status_code == 403
    assert client.get(f"{API}/student/phases").json() == []  # not admitted: no phases
    for n in (1, 2, 3, 4):
        r = client.post(f"{API}/student/phases/{n}/submit", headers=csrf(client), json={})
        assert r.status_code in (403, 409), (n, r.status_code)
    assert h.sql(
        "SELECT count(*) FROM student_phase_progress p JOIN users u ON u.id = p.student_id "
        "WHERE u.email = 'sec-escalate@example.com'"
    ) == [(0,)]


# --- input handling --------------------------------------------------------------------------

SQLI = "' OR '1'='1'; DROP TABLE users; --"
XSS = '<script>alert("x")</script><img src=x onerror=alert(1)>'


def test_injection_payloads_are_inert(open_client: TestClient, h: Harness) -> None:
    c = open_client
    r = c.post(f"{API}/auth/login", json={"email": f"a{SQLI}@example.com", "password": SQLI})
    assert r.status_code in (401, 422)
    assert h.sql("SELECT to_regclass('public.users') IS NOT NULL") == [(True,)]  # not dropped
    admit(c, h, "sec-inject@example.com")
    p = new_project(c, title=f"Retail {XSS}"[:150], problem_statement=SQLI)
    stored = c.get(f"{API}/student/phase-2/projects/{p['id']}")
    assert stored.status_code == 200
    assert stored.headers["content-type"].startswith("application/json")
    assert stored.headers["x-content-type-options"] == "nosniff"
    body = stored.json()["project"]
    assert body["title"].startswith("Retail <script>")  # stored as plain text, rendered escaped
    assert body["problem_statement"] == SQLI
    bad = c.get(f"{API}/notifications", params={"status": SQLI})
    assert bad.status_code == 422


def test_upload_filenames_cannot_traverse_paths(
    open_client: TestClient, h: Harness, api_settings: Settings
) -> None:
    c = open_client
    admit(c, h, "sec-traversal@example.com")
    p = new_project(c)
    png = ef.SAMPLES["png"][1]
    r = upload(c, p["id"], [("../../../../etc/evil.png", png), ("..\\..\\win.ini.png", png)])
    assert r.status_code == 201, r.text
    for result in r.json()["results"]:
        if result["ok"]:
            assert "/" not in result["evidence"]["original_name"]
            assert ".." not in result["evidence"]["original_name"].replace("..\\", "")
    keys = [k for (k,) in h.sql("SELECT storage_key FROM phase2_evidence")]
    root = api_settings.upload_dir.resolve()
    for key in keys:
        assert ".." not in key and (root / key).resolve().is_relative_to(root)


def test_malformed_and_oversized_requests_are_rejected_cleanly(
    open_client: TestClient, h: Harness
) -> None:
    c = open_client
    r = c.post(
        f"{API}/auth/login", content=b"{not json", headers={"content-type": "application/json"}
    )
    assert r.status_code == 422
    admit(c, h, "sec-size@example.com")
    huge = "word " * 50_000
    r = c.put(
        f"{API}/student/phase-4/responses/intro.30s",
        headers=csrf(c),
        json={"response": huge, "question": None, "reflection": None},
    )
    assert r.status_code == 422
    fake_pdf = b"%PDF-1.4\n" + b"\x00" * 64
    r = c.post(
        f"{API}/student/phase-1/submissions",
        headers=csrf(c),
        files={"file": ("research.pdf", fake_pdf, "application/pdf")},
    )
    assert (
        r.status_code in (201, 422) and r.json().get("submission", {}).get("status") != "approved"
    )


# --- exposure --------------------------------------------------------------------------------

FORBIDDEN_IN_RESPONSES = ("password_hash", "refresh_token_hash", "token_hash", "$argon2", "jwt")


def test_api_responses_never_contain_secrets(
    client: TestClient, h: Harness, api_settings: Settings
) -> None:
    register_student(client, h, "sec-leak@example.com")
    login(client, "sec-leak@example.com")
    complete_onboarding(client)
    secrets_ = [k.get_secret_value() for k in api_settings.jwt_signing_keys.values()]
    texts = [
        client.get(f"{API}/{path}").text
        for path in ("me", "me/sessions", "student/dashboard", "student/profile", "notifications")
    ]
    _, admin = h.create_staff("admin", email="sec-leak-admin@example.com")
    login(client, admin)
    texts += [client.get(f"{API}/admin/students").text]
    for text in texts:
        lowered = text.lower()
        assert not any(word in lowered for word in FORBIDDEN_IN_RESPONSES), text[:300]
        assert not any(s and s in text for s in secrets_)
        assert PASSWORD not in text


def test_one_time_tokens_never_reach_the_access_logs(client: TestClient) -> None:
    secret = "TokEn-Ab12Cd34Ef56Gh78Ij90Kl12Mn34"
    with structlog.testing.capture_logs() as events:
        client.get(f"{API}/auth/guardian-consents/{secret}")
        client.get(f"{API}/auth/invitations/{secret}")
        client.get(f"{API}/health/live", params={"token": secret})
    paths = [e.get("path", "") for e in events if e.get("event") == "request"]
    assert "/api/v1/auth/guardian-consents/[REDACTED]" in paths
    assert "/api/v1/auth/invitations/[REDACTED]" in paths
    assert secret not in repr(events)


def test_uvicorn_access_log_is_redacted() -> None:
    install_access_log_redaction()
    record = logging.LogRecord(
        "uvicorn.access", logging.INFO, __file__, 1, '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:1", "GET", "/api/v1/auth/invitations/SeCrEt123?token=AbC", "1.1", 404),
        None,
    )  # fmt: skip
    for f in logging.getLogger("uvicorn.access").filters:
        f.filter(record)
    rendered = record.getMessage()
    assert "SeCrEt123" not in rendered and "AbC" not in rendered
    assert redact_url("/api/v1/student/phase-1") == "/api/v1/student/phase-1"


def test_unexpected_errors_reveal_nothing() -> None:
    response = asyncio.run(
        _unhandled_handler(
            None,  # type: ignore[arg-type]
            RuntimeError("connect to postgresql://app:SuperSecret@db/technetics failed"),
        )
    )
    body: dict[str, Any] = json.loads(bytes(response.body))
    assert response.status_code == 500
    assert body["detail"] == "An unexpected error occurred."
    assert "SuperSecret" not in json.dumps(body) and "postgresql" not in json.dumps(body)
