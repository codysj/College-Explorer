"""Rate limiting and the internal-analytics gate.

These are security paths, so they are tested against the real dependency graph rather
than by calling the helpers directly.
"""

import pytest
from fastapi import Depends, FastAPI, status
from fastapi.testclient import TestClient

from core import rate_limit
from core.config import Settings, get_settings
from core.errors import register_exception_handlers
from core.rate_limit import RateLimit, client_identifier, require_analytics_token


def make_client(settings: Settings) -> TestClient:
    rate_limit._counters.clear()
    app = FastAPI()
    # The production handlers, so a header dropped by error formatting is caught here.
    register_exception_handlers(app)

    @app.post("/limited", dependencies=[Depends(RateLimit("test_bucket", limit=3))])
    def limited() -> dict[str, bool]:
        return {"ok": True}

    @app.get("/gated", dependencies=[Depends(require_analytics_token)])
    def gated() -> dict[str, bool]:
        return {"ok": True}

    app.dependency_overrides[get_settings] = lambda: settings
    return TestClient(app)


@pytest.fixture
def settings() -> Settings:
    return Settings(_env_file=None)


def test_requests_under_the_limit_are_allowed(settings: Settings) -> None:
    client = make_client(settings)
    for _ in range(3):
        assert client.post("/limited").status_code == 200


def test_request_over_the_limit_is_rejected_with_retry_after(settings: Settings) -> None:
    client = make_client(settings)
    for _ in range(3):
        assert client.post("/limited").status_code == 200

    response = client.post("/limited")

    assert response.status_code == status.HTTP_429_TOO_MANY_REQUESTS
    # A client that is being throttled must be told when to come back.
    assert int(response.headers["Retry-After"]) > 0


def test_limit_is_per_client_not_global(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AWS_LAMBDA_FUNCTION_NAME", "college-api")  # proxy headers are trusted on Lambda only
    client = make_client(settings)
    for _ in range(3):
        client.post("/limited", headers={"X-Forwarded-For": "10.0.0.1"})

    # A different client must not inherit the first client's exhausted budget.
    assert (
        client.post("/limited", headers={"X-Forwarded-For": "10.0.0.2"}).status_code == 200
    )
    assert (
        client.post("/limited", headers={"X-Forwarded-For": "10.0.0.1"}).status_code
        == status.HTTP_429_TOO_MANY_REQUESTS
    )


def test_disabling_the_limit_skips_enforcement() -> None:
    disabled = Settings(_env_file=None, RATE_LIMIT_ENABLED=False)
    client = make_client(disabled)
    for _ in range(10):
        assert client.post("/limited").status_code == 200
    assert not rate_limit._counters, "no counter should be touched when disabled"


def test_analytics_summary_is_open_in_development_without_a_token(settings: Settings) -> None:
    assert settings.app_env == "development"
    client = make_client(settings)
    assert client.get("/gated").status_code == 200


def test_analytics_summary_fails_closed_in_production_without_a_token() -> None:
    # Forgetting to configure the token in a deployed environment must not silently
    # publish product analytics.
    production = Settings(_env_file=None, APP_ENV="production")
    client = make_client(production)
    assert client.get("/gated").status_code == status.HTTP_503_SERVICE_UNAVAILABLE


def test_analytics_summary_requires_a_matching_token() -> None:
    configured = Settings(_env_file=None, APP_ENV="production", ANALYTICS_API_TOKEN="s3cret")
    client = make_client(configured)
    assert client.get("/gated").status_code == status.HTTP_401_UNAUTHORIZED
    assert (
        client.get("/gated", headers={"X-Analytics-Token": "wrong"}).status_code
        == status.HTTP_401_UNAUTHORIZED
    )
    assert client.get("/gated", headers={"X-Analytics-Token": "s3cret"}).status_code == 200


def test_proxy_headers_are_ignored_off_lambda(monkeypatch: pytest.MonkeyPatch) -> None:
    """With no platform proxy in front, a client could write any forwarding header it likes."""
    monkeypatch.delenv("AWS_LAMBDA_FUNCTION_NAME", raising=False)

    class FakeRequest:
        def __init__(self, headers: dict[str, str]) -> None:
            self.headers = headers
            self.client = type("C", (), {"host": "9.9.9.9"})()

    assert client_identifier(FakeRequest({"x-forwarded-for": "1.1.1.1"})) == client_identifier(FakeRequest({}))
    assert client_identifier(FakeRequest({"x-amzn-request-context": '{"http": {"sourceIp": "5.5.5.5"}}'})) == client_identifier(FakeRequest({}))


def test_client_identifier_ignores_client_supplied_forwarded_hops(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AWS_LAMBDA_FUNCTION_NAME", "college-api")
    class FakeRequest:
        def __init__(self, headers: dict[str, str], host: str | None) -> None:
            self.headers = headers
            self.client = type("C", (), {"host": host})() if host else None

    def ident(headers: dict[str, str], host: str | None = "9.9.9.9") -> str:
        return client_identifier(FakeRequest(headers, host))

    # Rotating the client-controlled left-most hop must not mint a new bucket.
    assert ident({"x-forwarded-for": "1.1.1.1, 2.2.2.2"}) == ident({"x-forwarded-for": "7.7.7.7, 2.2.2.2"})
    assert ident({"x-forwarded-for": "1.1.1.1, 2.2.2.2"}) != ident({"x-forwarded-for": "1.1.1.1, 3.3.3.3"})
    # The platform-observed source IP wins over any header the client can write.
    context = '{"http": {"sourceIp": "5.5.5.5"}}'
    assert ident({"x-amzn-request-context": context, "x-forwarded-for": "6.6.6.6"}) == ident({}, "5.5.5.5")
    assert ident({"x-amzn-request-context": "not json"}) == ident({})
    # A blank forwarded header falls back to the socket rather than bucketing everyone together.
    assert ident({"x-forwarded-for": "  "}) == ident({})
    # Keys are fixed length however long the header is.
    assert len(ident({"x-forwarded-for": "x" * 5000})) == 16
