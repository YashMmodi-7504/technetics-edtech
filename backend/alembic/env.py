"""Alembic environment.

- Always connects as the schema-owning migrator role (never the app role, never superuser).
- Target database: `-x db=test` selects the test database; otherwise the configured database.
  Tests may pass an explicit URL via `config.attributes["database_url"]`.
- Runs each migration in its own transaction (Postgres supports transactional DDL), so a
  failing migration leaves the schema unchanged.
"""

import asyncio
from logging.config import fileConfig

from sqlalchemy import pool
from sqlalchemy.engine import URL, Connection
from sqlalchemy.ext.asyncio import create_async_engine

import app.models  # noqa: F401  (registers all tables on Base.metadata)
from alembic import context
from app.core.config import Settings
from app.db.base import Base

config = context.config
if config.config_file_name is not None and config.attributes.get("configure_logger", True):
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = Base.metadata


def _database_url() -> URL:
    explicit = config.attributes.get("database_url")
    if explicit is not None:
        return explicit  # type: ignore[no-any-return]
    settings = Settings()
    x_args = context.get_x_argument(as_dictionary=True)
    database = settings.db_test_name if x_args.get("db") == "test" else settings.db_name
    return settings.migrator_database_url(database)


def run_migrations_offline() -> None:
    """Render SQL without connecting (`alembic upgrade head --sql`). Password is not embedded."""
    url = _database_url().set(password=None)
    context.configure(
        url=url.render_as_string(hide_password=True),
        target_metadata=target_metadata,
        literal_binds=True,
        transaction_per_migration=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def _run_sync(connection: Connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        transaction_per_migration=True,
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


async def run_migrations_online() -> None:
    engine = create_async_engine(_database_url(), poolclass=pool.NullPool)
    try:
        async with engine.connect() as connection:
            await connection.run_sync(_run_sync)
    finally:
        await engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    asyncio.run(run_migrations_online())
