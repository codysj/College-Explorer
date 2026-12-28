from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from sqlalchemy.exc import DBAPIError, OperationalError
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.status import (
    HTTP_422_UNPROCESSABLE_CONTENT,
    HTTP_500_INTERNAL_SERVER_ERROR,
    HTTP_503_SERVICE_UNAVAILABLE,
)

from core.logging import get_logger
from schemas.errors import ErrorDetail, ErrorResponse

logger = get_logger(__name__)


def _error_response(
    status_code: int, code: str, message: str, headers: dict[str, str] | None = None
) -> JSONResponse:
    body = ErrorResponse(error=ErrorDetail(code=code, message=message))
    return JSONResponse(status_code=status_code, content=body.model_dump(), headers=headers)


async def http_exception_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    logger.info(
        "http_exception",
        extra={"path": request.url.path, "status_code": exc.status_code},
    )
    return _error_response(
        status_code=exc.status_code,
        code=f"http_{exc.status_code}",
        message=str(exc.detail),
        headers=getattr(exc, "headers", None),
    )


async def validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    errors = exc.errors()
    # Field and rule only. The rejected values are a student's income, scores, or saved list.
    logger.info(
        "validation_exception",
        extra={"path": request.url.path, "errors": [{"loc": e["loc"], "type": e["type"]} for e in errors]},
    )
    first = errors[0]
    where = ".".join(str(part) for part in first["loc"] if part not in ("body", "query", "header", "path"))
    return _error_response(
        status_code=HTTP_422_UNPROCESSABLE_CONTENT,
        code="validation_error",
        message=f"{where}: {first['msg']}" if where else first["msg"],
    )


async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    where = {"path": request.url.path, "request_id": getattr(request.state, "request_id", None)}
    if isinstance(exc, DBAPIError):
        # Postgres quotes the failing row in its message, and that row can be a student's list.
        logger.error("database_error", extra={
            **where, "error": type(exc.orig).__name__, "sqlstate": getattr(exc.orig, "sqlstate", None),
        })
    elif isinstance(exc, ValidationError):
        # Pydantic quotes the rejected value, which can be what a student typed. The title is a class name.
        logger.error("invalid_response", extra={**where, "error": type(exc).__name__, "model": exc.title})
    else:
        logger.exception("unhandled_exception", extra=where)
    return _error_response(
        status_code=HTTP_500_INTERNAL_SERVER_ERROR,
        code="internal_server_error",
        message="An unexpected error occurred.",
    )


async def database_unavailable_handler(request: Request, exc: OperationalError) -> JSONResponse:
    """Search keeps working from memory while the database is away; only sync and counting stop."""
    logger.error("database_unavailable", extra={"path": request.url.path, "error": type(exc.orig).__name__})
    return _error_response(HTTP_503_SERVICE_UNAVAILABLE, "http_503", "The database is unavailable. Try again shortly.")


def register_exception_handlers(app: FastAPI) -> None:
    # A pydantic ValidationError raised after request parsing is a server bug (a bad row
    # or a stale cached shape), not bad client input, so it falls through to the 500
    # handler. Client input errors arrive as RequestValidationError.
    app.add_exception_handler(StarletteHTTPException, http_exception_handler)
    app.add_exception_handler(RequestValidationError, validation_exception_handler)
    app.add_exception_handler(OperationalError, database_unavailable_handler)
    app.add_exception_handler(Exception, unhandled_exception_handler)
