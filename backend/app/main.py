"""Application factory."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

import app.services.evaluators  # noqa: F401  (registers phase requirement evaluators)
from app.api.v1 import (
    admin_people,
    auth,
    health,
    me,
    mentor_staff,
    notifications,
    phase1,
    phase1_core,
    phase2,
    phase3,
    phase4,
    phases_api,
    student_account,
)
from app.core.config import Environment, Settings, get_settings
from app.core.errors import register_error_handlers
from app.core.logging import configure_logging, get_logger
from app.db.session import create_engine, create_sessionmaker, database_readiness_check
from app.middleware.request_context import RequestContextMiddleware, SecurityHeadersMiddleware


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level, settings.log_json)
    # The phase access policy in effect, so a deployment can be checked from its start-up log.
    get_logger(__name__).info(
        "phase_access_policy",
        policy=settings.phase_access_policy,
        environment=settings.environment.value,
    )

    # The database is optional at construction time so unit tests can build the app without
    # one; when configured, readiness reports its health and the pool is closed on shutdown.
    engine = create_engine(settings) if settings.db_app_password is not None else None

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        try:
            yield
        finally:
            if engine is not None:
                await engine.dispose()

    docs_enabled = settings.environment != Environment.PRODUCTION
    app = FastAPI(
        lifespan=lifespan,
        title=settings.app_name,
        version="0.1.0",
        openapi_url=f"{settings.api_prefix}/openapi.json",
        docs_url=f"{settings.api_prefix}/docs" if docs_enabled else None,
        redoc_url=None,
    )
    app.state.settings = settings
    app.state.readiness_checks = {}
    app.state.db_engine = engine
    app.state.db_sessionmaker = create_sessionmaker(engine) if engine is not None else None
    if engine is not None:
        app.state.readiness_checks["database"] = database_readiness_check(engine)

    register_error_handlers(app)

    # Middleware order: the last added runs first (outermost).
    app.add_middleware(
        SecurityHeadersMiddleware,
        enable_hsts=settings.environment not in (Environment.LOCAL, Environment.TEST),
    )
    app.add_middleware(RequestContextMiddleware)

    for router in (
        health.router,
        auth.router,
        me.router,
        student_account.reference_router,
        student_account.router,
        mentor_staff.mentor_router,
        mentor_staff.staff_router,
        notifications.router,
        admin_people.router,
        phases_api.student_router,
        phases_api.mentor_router,
        phases_api.staff_router,
        phase1_core.student_router,
        phase1_core.staff_router,
        phase2.student_router,
        phase2.staff_router,
        phase3.student_router,
        phase3.staff_router,
        phase4.student_router,
        phase4.staff_router,
        phase1.student_router,
        phase1.staff_router,
        phase1.admin_router,
    ):
        app.include_router(router, prefix=settings.api_prefix)
    return app
