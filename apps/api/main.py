from fastapi import FastAPI
from starlette.middleware.cors import CORSMiddleware
from starlette.requests import Request

from api.routes import analytics, health, meta, schools, workspaces
from core.config import get_settings
from core.errors import register_exception_handlers
from core.logging import configure_logging


# ponytail: a middleware function, not a Starlette middleware class. Four static
# headers do not need a class, and this is a JSON API - no CSP, because there is no
# document to protect. Add one if the API ever serves HTML.
SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "same-site",
}


def create_app() -> FastAPI:
    configure_logging()
    settings = get_settings()

    # Interactive docs are a development convenience; a deployed API does not advertise its surface.
    docs_enabled = settings.app_env.lower() in {"development", "dev", "local", "test"}
    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description="Deterministic college ranking, search, and decision-support API.",
        docs_url="/docs" if docs_enabled else None,
        redoc_url="/redoc" if docs_enabled else None,
        openapi_url="/openapi.json" if docs_enabled else None,
    )
    if settings.cors_origin_list:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origin_list,
            allow_credentials=False,
            allow_methods=["GET", "POST", "PUT", "DELETE"],
            allow_headers=["Content-Type", "X-Sync-Code", "X-Analytics-Token"],
        )
    @app.middleware("http")
    async def add_security_headers(request: Request, call_next):
        response = await call_next(request)
        for header, value in SECURITY_HEADERS.items():
            response.headers.setdefault(header, value)
        return response

    for module in (health, meta, schools, workspaces, analytics):
        app.include_router(module.router)
    register_exception_handlers(app)
    return app


app = create_app()
