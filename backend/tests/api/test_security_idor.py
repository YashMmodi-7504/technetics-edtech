"""Cross-student access sweep (IDOR).

Student A builds a complete journey (Phases 1-4, notifications, sessions) through the real API.
Student B, admitted and with every phase open (access policy "open", so phase gates cannot hide a
missing ownership check), then calls EVERY student/me/notifications route that takes an object ID,
with A's real IDs and a request body that would otherwise be valid. Every call must be refused
(404 or 403), and A's rows must be byte-for-byte unchanged afterwards.

Routes are discovered from the OpenAPI schema, so a new ID-taking route is swept automatically;
an ID parameter this test cannot fill fails the test instead of being skipped silently.
All data is synthetic test data.
"""

import re
from collections.abc import Iterator
from datetime import date
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from tests.api.conftest import Harness, csrf, login
from tests.api.test_job_ready import job_ready
from tests.api.test_phase1_core import _admit

pytestmark = pytest.mark.db
API = "/api/v1"
TODAY = date.today().isoformat()

# Tables holding a student's own data, fingerprinted before and after the sweep.
OWNED_TABLES = (
    "phase1_student_roles", "phase1_pdf_submissions", "phase1_role_listings",
    "phase2_projects", "phase2_milestones", "phase2_tasks", "phase2_task_completions",
    "phase2_evidence", "phase3_repositories", "phase4_responses", "phase4_project_stories",
    "phase4_practice_sessions", "phase4_self_assessments", "student_phase_progress",
)  # fmt: skip
# Shared reference catalogue (not owned by any student): readable by every student.
SHARED_ID_ROUTES = re.compile(r"^/api/v1/student/roles/\{role_id\}")
# Non-ID path parameters (scoped to the caller's own enrolment by construction).
KEY_PARAMS = {
    "cadence": "daily", "period": TODAY, "category": "sql", "slot": "1", "step_key": "x",
    "item_key": "intro.30s", "kind": "final", "check_key": "x", "phase_number": "1",
}  # fmt: skip


@pytest.fixture
def open_client(api_settings: Settings, clean_db: None) -> Iterator[TestClient]:
    settings = api_settings.model_copy(update={"phase_access_policy": "open"})
    with TestClient(create_app(settings), raise_server_exceptions=True) as c:
        yield c


def _fingerprint(h: Harness, sid: str) -> dict[str, str]:
    out = {}
    for t in OWNED_TABLES:
        row = h.sql(
            f"SELECT count(*), coalesce(md5(string_agg(r::text, '|' ORDER BY r::text)), '') "  # noqa: S608
            f"FROM {t} r WHERE r.student_id = :s",
            {"s": sid},
        )[0]
        out[t] = f"{row[0]}:{row[1]}"
    out["notifications"] = str(
        h.sql(
            "SELECT count(*), count(read_at), coalesce(md5(string_agg(id::text, ',' ORDER BY id)), '') "
            "FROM notifications WHERE user_id = :s",
            {"s": sid},
        )[0]
    )
    out["auth_sessions"] = str(
        h.sql(
            "SELECT count(*), count(revoked_at) FROM auth_sessions WHERE user_id = :s", {"s": sid}
        )[0]
    )
    return out


def _owner_ids(h: Harness, sid: str) -> dict[str, list[str]]:
    one = lambda q: [str(r[0]) for r in h.sql(q, {"s": sid})]  # noqa: E731
    return {
        "project_id": one("SELECT id FROM phase2_projects WHERE student_id = :s"),
        "milestone_id": one("SELECT id FROM phase2_milestones WHERE student_id = :s"),
        "task_id": one("SELECT id FROM phase2_tasks WHERE student_id = :s"),
        "evidence_id": one("SELECT id FROM phase2_evidence WHERE student_id = :s"),
        "submission_id": one("SELECT id FROM phase1_pdf_submissions WHERE student_id = :s"),
        "role_id": one("SELECT id FROM phase1_student_roles WHERE student_id = :s"),
        "practice_session_id": one("SELECT id FROM phase4_practice_sessions WHERE student_id = :s"),
        "notification_id": one("SELECT id FROM notifications WHERE user_id = :s"),
        "auth_session_id": one("SELECT id FROM auth_sessions WHERE user_id = :s"),
        "item_id": one(
            "SELECT i.id FROM roadmap_items i JOIN roadmaps r ON r.id = i.roadmap_id "
            "WHERE r.student_id = :s"
        ),
    }


def _body(method: str, path: str) -> dict[str, Any]:
    """A request body that would be valid for the owner, so 422 cannot mask a missing check."""
    if path.endswith("/history"):
        return {"params": {"cadence": "daily", "from": TODAY, "to": TODAY}}
    if method in ("GET", "DELETE"):
        return {}
    if method == "PATCH" and "/milestones/" not in path:
        return {"json": {"title": "[TEST] intruder"}}  # project, task and evidence edits
    if path.endswith("/milestones"):
        return {"json": {"title": "[TEST] intruder milestone"}}
    if path.endswith("/tasks"):
        return {"json": {"cadence": "daily", "title": "[TEST] intruder task"}}
    if path.endswith("/evidence") and method == "POST":
        return {"files": {"files": ("x.txt", b"[TEST] intruder evidence\n", "text/plain")},
                "data": {"kind": "other"}}  # fmt: skip
    if "/completions/" in path or path.endswith(("/archive", "/restore", "/read")):
        return {"json": {}}
    return {"json": {"title": "[TEST] intruder", "completed": True}}


def _param_value(path: str, name: str, ids: dict[str, list[str]]) -> str | None:
    if name == "session_id":
        key = "auth_session_id" if path.startswith(f"{API}/me/") else "practice_session_id"
    elif name == "role_id":
        key = "role_id"
    else:
        key = name
    values = ids.get(key)
    return values[0] if values else None


def test_a_student_cannot_reach_another_students_objects(
    open_client: TestClient, h: Harness
) -> None:
    owner_sid = job_ready(open_client, h, "idor-owner@example.com")
    ids = _owner_ids(h, owner_sid)
    for key in ("project_id", "milestone_id", "task_id", "evidence_id", "submission_id",
                "role_id", "practice_session_id", "notification_id", "auth_session_id"):  # fmt: skip
        assert ids[key], f"the owner journey produced no {key}"
    before = _fingerprint(h, owner_sid)

    _admit(open_client, h, "idor-intruder@example.com")  # signs in as the intruder
    schema = open_client.app.openapi()  # type: ignore[attr-defined]
    swept, failures, unfillable = 0, [], []
    for path, ops in sorted(schema["paths"].items()):
        if not path.startswith((f"{API}/student/", f"{API}/me/", f"{API}/notifications/")):
            continue
        params = re.findall(r"\{([a-z_]+)\}", path)
        id_params = [p for p in params if p not in KEY_PARAMS]
        if not id_params or SHARED_ID_ROUTES.match(path):
            continue
        filled = path
        for p in params:
            value = KEY_PARAMS.get(p) or _param_value(path, p, ids)
            if value is None:
                unfillable.append((path, p))
                break
            filled = filled.replace("{" + p + "}", value)
        else:
            for method in ops:
                if method not in ("get", "post", "put", "patch", "delete"):
                    continue
                m = method.upper()
                r = open_client.request(m, filled, headers=csrf(open_client), **_body(m, path))
                swept += 1
                if r.status_code not in (403, 404):
                    failures.append((m, path, r.status_code, r.text[:160]))
    # Roadmap items exist only in the legacy Phase 1 flow; every other ID must be fillable.
    assert [u for u in unfillable if u[1] != "item_id"] == [], unfillable
    assert swept >= 29, f"only {swept} requests swept"  # every ID-taking student route
    assert failures == [], failures
    # Nothing of the owner's changed: no row added, edited, deleted, read or revoked.
    assert _fingerprint(h, owner_sid) == before

    # The owner still has full read access to their own work.
    login(open_client, "idor-owner@example.com")
    project = ids["project_id"][0]
    assert open_client.get(f"{API}/student/phase-2/projects/{project}").status_code == 200
    assert (
        open_client.get(f"{API}/student/phase-2/evidence/{ids['evidence_id'][0]}/file").status_code
        == 200
    )
