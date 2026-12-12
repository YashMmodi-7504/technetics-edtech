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


def test_open_policy_is_refused_in_production() -> None:
    with pytest.raises(ValueError, match="PHASE_ACCESS_POLICY=open is not allowed in production"):
        Settings(  # type: ignore[call-arg]
            _env_file=None,
            environment=Environment.PRODUCTION,
            phase_access_policy="open",
            jwt_signing_keys={"k1": "x" * 64},
            jwt_active_kid="k1",
        )


def test_default_policy_is_sequential() -> None:
    assert Settings(_env_file=None).phase_access_policy == "sequential"  # type: ignore[call-arg]
