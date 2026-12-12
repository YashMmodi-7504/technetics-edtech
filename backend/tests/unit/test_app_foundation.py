"""Step 1: application skeleton — health, problem+json errors, request ID, headers, redaction."""

import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import BaseModel

from app.core.config import Environment, Settings
from app.core.errors import ConflictError
from app.core.logging import REDACTED, _redact
from app.main import create_app

API = "/api/v1"
PROD_KEYS = {"jwt_signing_keys": {"k1": "k" * 40}, "jwt_active_kid": "k1"}


# --- health -------------------------------------------------------------------------------


def test_live_returns_ok(client: TestClient) -> None:
    r = client.get(f"{API}/health/live")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


def test_ready_ok_when_all_checks_pass(app: FastAPI, client: TestClient) -> None:
    async def ok() -> bool:
        return True

    app.state.readiness_checks["dep"] = ok
    assert client.get(f"{API}/health/ready").json() == {"status": "ok"}


@pytest.mark.parametrize("failure", ["false", "raises"])
def test_ready_503_when_a_check_fails(app: FastAPI, client: TestClient, failure: str) -> None:
    async def bad() -> bool:
        if failure == "raises":
            raise RuntimeError("db down: secret-host:5432")
        return False

    app.state.readiness_checks["db"] = bad
    r = client.get(f"{API}/health/ready")
    assert r.status_code == 503
    # No internal details leak from probes.
    assert r.json() == {"status": "unavailable"}


# --- errors -------------------------------------------------------------------------------


class _Body(BaseModel):
    name: str
    age: int


def _app_with_test_routes(settings: Settings) -> FastAPI:
    app = create_app(settings)

    @app.get("/boom")
    async def boom() -> None:
        raise RuntimeError("internal detail that must not leak")

    @app.get("/conflict")
    async def conflict() -> None:
        raise ConflictError("Already exists", code="duplicate_thing")

    @app.post("/validate")
    async def validate(body: _Body) -> _Body:
        return body

    return app


def test_unknown_route_is_problem_json(client: TestClient) -> None:
    r = client.get(f"{API}/does-not-exist")
    assert r.status_code == 404
    assert r.headers["content-type"].startswith("application/problem+json")
    body = r.json()
    assert body["code"] == "not_found"
    assert body["status"] == 404
    assert body["request_id"] == r.headers["x-request-id"]


def test_app_error_maps_code_and_status(settings: Settings) -> None:
    with TestClient(_app_with_test_routes(settings)) as c:
        r = c.get("/conflict")
    assert r.status_code == 409
    assert r.json()["code"] == "duplicate_thing"
    assert r.json()["detail"] == "Already exists"


def test_validation_error_lists_fields(settings: Settings) -> None:
    with TestClient(_app_with_test_routes(settings)) as c:
        r = c.post("/validate", json={"name": "x", "age": "not-a-number"})
    assert r.status_code == 422
    body = r.json()
    assert body["code"] == "validation_error"
    assert any(e["field"] == "age" for e in body["errors"])


def test_unhandled_error_hides_internals(settings: Settings) -> None:
    with TestClient(_app_with_test_routes(settings), raise_server_exceptions=False) as c:
        r = c.get("/boom")
    assert r.status_code == 500
    body = r.json()
    assert body["code"] == "internal_error"
    assert "internal detail" not in r.text
    assert body["request_id"]


# --- request ID ---------------------------------------------------------------------------


def test_request_id_generated(client: TestClient) -> None:
    r = client.get(f"{API}/health/live")
    assert len(r.headers["x-request-id"]) == 32


def test_valid_incoming_request_id_is_echoed(client: TestClient) -> None:
    r = client.get(f"{API}/health/live", headers={"X-Request-ID": "trace-abc-12345"})
    assert r.headers["x-request-id"] == "trace-abc-12345"


def test_malicious_incoming_request_id_is_replaced(client: TestClient) -> None:
    r = client.get(f"{API}/health/live", headers={"X-Request-ID": "bad\nvalue<script>"})
    assert r.headers["x-request-id"] != "bad\nvalue<script>"
    assert len(r.headers["x-request-id"]) == 32


# --- security headers ---------------------------------------------------------------------


def test_security_headers_present(client: TestClient) -> None:
    h = client.get(f"{API}/health/live").headers
    assert h["x-content-type-options"] == "nosniff"
    assert h["x-frame-options"] == "DENY"
    assert "frame-ancestors 'none'" in h["content-security-policy"]
    assert h["referrer-policy"] == "no-referrer"
    assert h["cache-control"] == "no-store"
    assert "strict-transport-security" not in h  # not in test/local


def test_hsts_enabled_in_production_like_envs() -> None:
    app = create_app(Settings(_env_file=None, environment=Environment.STAGING, **PROD_KEYS))  # type: ignore[arg-type]
    with TestClient(app) as c:
        h = c.get(f"{API}/health/live").headers
    assert "max-age=31536000" in h["strict-transport-security"]


def test_security_headers_on_error_responses(client: TestClient) -> None:
    h = client.get(f"{API}/nope").headers
    assert h["x-content-type-options"] == "nosniff"


def test_docs_disabled_in_production() -> None:
    app = create_app(Settings(_env_file=None, environment=Environment.PRODUCTION, **PROD_KEYS))  # type: ignore[arg-type]
    with TestClient(app) as c:
        assert c.get(f"{API}/docs").status_code == 404


# --- log redaction ------------------------------------------------------------------------


def test_redaction_is_recursive_and_case_insensitive() -> None:
    event = {
        "event": "login",
        "Email": "a@b.com",
        "payload": {"password": "x", "nested": [{"refresh_token": "t", "ok": 1}]},
        "date_of_birth": "2009-01-01",
        "user_id": "u1",
    }
    out = _redact(event)
    assert out["Email"] == REDACTED
    assert out["payload"]["password"] == REDACTED
    assert out["payload"]["nested"][0]["refresh_token"] == REDACTED
    assert out["payload"]["nested"][0]["ok"] == 1
    assert out["date_of_birth"] == REDACTED
    assert out["user_id"] == "u1"


def test_log_output_is_json_with_request_id(
    client: TestClient, capsys: pytest.CaptureFixture[str]
) -> None:
    r = client.get(f"{API}/health/live")
    lines = [json.loads(line) for line in capsys.readouterr().out.splitlines() if line.strip()]
    access = [entry for entry in lines if entry.get("event") == "request"]
    assert access, "access log line missing"
    assert access[-1]["request_id"] == r.headers["x-request-id"]
    assert access[-1]["status"] == 200
