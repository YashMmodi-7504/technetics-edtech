"""Provider-independent AI layer: availability and budget gate (doc 02 §7.5, decision 3).

Business code asks `ai_availability()` before any AI task. AI is used ONLY when all hold:
  1. a provider adapter is configured (API key present in server-side settings),
  2. Technetics has set `ai.monthly_budget_usd` (NULL = AI disabled, no spending),
  3. this month's recorded spend (ai_generations.cost_usd) is below that limit,
  4. for minors, the guardian granted the `ai_processing` scope (checked by the caller).
Otherwise callers use the labelled rule-based engines. Keys never leave the backend.

Provider adapters (Anthropic first; Gemini/OpenAI later) implement `AIProvider`. The Anthropic
adapter is activated when a key and budget are supplied (blocker B1 in doc 15).
"""

from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any, Protocol

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.models import AIGeneration
from app.services import settings_store


@dataclass(frozen=True, slots=True)
class AIRequest:
    task: str
    system: str
    prompt: str
    output_schema: dict[str, Any]
    max_output_tokens: int = 4000


@dataclass(frozen=True, slots=True)
class AIResult:
    parsed: dict[str, Any]
    provider: str
    model: str
    input_tokens: int
    output_tokens: int
    cost_usd: Decimal
    finish_reason: str


class AIProvider(Protocol):
    name: str

    async def generate(self, request: AIRequest) -> AIResult: ...


@dataclass(frozen=True, slots=True)
class Availability:
    available: bool
    reason: str
    provider: AIProvider | None = None


def _configured_provider(settings: Settings) -> AIProvider | None:
    if settings.anthropic_api_key is None:
        return None
    # Adapter wiring happens when Technetics supplies the key (doc 15 blocker B1).
    return None


async def month_spend(session: AsyncSession) -> Decimal:
    start = datetime.now(UTC).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    total = await session.scalar(
        select(func.coalesce(func.sum(AIGeneration.cost_usd), 0)).where(
            AIGeneration.created_at >= start
        )
    )
    return Decimal(str(total or 0))


async def ai_availability(session: AsyncSession, settings: Settings) -> Availability:
    provider = _configured_provider(settings)
    if provider is None:
        return Availability(False, "AI provider not configured")
    budget = await settings_store.get_value(session, "ai.monthly_budget_usd")
    if budget is None:
        return Availability(False, "No AI spending limit configured")
    if await month_spend(session) >= Decimal(str(budget)):
        return Availability(False, "Monthly AI spending limit reached")
    return Availability(True, "available", provider)
