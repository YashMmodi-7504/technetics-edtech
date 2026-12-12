"""Background worker: `python -m app.workers.runner` (from backend/).

Claims jobs with SKIP LOCKED, runs each handler in its own transaction, retries transient
failures with exponential backoff, dead-letters after max attempts, and recovers jobs whose
lease expired (crashed worker).
"""

import asyncio
import contextlib
import os
import signal
import socket
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Any

import structlog
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.core.logging import configure_logging
from app.db.session import create_engine, create_sessionmaker
from app.integrations.email import EmailSender, build_email_sender
from app.models import BackgroundJob
from app.models.enums import JobStatus
from app.services.jobs import CLAIM_SQL, LEASE_SECONDS, RECLAIM_SQL, next_run_after
from app.workers import email_jobs

logger = structlog.get_logger("worker")
Handler = Callable[[AsyncSession, uuid.UUID, dict[str, Any]], Awaitable[None]]


def build_handlers(sender: EmailSender, settings: Settings) -> dict[str, Handler]:
    async def send_email(session: AsyncSession, job_id: uuid.UUID, payload: dict[str, Any]) -> None:
        await email_jobs.handle(session, sender, settings, job_id, payload)

    return {"send_email": send_email}


async def run_once(
    factory: async_sessionmaker[AsyncSession],
    handlers: dict[str, Handler],
    *,
    worker_id: str = "worker",
    batch: int = 10,
) -> int:
    """Process up to `batch` due jobs. Returns the number processed."""
    async with factory() as session, session.begin():
        await session.execute(RECLAIM_SQL)
        claimed = (
            await session.execute(
                CLAIM_SQL, {"batch": batch, "worker": worker_id, "lease": LEASE_SECONDS}
            )
        ).all()

    for job_id, kind, payload, attempts, max_attempts in claimed:
        log = logger.bind(job_id=str(job_id), kind=kind, attempt=attempts)
        handler = handlers.get(kind)
        try:
            if handler is None:
                raise email_jobs.PermanentJobError(f"no handler for {kind}")
            async with factory() as session, session.begin():
                await handler(session, job_id, payload)
                await session.execute(
                    update(BackgroundJob)
                    .where(BackgroundJob.id == job_id)
                    .values(
                        status=JobStatus.SUCCEEDED,
                        finished_at=datetime.now(UTC),
                        lease_expires_at=None,
                        locked_by=None,
                    )
                )
            log.info("job_succeeded")
        except Exception as exc:
            permanent = isinstance(exc, email_jobs.PermanentJobError)
            exhausted = attempts >= max_attempts
            status = JobStatus.DEAD if (permanent or exhausted) else JobStatus.QUEUED
            async with factory() as session, session.begin():
                await session.execute(
                    update(BackgroundJob)
                    .where(BackgroundJob.id == job_id)
                    .values(
                        status=status,
                        last_error=str(exc)[:2000],
                        last_error_class="permanent" if permanent else type(exc).__name__[:40],
                        run_after=next_run_after(attempts),
                        lease_expires_at=None,
                        locked_by=None,
                        finished_at=datetime.now(UTC) if status is JobStatus.DEAD else None,
                    )
                )
            log.warning(
                "job_failed", error_class=type(exc).__name__, retry=status is JobStatus.QUEUED
            )
    return len(claimed)


async def main() -> None:
    settings = get_settings()
    configure_logging(settings.log_level, settings.log_json)
    engine = create_engine(settings)
    factory = create_sessionmaker(engine)
    handlers = build_handlers(build_email_sender(settings), settings)
    worker_id = f"{socket.gethostname()}-{os.getpid()}"
    stop = asyncio.Event()
    for sig in (signal.SIGINT, signal.SIGTERM):
        # Windows has no add_signal_handler; Ctrl+C raises KeyboardInterrupt there instead.
        with contextlib.suppress(NotImplementedError):
            asyncio.get_running_loop().add_signal_handler(sig, stop.set)
    logger.info("worker_started", worker_id=worker_id)
    try:
        while not stop.is_set():
            processed = await run_once(factory, handlers, worker_id=worker_id)
            if processed == 0:
                with contextlib.suppress(TimeoutError):
                    await asyncio.wait_for(stop.wait(), timeout=2)
    finally:
        await engine.dispose()
        logger.info("worker_stopped")


if __name__ == "__main__":
    asyncio.run(main())
