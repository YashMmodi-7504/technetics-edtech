"""PHASE_ACCESS_POLICY: which phases an admitted student may open. The policy reads phase status
and never changes it (doc phase-2-implementation-plan.md §3)."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.core.config import Environment, Settings
from app.main import create_app
from tests.api.conftest import Harness, complete_onboarding, csrf, login, register_student

pytestmark = pytest.mark.db
API = "/api/v1"


def admit(client: TestClient, h: Harness, email: str) -> str:
    register_student(client, h, email)
    student = login(client, email)
    complete_onboarding(client)
    _, admin_email = h.create_staff("admin", email=f"admin-{email}")
    mentor_id, _ = h.create_staff("mentor", email=f"mentor-{email}")
    login(client, admin_email)
    r = client.post(
        f"{API}/admin/students/{student['id']}/admission",
        headers=csrf(client),
        json={"decision": "admit", "mentor_id": str(mentor_id)},
    )
    assert r.status_code == 200, r.text
    login(client, email)
    return str(student["id"])


@pytest.fixture
def open_client(api_settings: Settings, clean_db: None) -> Iterator[TestClient]:
    settings = api_settings.model_copy(update={"phase_access_policy": "open"})
    with TestClient(create_app(settings), raise_server_exceptions=True) as c:
        yield c


def test_sequential_policy_opens_only_unlocked_phases(client: TestClient, h: Harness) -> None:
    admit(client, h, "seq@example.com")
    phases = client.get(f"{API}/student/phases").json()
    assert [p["status"] for p in phases] == ["in_progress", "locked", "locked", "locked"]
    assert [p["accessible"] for p in phases] == [True, False, False, False]
    assert {p["access_policy"] for p in phases} == {"sequential"}


def test_open_policy_opens_all_phases_without_changing_status(
    open_client: TestClient, h: Harness
) -> None:
    sid = admit(open_client, h, "open@example.com")
    phases = open_client.get(f"{API}/student/phases").json()
    assert [p["accessible"] for p in phases] == [True, True, True, True]
    assert {p["access_policy"] for p in phases} == {"open"}
    # Status, history and completion are untouched: Phases 2-4 are still locked in the engine.
    assert [p["status"] for p in phases] == ["in_progress", "locked", "locked", "locked"]
    rows = h.sql(
        "SELECT phase_number, status::text FROM student_phase_progress WHERE student_id = :s "
        "ORDER BY phase_number",
        {"s": sid},
    )
    assert [r[1] for r in rows] == ["in_progress", "locked", "locked", "locked"]
    unlocked = h.sql(
        "SELECT count(*) FROM phase_reviews r JOIN student_phase_progress p ON p.id = r.progress_id "
        "WHERE p.student_id = :s AND r.action = 'unlocked'",
        {"s": sid},
    )
    assert unlocked == [(1,)]  # only Phase 1, at admission


def test_students_without_admission_have_no_phase_access(
    open_client: TestClient, h: Harness
) -> None:
    register_student(open_client, h, "pending@example.com")
    login(open_client, "pending@example.com")
    assert open_client.get(f"{API}/student/phases").json() == []


@pytest.mark.parametrize("env", [Environment.LOCAL, Environment.TEST, Environment.STAGING])
def test_open_policy_is_allowed_outside_production(env: Environment) -> None:
    keys = {"jwt_signing_keys": {"k1": "x" * 64}, "jwt_active_kid": "k1"}
    s = Settings(_env_file=None, environment=env, phase_access_policy="open", **keys)  # type: ignore[call-arg, arg-type]
    assert s.phase_access_policy == "open"


def test_open_policy_is_refused_in_production_without_acknowledgement() -> None:
    with pytest.raises(ValueError, match="PHASE_ACCESS_ALLOW_OPEN_IN_PRODUCTION=true"):
        Settings(  # type: ignore[call-arg]
            _env_file=None,
            environment=Environment.PRODUCTION,
            phase_access_policy="open",
            jwt_signing_keys={"k1": "x" * 64},
            jwt_active_kid="k1",
        )


def test_default_policy_is_sequential() -> None:
    assert Settings(_env_file=None).phase_access_policy == "sequential"  # type: ignore[call-arg]


PHASE_OVERVIEWS = [f"{API}/student/phase-{n}" for n in (2, 3, 4)]


@pytest.mark.parametrize("path", [f"{API}/student/phases", *PHASE_OVERVIEWS])
def test_open_policy_still_requires_authentication(open_client: TestClient, path: str) -> None:
    assert open_client.get(path).status_code == 401


@pytest.mark.parametrize("path", PHASE_OVERVIEWS)
def test_open_policy_does_not_give_staff_student_access(
    open_client: TestClient, h: Harness, path: str
) -> None:
    _, admin_email = h.create_staff("admin", email="staff-only@example.com")
    login(open_client, admin_email)
    assert open_client.get(path).status_code == 403


@pytest.mark.parametrize("path", PHASE_OVERVIEWS)
def test_sequential_policy_refuses_locked_phases_by_direct_url(
    client: TestClient, h: Harness, path: str
) -> None:
    admit(client, h, "direct-seq@example.com")
    r = client.get(path)
    assert r.status_code == 403 and r.json()["code"] == "phase_not_accessible"


def test_open_policy_opens_every_phase_by_direct_url_without_progress(
    open_client: TestClient, h: Harness
) -> None:
    sid = admit(open_client, h, "direct-open@example.com")
    review_sql = (
        "SELECT r.action::text, p.phase_number FROM phase_reviews r JOIN student_phase_progress p "
        "ON p.id = r.progress_id WHERE p.student_id = :s ORDER BY r.created_at, p.phase_number"
    )
    reviews_before = h.sql(review_sql, {"s": sid})
    for path in PHASE_OVERVIEWS:
        r = open_client.get(path)
        assert r.status_code == 200, (path, r.text)
        assert r.json()["access_policy"] == "open"
    # Opening phases is not progress: nothing completed, approved or re-admitted.
    rows = h.sql(
        "SELECT status::text, completed_at FROM student_phase_progress WHERE student_id = :s "
        "ORDER BY phase_number",
        {"s": sid},
    )
    assert [r[0] for r in rows] == ["in_progress", "locked", "locked", "locked"]
    assert all(r[1] is None for r in rows)
    assert h.sql("SELECT status::text FROM enrolments WHERE student_id = :s", {"s": sid}) == [
        ("admitted",)
    ]
    # No review history (unlock, completion, approval) was written by opening the phases.
    assert h.sql(review_sql, {"s": sid}) == reviews_before


def test_students_cannot_choose_the_access_policy(client: TestClient, h: Harness) -> None:
    admit(client, h, "no-override@example.com")
    sneaky = {"X-Phase-Access-Policy": "open"}
    phases = client.get(
        f"{API}/student/phases",
        params={"access_policy": "open", "policy": "all_open"},
        headers=sneaky,
    ).json()
    assert [p["accessible"] for p in phases] == [True, False, False, False]
    assert {p["access_policy"] for p in phases} == {"sequential"}
    client.cookies.set("phase_access_policy", "open")
    r = client.get(f"{API}/student/phase-2", params={"access_policy": "open"}, headers=sneaky)
    assert r.status_code == 403 and r.json()["code"] == "phase_not_accessible"
