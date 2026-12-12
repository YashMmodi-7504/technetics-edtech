"""Read access to system_settings (bounded, audited configuration)."""

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import SystemSetting


async def get_value(session: AsyncSession, key: str, default: Any = None) -> Any:
    value = (
        await session.execute(select(SystemSetting.value).where(SystemSetting.key == key))
    ).scalar_one_or_none()
    return default if value is None else value
