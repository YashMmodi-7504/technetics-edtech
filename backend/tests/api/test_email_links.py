"""Emailed links must open a real frontend page (F-15).

Guardian-consent emails used to link to `/guardian-consent?token=…`, but the only page is
`/guardian-consent/[token]`, so guardians landed on a 404 and under-18 students could never be
admitted through the emailed link. These tests tie each email's link format to the route file
that serves it.
"""

import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from tests.api.conftest import Harness, csrf, dob_years_ago, login, register_student

pytestmark = pytest.mark.db
API = "/api/v1"
APP_DIR = Path(__file__).resolve().parents[3] / "frontend" / "src" / "app"
GUARDIAN = {
    "name": "[SYNTHETIC] Parent",
    "email": "links-parent@example.com",
    "relationship": "Father",
}
TOKEN = r"[A-Za-z0-9_\-]{20,}"


def _bodies(h: Harness, to: str) -> list[str]:
    return [m.body for m in h.outbox.outbox if m.to.lower() == to.lower()]


def test_guardian_emails_link_to_the_token_page(client: TestClient, h: Harness) -> None:
    base = re.escape(h.settings.public_app_url.rstrip("/"))
    assert (APP_DIR / "guardian-consent" / "[token]" / "page.tsx").is_file()
    assert not (APP_DIR / "guardian-consent" / "page.tsx").exists()  # no query-string page

    register_student(client, h, "links-teen@example.com", dob_years_ago(16), GUARDIAN)
    h.drain_jobs()
    request_mail = _bodies(h, GUARDIAN["email"])[-1]
    assert "?token=" not in request_mail
    match = re.search(rf"^{base}/guardian-consent/({TOKEN})$", request_mail, re.MULTILINE)
    assert match, "consent request email has no /guardian-consent/<token> link"

    # The token from that exact link works with the API the page calls.
    token = match.group(1)
    assert client.get(f"{API}/auth/guardian-consents/{token}").json()["purpose"] == "grant"
    r = client.post(
        f"{API}/auth/guardian-consents/{token}",
        json={
            "decision": "grant",
            "guardian_name": GUARDIAN["name"],
            "relationship": "Father",
            "declarations": {"is_parent_or_guardian": True, "is_adult": True},
            "scopes": {"platform": True, "ai_processing": True, "recordings": True},
        },
    )
    assert r.status_code == 200, r.text

    # The confirmation email's withdrawal link uses the same page.
    h.drain_jobs()
    confirmation = _bodies(h, GUARDIAN["email"])[-1]
    assert "?token=" not in confirmation
    revoke = re.search(rf"^{base}/guardian-consent/({TOKEN})$", confirmation, re.MULTILINE)
    assert revoke and revoke.group(1) != token
    assert (
        client.get(f"{API}/auth/guardian-consents/{revoke.group(1)}").json()["purpose"] == "revoke"
    )


def test_reset_password_email_links_to_the_query_token_page(client: TestClient, h: Harness) -> None:
    page = APP_DIR / "(auth)" / "reset-password" / "page.tsx"
    assert 'useSearchParams().get("token")' in page.read_text(encoding="utf-8")
    register_student(client, h, "links-reset@example.com")
    login(client, "links-reset@example.com")
    r = client.post(
        f"{API}/auth/forgot-password",
        headers=csrf(client),
        json={"email": "links-reset@example.com"},
    )
    assert r.status_code == 202
    h.drain_jobs()
    base = re.escape(h.settings.public_app_url.rstrip("/"))
    mail = _bodies(h, "links-reset@example.com")[-1]
    assert re.search(rf"^{base}/reset-password\?token={TOKEN}$", mail, re.MULTILINE)
