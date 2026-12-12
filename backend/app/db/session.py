"""Runtime database access (technetics_app role only) and the phase-engine transaction flag."""

import os
from collections.abc import AsyncIterator, Awaitable, Callable

from sqlalchemy import text
from sqlalchemy.engine import URL
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import Settings


def _ignore_tls_keylog() -> None:
    """Stop asyncpg writing TLS session keys to `SSLKEYLOGFILE` (it reads the variable on every
    new connection). A server must never export its session keys, and some antivirus products
    (e.g. AVG) set the variable to a device path that later stops accepting writes; every new
    database connection then fails with PermissionError until the process restarts."""
    os.environ.pop("SSLKEYLOGFILE", None)


def create_engine(settings: Settings, url: URL | None = None) -> AsyncEngine:
    """Engine for the application runtime. Uses the least-privilege app role, never the
    migrator or superuser."""
    _ignore_tls_keylog()
    return create_async_engine(
        url or settings.app_database_url(),
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_pool_size,
        pool_pre_ping=True,
        pool_recycle=1800,
        connect_args={"timeout": 10},
    )


def create_sessionmaker(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False, autoflush=False)


async def session_scope(
    factory: async_sessionmaker[AsyncSession],
) -> AsyncIterator[AsyncSession]:
    """Unit of work: commit on success, roll back on any error."""
    async with factory() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


async def enable_phase_engine(session: AsyncSession) -> None:
    """Allow phase-status changes for the CURRENT transaction only.

    The database trigger `app_guard_phase_status` rejects any insert or status change on
    student_phase_progress unless this flag is set. Only PhaseService may call this.
    `set_config(..., is_local => true)` scopes it to the transaction, so it cannot leak.
    """
    await session.execute(text("SELECT set_config('app.phase_engine', 'on', true)"))


def database_readiness_check(engine: AsyncEngine) -> Callable[[], Awaitable[bool]]:
    async def check() -> bool:
        async with engine.connect() as conn:
            return (await conn.execute(text("SELECT 1"))).scalar() == 1

    return check
