"""Phase 4 Interview Preparation, Step 1 (target job) against PostgreSQL.

Only the target job is stored, as plain-text rows. Interview questions and answers are prepared
outside the platform and never reach the server. The Interview Preparation requirement is met once
a job role is saved. All data is synthetic test data in the test database.
"""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from app.services import phase4_content as content
from tests.api.conftest import Harness, csrf
from tests.api.test_phase4 import P4, module, ok, put_response
from tests.api.test_phase_access import admit

pytestmark = pytest.mark.db
JOB = f"{P4}/interview-prep/job"


@pytest.fixture
def open_client(api_settings: Settings, clean_db: None) -> Iterator[TestClient]:
    settings = api_settings.model_copy(update={"phase_access_policy": "open"})
    with TestClient(create_app(settings), raise_server_exceptions=True) as c:
        yield c


def put_job(c: TestClient, **body: Any) -> Any:
    return c.put(JOB, headers=csrf(c), json=body)


def requirement(view: dict[str, Any]) -> dict[str, Any]:
    return next(r for r in view["requirements"] if r["code"] == "p4_interview_answers")


def test_role_only_meets_interview_preparation(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "job-role@example.com")
    before = ok(open_client.get(P4))
    assert before["interview_job"] is None
    assert module(before, "interview")["met"] is False
    assert requirement(before)["met"] is False
    assert requirement(before)["title"] == "Job details saved for interview preparation"

    view = ok(put_job(open_client, role="  AI   Engineer "))
    job = view["interview_job"]
    assert job["role"] == "AI Engineer"
    assert (job["company"], job["description"], job["details"], job["link"]) == ("", "", "", "")
    assert job["updated_at"]
    interview = module(view, "interview")
    assert interview["met"] is True and (interview["current"], interview["target"]) == (1, 1)
    assert interview["title"] == "Interview Preparation"
    assert requirement(view)["met"] is True
    # Job rows are not written answers and never appear among responses.
    assert view["responses"] == {}
    # The legacy answer route does not accept the job keys.
    assert put_response(open_client, "iq.job.role", "Data Analyst").status_code == 404


def test_all_fields_edit_and_clear(open_client: TestClient, h: Harness) -> None:
    sid = admit(open_client, h, "job-full@example.com")
    view = ok(
        put_job(
            open_client,
            role="Data Scientist",
            company="Example Analytics Ltd",
            description="Build models.\n\n\n\nExplain results to the team.",
            details="Hybrid role, two interview rounds.",
            link="https://careers.example.org/jobs/123",
        )
    )
    job = view["interview_job"]
    assert job["company"] == "Example Analytics Ltd"
    assert job["description"] == "Build models.\n\nExplain results to the team."
    assert job["link"] == "https://careers.example.org/jobs/123"
    count = "SELECT count(*) FROM phase4_responses WHERE student_id = :s"
    assert h.sql(count, {"s": sid}) == [(5,)]

    # Saving again with empty optional fields removes them; the role stays.
    view = ok(put_job(open_client, role="Python Developer", company="Example Analytics Ltd"))
    job = view["interview_job"]
    assert (job["role"], job["company"], job["description"], job["link"]) == (
        "Python Developer", "Example Analytics Ltd", "", ""
    )  # fmt: skip
    assert h.sql(count, {"s": sid}) == [(2,)]

    view = ok(open_client.delete(JOB, headers=csrf(open_client)))
    assert view["interview_job"] is None
    assert module(view, "interview")["met"] is False
    assert h.sql(count, {"s": sid}) == [(0,)]
    # Clearing twice is harmless.
    ok(open_client.delete(JOB, headers=csrf(open_client)))


@pytest.mark.parametrize(
    ("body", "field", "code"),
    [
        ({"role": ""}, "role", "required"),
        ({"role": " x "}, "role", "required"),
        ({"role": "ab " * 51}, "role", "too_long"),
        ({"role": "Analyst", "company": "cd " * 51}, "company", "too_long"),
        ({"role": "Analyst", "details": "word " * 400}, "details", "too_long"),
        ({"role": "Analyst", "link": "javascript:alert(1)"}, "link", "invalid_link"),
        ({"role": "Analyst", "link": "careers.example.org"}, "link", "invalid_link"),
        ({"role": "Analyst", "link": "https://example.org/a b"}, "link", "invalid_link"),
        ({"role": "Analyst", "description": "data:text/html;base64,AAAA"}, "description",
         "embedded_data"),
    ],
)  # fmt: skip
def test_job_validation(
    open_client: TestClient, h: Harness, body: dict[str, Any], field: str, code: str
) -> None:
    admit(open_client, h, f"job-bad-{field}-{code}-{len(str(body))}@example.com")
    r = put_job(open_client, **body)
    assert r.status_code == 422, r.text
    out = r.json()
    assert out["code"] == code and out["errors"][0]["field"] == field
    assert ok(open_client.get(P4))["interview_job"] is None


def test_questions_and_answers_are_refused(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "job-extra@example.com")
    r = put_job(open_client, role="Analyst", questions=["Q1"], answers=["A1"])
    assert r.status_code == 422
    assert ok(open_client.get(P4))["interview_job"] is None


def test_job_needs_csrf_and_sign_in(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "job-csrf@example.com")
    assert open_client.put(JOB, json={"role": "Analyst"}).status_code == 403
    open_client.cookies.clear()
    assert open_client.put(JOB, json={"role": "Analyst"}).status_code in (401, 403)


def test_job_audit_has_field_names_only(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "job-audit@example.com")
    secret = "DistinctiveCompanyNameForAudit"
    ok(put_job(open_client, role="Data Analyst", company=secret))
    ok(open_client.delete(JOB, headers=csrf(open_client)))
    rows = h.sql("SELECT action, coalesce(after::text, '') FROM audit_logs "
                 "WHERE action LIKE 'phase4.job%' ORDER BY occurred_at")  # fmt: skip
    assert [a for a, _ in rows] == ["phase4.job_saved", "phase4.job_cleared"]
    assert all(secret not in after and "Data Analyst" not in after for _, after in rows)
    assert '"company"' in rows[0][1] and '"role"' in rows[0][1]


def test_students_cannot_see_each_others_job(open_client: TestClient, h: Harness) -> None:
    admit(open_client, h, "job-owner@example.com")
    ok(put_job(open_client, role="Machine Learning Engineer"))
    admit(open_client, h, "job-other@example.com")
    view = ok(open_client.get(P4))
    assert view["interview_job"] is None and module(view, "interview")["met"] is False


def test_job_keys_follow_the_stored_key_form() -> None:
    assert set(content.JOB_KEYS) == {"role", "company", "description", "details", "link"}
    assert all(k.startswith("iq.job.") for k in content.JOB_KEYS.values())
    assert not set(content.JOB_KEYS.values()) & set(content.ITEMS_BY_KEY)
