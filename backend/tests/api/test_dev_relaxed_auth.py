"""LOCAL DEVELOPMENT ONLY switch DEV_RELAXED_AUTH: any something@something address and any
non-empty password for student sign-up/sign-in. Off (the default), full validation applies."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.core.config import Environment, Settings
from app.main import create_app
from tests.api.conftest import Harness, dob_years_ago, login

pytestmark = pytest.mark.db
API = "/api/v1"


def _body(email: str, password: str) -> dict[str, object]:
    return {
        "email": email, "password": password, "full_name": "Relaxed Student",
        "date_of_birth": dob_years_ago(20), "consents": {"terms": True, "privacy": True},
    }  # fmt: skip


@pytest.fixture
def relaxed_client(api_settings: Settings, clean_db: None) -> Iterator[TestClient]:
    settings = api_settings.model_copy(update={"dev_relaxed_auth": True})
    with TestClient(create_app(settings), raise_server_exceptions=True) as c:
        yield c


def test_relaxed_accepts_any_address_and_password_end_to_end(
    relaxed_client: TestClient, h: Harness
) -> None:
    email = "random@test.test"  # reserved TLD, normally rejected
    r = relaxed_client.post(f"{API}/auth/register", json=_body(email, "1"))
    assert r.status_code == 201, r.text
    login(relaxed_client, email, "1")  # immediately: no email verification step
    stored = h.sql("SELECT password_hash FROM users WHERE email = :e", {"e": email})[0][0]
    assert stored.startswith("$argon2id$")  # still hashed


def test_relaxed_still_requires_an_at_sign_and_a_password(relaxed_client: TestClient) -> None:
    for bad in (_body("no-at-sign", "x"), _body("a@b", "")):
        assert relaxed_client.post(f"{API}/auth/register", json=bad).status_code == 422


def test_relaxed_still_checks_credentials(relaxed_client: TestClient, h: Harness) -> None:
    relaxed_client.post(f"{API}/auth/register", json=_body("a@b", "pw"))
    r = relaxed_client.post(f"{API}/auth/login", json={"email": "a@b", "password": "wrong"})
    assert r.status_code == 401


def test_without_the_switch_full_validation_applies(client: TestClient) -> None:
    r = client.post(f"{API}/auth/register", json=_body("random@test.test", "Long-Enough-Pass-1!"))
    assert r.status_code == 422
    assert r.json()["errors"][0]["field"] == "email"
    r = client.post(f"{API}/auth/register", json=_body("someone@example.com", "1"))
    assert r.status_code == 422
    assert r.json()["errors"][0]["field"] == "password"
    r = client.post(f"{API}/auth/login", json={"email": "a@b", "password": "x"})
    assert r.status_code == 422


@pytest.mark.parametrize("env", [Environment.STAGING, Environment.PRODUCTION])
def test_dev_relaxed_auth_is_refused_outside_local(env: Environment) -> None:
    with pytest.raises(ValueError, match="DEV_RELAXED_AUTH"):
        Settings(_env_file=None, environment=env, dev_relaxed_auth=True)  # type: ignore[call-arg]
