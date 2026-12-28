import gc
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from uuid import uuid4

from fastapi import FastAPI
from starlette.middleware.cors import CORSMiddleware
from starlette.middleware.gzip import GZipMiddleware
from starlette.requests import Request

from api.routes import analytics, health, meta, schools, workspaces
from core.body_limit import BodyLimitMiddleware
from core.config import get_settings
from core.errors import register_exception_handlers, unhandled_exception_handler
from core.logging import configure_logging, get_logger
from db.session import SessionLocal
from services.corpus import load_corpus

access_log = get_logger("access")

# A synced list is capped at 64 KB (services/workspaces.py); nothing else comes close.
MAX_BODY_BYTES = 100_000

DEFAULT_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "same-site",
    # Reference routes opt in to caching. Everything else may describe one student.
    "Cache-Control": "no-store",
}


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    # Before the first request, so a missing or empty database stops the deploy instead of a student.
    started = time.perf_counter()
    with SessionLocal() as db:
        app.state.corpus = load_corpus(db)
    # The corpus lives as long as the process. Without this, the collector rescans all of it
    # every so often and that request takes 100 ms.
    gc.collect()
    gc.freeze()
    get_logger(__name__).info("corpus_loaded", extra={
        "data_version": app.state.corpus.version,
        "schools": len(app.state.corpus.schools),
        "duration_ms": round((time.perf_counter() - started) * 1000),
    })
    yield


def create_app() -> FastAPI:
    configure_logging()
    settings = get_settings()

    # Interactive docs are a development convenience; a deployed API does not advertise its surface.
    docs_enabled = settings.app_env.lower() in {"development", "dev", "local", "test"}
    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description="Find, afford, and choose a college. Deterministic ranking over federal data.",
        docs_url="/docs" if docs_enabled else None,
        redoc_url="/redoc" if docs_enabled else None,
        openapi_url="/openapi.json" if docs_enabled else None,
        lifespan=lifespan,
    )

    # Each middleware wraps the ones added before it, so a 413 still gets CORS headers and a log line.
    app.add_middleware(BodyLimitMiddleware, max_bytes=MAX_BODY_BYTES)
    app.add_middleware(GZipMiddleware, minimum_size=1000)
    if settings.cors_origin_list:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origin_list,
            allow_credentials=False,
            allow_methods=["GET", "POST", "PUT", "DELETE"],
            allow_headers=["Content-Type", "X-Sync-Code", "X-Analytics-Token"],
            expose_headers=["X-Request-ID", "Retry-After"],
        )

    @app.middleware("http")
    async def finish_request(request: Request, call_next):
        request.state.request_id = uuid4().hex
        started = time.perf_counter()
        status = 500
        try:
            try:
                response = await call_next(request)
            except Exception as error:
                # Handled here rather than further out, so a 500 also carries a request id.
                response = await unhandled_exception_handler(request, error)
            status = response.status_code
            response.headers["X-Request-ID"] = request.state.request_id
            for header, value in DEFAULT_HEADERS.items():
                response.headers.setdefault(header, value)
            return response
        finally:
            # The route template, not the URL: what a student typed never reaches the logs.
            route = request.scope.get("route")
            access_log.info("request", extra={
                "request_id": request.state.request_id,
                "method": request.method,
                "route": getattr(route, "path", "unmatched"),
                "status": status,
                "duration_ms": round((time.perf_counter() - started) * 1000, 1),
            })

    for module in (health, meta, schools, workspaces, analytics):
        app.include_router(module.router)
    register_exception_handlers(app)
    return app


app = create_app()
