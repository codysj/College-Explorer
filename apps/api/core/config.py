from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "College Exploration API"
    app_env: str = Field(default="development", validation_alias="APP_ENV")
    app_version: str = "0.3.0"
    debug: bool = False
    database_url: str = Field(
        default="postgresql+psycopg://college:college@127.0.0.1:5432/college_explorer",
        validation_alias="DATABASE_URL",
    )
    rate_limit_enabled: bool = Field(default=True, validation_alias="RATE_LIMIT_ENABLED")
    rate_limit_requests: int = Field(default=300, ge=1, validation_alias="RATE_LIMIT_REQUESTS")
    rate_limit_window_seconds: int = Field(default=60, ge=1, validation_alias="RATE_LIMIT_WINDOW_SECONDS")
    # Required to serve /analytics/summary outside development; see core/rate_limit.py.
    analytics_api_token: str = Field(default="", validation_alias="ANALYTICS_API_TOKEN")
    # Keys the daily visitor hash. Empty means a random one per process; see services/analytics.py.
    analytics_secret: str = Field(default="", validation_alias="ANALYTICS_SECRET")
    cors_origins: str = Field(
        default="http://localhost:3000,http://127.0.0.1:3000",
        validation_alias="CORS_ORIGINS",
    )

    model_config = SettingsConfigDict(env_file=(".env", "../../.env"), env_file_encoding="utf-8", extra="ignore")

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
