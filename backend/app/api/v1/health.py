"""Liveness and readiness probes (public; return status only, never internal details)."""

from collections.abc import Awaitable, Callable

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

router = APIRouter(prefix="/health", tags=["health"])

# A readiness check returns True when its dependency is usable. Registered at startup
# (e.g. the database check is added when the DB layer is configured).
ReadinessCheck = Callable[[], Awaitable[bool]]


class HealthOut(BaseModel):
    status: str


@router.get("/live", response_model=HealthOut, summary="Liveness probe")
async def live() -> HealthOut:
    """The process is running and able to serve requests."""
    return HealthOut(status="ok")


@router.get(
    "/ready",
    response_model=HealthOut,
    summary="Readiness probe",
    responses={503: {"model": HealthOut, "description": "A dependency is unavailable"}},
)
async def ready(request: Request) -> HealthOut | JSONResponse:
    """All registered dependencies (e.g. the database) are reachable."""
    checks: dict[str, ReadinessCheck] = getattr(request.app.state, "readiness_checks", {})
    for check in checks.values():
        try:
            ok = await check()
        except Exception:
            ok = False
        if not ok:
            return JSONResponse({"status": "unavailable"}, status_code=503)
    return HealthOut(status="ok")
