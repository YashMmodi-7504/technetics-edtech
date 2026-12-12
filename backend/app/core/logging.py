"""Structured JSON logging with PII and secret redaction.

Every log line carries the request ID (bound by the request-ID middleware via contextvars).
Sensitive keys are redacted recursively before rendering, wherever they appear in the event.
"""

import logging
import re
import sys
from collections.abc import Mapping
from typing import Any

import structlog

REDACTED = "[REDACTED]"

# Keys whose values must never appear in logs (matched case-insensitively, by substring).
SENSITIVE_KEY_PARTS: tuple[str, ...] = (
    "password",
    "token",
    "secret",
    "authorization",
    "cookie",
    "email",
    "mobile",
    "phone",
    "date_of_birth",
    "dob",
    "api_key",
)


def _is_sensitive(key: str) -> bool:
    lowered = key.lower()
    return any(part in lowered for part in SENSITIVE_KEY_PARTS)


def _redact(value: Any) -> Any:
    if isinstance(value, Mapping):
        return {
            k: (REDACTED if isinstance(k, str) and _is_sensitive(k) else _redact(v))
            for k, v in value.items()
        }
    if isinstance(value, list | tuple):
        return type(value)(_redact(v) for v in value)
    return value


# One-time tokens travel in a few URL paths (emailed links) and could appear in query strings.
# Access logs must never contain them: these patterns replace the secret part of a URL.
_TOKEN_PATH = re.compile(r"(/auth/(?:guardian-consents|invitations)/)[^/?#\s\"']+", re.IGNORECASE)
_SECRET_QUERY = re.compile(
    r"([?&](?:token|code|key|secret|password|signature|sig)=)[^&#\s\"']*", re.IGNORECASE
)


def redact_url(text: str) -> str:
    """Remove one-time tokens from a request path or full URL (path segments and query)."""
    keep_prefix = lambda m: m.group(1) + REDACTED  # noqa: E731
    return _SECRET_QUERY.sub(keep_prefix, _TOKEN_PATH.sub(keep_prefix, text))


class _AccessLogRedactor(logging.Filter):
    """uvicorn's own access log prints the raw path and query string: redact them too."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.args, tuple):
            record.args = tuple(redact_url(a) if isinstance(a, str) else a for a in record.args)
        elif isinstance(record.msg, str):
            record.msg = redact_url(record.msg)
        return True


def install_access_log_redaction() -> None:
    access = logging.getLogger("uvicorn.access")
    if not any(isinstance(f, _AccessLogRedactor) for f in access.filters):
        access.addFilter(_AccessLogRedactor())


def redact_sensitive(
    _logger: Any, _method: str, event_dict: structlog.typing.EventDict
) -> structlog.typing.EventDict:
    """structlog processor: replace values of sensitive keys with a marker."""
    return _redact(event_dict)  # type: ignore[no-any-return]


def configure_logging(level: str = "INFO", json_output: bool = True) -> None:
    renderer: structlog.typing.Processor = (
        structlog.processors.JSONRenderer() if json_output else structlog.dev.ConsoleRenderer()
    )
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso", utc=True),
            redact_sensitive,
            structlog.processors.format_exc_info,
            renderer,
        ],
        wrapper_class=structlog.make_filtering_bound_logger(
            logging.getLevelNamesMapping().get(level.upper(), logging.INFO)
        ),
        logger_factory=structlog.PrintLoggerFactory(file=sys.stdout),
        cache_logger_on_first_use=False,
    )
    install_access_log_redaction()


def get_logger(name: str | None = None) -> structlog.typing.FilteringBoundLogger:
    return structlog.get_logger(name)  # type: ignore[no-any-return]
