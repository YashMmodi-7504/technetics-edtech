"""Domain errors and RFC 7807 `application/problem+json` responses.

Clients switch on the stable `code` field. Unhandled errors return only a generic message
plus the request ID; stack traces are logged server-side, never returned.
"""

from collections.abc import Mapping
from http import HTTPStatus
from typing import Any

import structlog
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

PROBLEM_CONTENT_TYPE = "application/problem+json"

_STATUS_CODES: dict[int, str] = {
    400: "bad_request",
    401: "unauthenticated",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
    409: "conflict",
    413: "payload_too_large",
    415: "unsupported_media_type",
    422: "validation_error",
    429: "rate_limited",
    500: "internal_error",
    503: "service_unavailable",
}

logger = structlog.get_logger(__name__)


class AppError(Exception):
    """Base class for errors that map to a problem+json response."""

    status_code: int = 400
    code: str = "bad_request"
    title: str = "Bad request"

    def __init__(
        self,
        detail: str | None = None,
        *,
        code: str | None = None,
        status_code: int | None = None,
        errors: list[dict[str, Any]] | None = None,
    ) -> None:
        if code is not None:
            self.code = code
        if status_code is not None:
            self.status_code = status_code
        self.detail = detail or self.title
        self.errors = errors
        super().__init__(self.detail)


class NotFoundError(AppError):
    status_code, code, title = 404, "not_found", "Not found"


class ForbiddenError(AppError):
    status_code, code, title = 403, "forbidden", "Forbidden"


class UnauthenticatedError(AppError):
    status_code, code, title = 401, "unauthenticated", "Authentication required"


class ConflictError(AppError):
    status_code, code, title = 409, "conflict", "Conflict"


class ValidationFailedError(AppError):
    status_code, code, title = 422, "validation_error", "Validation failed"


def _request_id() -> str | None:
    value = structlog.contextvars.get_contextvars().get("request_id")
    return str(value) if value is not None else None


def problem_response(
    status_code: int,
    code: str,
    title: str,
    detail: str | None = None,
    errors: list[dict[str, Any]] | None = None,
    headers: Mapping[str, str] | None = None,
) -> JSONResponse:
    body: dict[str, Any] = {
        "type": f"https://errors.technetics.invalid/{code}",
        "title": title,
        "status": status_code,
        "code": code,
        "detail": detail or title,
        "request_id": _request_id(),
    }
    if errors:
        body["errors"] = errors
    return JSONResponse(
        body,
        status_code=status_code,
        media_type=PROBLEM_CONTENT_TYPE,
        headers=dict(headers) if headers else None,
    )


async def _app_error_handler(_request: Request, exc: Exception) -> JSONResponse:
    if not isinstance(exc, AppError):  # pragma: no cover - registration guarantees the type
        raise exc
    return problem_response(exc.status_code, exc.code, exc.title, exc.detail, exc.errors)


async def _validation_handler(_request: Request, exc: Exception) -> JSONResponse:
    if not isinstance(
        exc, RequestValidationError
    ):  # pragma: no cover - registration guarantees the type
        raise exc
    errors = [
        {
            # Skip the location prefix ("body", "query", ...) for readable field paths.
            "field": ".".join(str(p) for p in err.get("loc", ())[1:]) or None,
            "message": err.get("msg", "Invalid value"),
        }
        for err in exc.errors()
    ]
    return problem_response(422, "validation_error", "Validation failed", errors=errors)


async def _http_error_handler(_request: Request, exc: Exception) -> JSONResponse:
    if not isinstance(
        exc, StarletteHTTPException
    ):  # pragma: no cover - registration guarantees the type
        raise exc
    code = _STATUS_CODES.get(exc.status_code, "error")
    title = HTTPStatus(exc.status_code).phrase
    detail = exc.detail if isinstance(exc.detail, str) else title
    return problem_response(exc.status_code, code, title, detail, headers=exc.headers)


async def _unhandled_handler(_request: Request, exc: Exception) -> JSONResponse:
    logger.error("unhandled_exception", exc_info=exc)
    return problem_response(
        500, "internal_error", "Internal server error", "An unexpected error occurred."
    )


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AppError, _app_error_handler)
    app.add_exception_handler(RequestValidationError, _validation_handler)
    app.add_exception_handler(StarletteHTTPException, _http_error_handler)
    app.add_exception_handler(Exception, _unhandled_handler)
