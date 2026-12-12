"""Generated authorization matrix: every registered route x every role.

Rules (doc 02 §6.2a): /student/* only students, /mentor/* only mentors, /staff/* mentors and
admins, /admin/* admins and super admins. Anonymous callers get 401 on every non-public
route. A route that is not covered by these namespaces must be listed as PUBLIC or SHARED,
otherwise this test fails — so a new endpoint cannot ship without an explicit access rule.
"""

import re
import uuid

import pytest
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from tests.api.conftest import Harness, csrf, login

pytestmark = pytest.mark.db

PUBLIC_PREFIXES = ("/api/v1/health", "/api/v1/auth/")
# Authenticated, role-agnostic endpoints (any signed-in user; resource scoped to self).
SHARED_PREFIXES = ("/api/v1/me", "/api/v1/reference", "/api/v1/notifications")
SHARED_AUTH_ROUTES = {
    "/api/v1/auth/logout",
    "/api/v1/auth/logout-all",
    "/api/v1/auth/change-password",
}
NAMESPACE_ROLES = {
    "/api/v1/student/": {"student"},
    "/api/v1/mentor/": {"mentor"},
    "/api/v1/staff/": {"mentor", "admin", "super_admin"},
    "/api/v1/admin/": {"admin", "super_admin"},
}
ROLES = ("student", "mentor", "admin", "super_admin")


# Every API route is in the OpenAPI schema (none is excluded). Newer FastAPI versions wrap
# included routers lazily, so `app.routes` no longer lists APIRoute objects directly; reading the
# schema keeps this matrix independent of that detail. MIN_ROUTES stops the matrix from ever
# passing vacuously again (it silently covered zero routes after the FastAPI upgrade).
MIN_ROUTES = 130
HTTP_METHODS = {"get", "post", "put", "patch", "delete"}


def _routes(client: TestClient) -> list[tuple[str, str]]:
    schema = client.app.openapi()  # type: ignore[attr-defined]
    out = [
        (method.upper(), path)
        for path, ops in schema["paths"].items()
        if path.startswith("/api/v1")
        for method in ops
        if method in HTTP_METHODS
    ]
    assert len(out) >= MIN_ROUTES, f"route discovery found only {len(out)} routes"
    return sorted(out)


def test_route_discovery_matches_the_application(client: TestClient) -> None:
    """The schema-based list must equal the routes FastAPI actually serves."""
    served: set[tuple[str, str]] = set()

    def walk(routes: list[object]) -> None:
        for r in routes:
            if isinstance(r, APIRoute):
                served.update((m, r.path) for m in r.methods - {"HEAD", "OPTIONS"})
            inner = getattr(r, "original_router", None)
            if inner is not None:
                prefix = getattr(getattr(r, "include_context", None), "prefix", "") or ""
                for sub in inner.routes:
                    if isinstance(sub, APIRoute):
                        served.update(
                            (m, prefix + sub.path) for m in sub.methods - {"HEAD", "OPTIONS"}
                        )
                walk([x for x in inner.routes if not isinstance(x, APIRoute)])

    walk(list(client.app.routes))  # type: ignore[attr-defined]
    served = {(m, p) for m, p in served if p.startswith("/api/v1")}
    assert served, "could not enumerate served routes"
    assert served == set(_routes(client))


def _fill(path: str) -> str:
    return re.sub(r"\{[^}]+\}", lambda m: "1" if m.group(0) == "{n}" else str(uuid.uuid4()), path)


def _namespace(path: str) -> str | None:
    return next((ns for ns in NAMESPACE_ROLES if path.startswith(ns)), None)


def test_every_route_has_an_access_rule(client: TestClient) -> None:
    unclassified = [
        (m, p) for m, p in _routes(client)
        if _namespace(p) is None and not p.startswith(PUBLIC_PREFIXES + SHARED_PREFIXES)
    ]  # fmt: skip
    assert unclassified == [], f"routes without an access rule: {unclassified}"


def test_anonymous_is_rejected_everywhere_except_public(client: TestClient) -> None:
    failures = []
    for method, path in _routes(client):
        public = path.startswith(PUBLIC_PREFIXES) and path not in SHARED_AUTH_ROUTES
        if public:
            continue
        r = client.request(method, _fill(path), json={})
        if r.status_code != 401:
            failures.append((method, path, r.status_code))
    assert failures == []


def test_role_namespaces_are_enforced_for_every_route(client: TestClient, h: Harness) -> None:
    users = {role: h.create_staff(role)[1] for role in ("mentor", "admin", "super_admin")}
    # A real student account (needs a profile).
    sid, semail = h.create_staff("student")
    h.sql(
        "INSERT INTO student_profiles (user_id, date_of_birth) VALUES (:id, '2000-01-01')",
        {"id": sid},
    )
    users["student"] = semail

    failures = []
    for role in ROLES:
        login(client, users[role])
        for method, path in _routes(client):
            ns = _namespace(path)
            if ns is None or role in NAMESPACE_ROLES[ns]:
                continue
            r = client.request(method, _fill(path), json={}, headers=csrf(client))
            if r.status_code != 403:
                failures.append((role, method, path, r.status_code))
    assert failures == [], failures
