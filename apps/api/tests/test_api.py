"""The HTTP surface: shapes, errors, headers, and what is written to the log."""

import json
import logging

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import DataError, OperationalError

from api.deps import get_db
from core import rate_limit
from core.config import get_settings
from core.logging import JsonFormatter
from main import MAX_BODY_BYTES, app
from schemas.search import SearchFilters
from services.ranking import RANKING_VERSION

HARVARD = 166027
CODE = {"X-Sync-Code": "0" * 26}


@pytest.fixture
def broken_database():
    """The database goes away after startup."""
    class Down:
        def __getattr__(self, name):
            def fail(*args, **kwargs):
                raise OperationalError("SELECT 1", {}, ConnectionError("refused"))
            return fail

    app.dependency_overrides[get_db] = lambda: Down()
    yield
    app.dependency_overrides.clear()


def error_of(response) -> tuple[int, str]:
    body = response.json()
    assert set(body) == {"error"} and set(body["error"]) == {"code", "message"}
    assert body["error"]["message"]
    return response.status_code, body["error"]["code"]


def test_search_returns_a_personal_ranked_page(client: TestClient) -> None:
    student = {"home_state": "OH", "home_zip3": "432", "income": "30-48k", "major": "nursing", "sat": 1080}
    body = client.post("/search", json={"student": student, "page_size": 3, "include_points": True}).json()
    assert body["ranking_version"] == RANKING_VERSION and body["data_version"]
    assert len(body["results"]) == 3 and body["total"] == 1573 and len(body["points"]) > 1500
    first = body["results"][0]
    assert first["fit"]["reasons"] and first["cost"]["basis"] == "income" and first["major"]["slug"] == "nursing"


@pytest.mark.parametrize("school", ["id", "similar"])
def test_reference_routes_are_cacheable_and_personal_ones_are_not(client: TestClient, school: str) -> None:
    for path in ("/meta", "/schools", "/schools/suggest?q=mit", f"/schools/{HARVARD}", f"/schools/{HARVARD}/similar"):
        response = client.get(path)
        assert response.status_code == 200 and response.headers["cache-control"] == "public, max-age=3600", path
    assert client.post("/search", json={}).headers["cache-control"] == "no-store"
    assert client.post("/search/interpret", json={"q": "nursing"}).headers["cache-control"] == "no-store"


def test_every_profile_can_be_built(client: TestClient) -> None:
    index = client.get("/schools").json()
    assert len(index) == 1573
    for row in index[::40]:
        assert client.get(f"/schools/{row['school_id']}").json()["slug"] == row["slug"]


def test_responses_are_compressed_and_carry_security_headers(client: TestClient) -> None:
    response = client.get("/schools", headers={"Accept-Encoding": "gzip"})
    assert response.headers["content-encoding"] == "gzip"
    assert response.headers["x-content-type-options"] == "nosniff" and len(response.headers["x-request-id"]) == 32


@pytest.mark.parametrize(
    ("method", "path", "options", "expected"),
    [
        ("GET", "/nope", {}, (404, "http_404")),
        ("GET", "/schools/1", {}, (404, "http_404")),
        ("GET", "/schools/1/similar", {}, (404, "http_404")),
        ("PATCH", "/search", {}, (405, "http_405")),
        ("GET", "/schools/abc", {}, (422, "validation_error")),
        ("GET", f"/schools/{HARVARD}/similar?variant=nicer", {}, (422, "validation_error")),
        ("POST", "/search/interpret", {"json": {"q": "a" * 201}}, (422, "validation_error")),
        ("POST", "/search/interpret", {"json": {"q": ""}}, (422, "validation_error")),
        # What a student types never goes in an address.
        ("GET", "/search/interpret?q=nursing", {}, (405, "http_405")),
        ("POST", "/search", {"content": "{"}, (422, "validation_error")),
        ("POST", "/search", {"json": {"student": {"sat": 3000}}}, (422, "validation_error")),
        ("POST", "/search", {"json": {"filters": {"colour": "red"}}}, (422, "validation_error")),
        ("POST", "/search", {"json": {"filters": {"near": "Gotham, NJ"}}}, (422, "http_422")),
        ("POST", "/search", {"content": b" " * (MAX_BODY_BYTES + 1)}, (413, "http_413")),
        ("GET", "/workspace", {}, (422, "validation_error")),
        ("GET", "/workspace", {"headers": {"X-Sync-Code": "short"}}, (422, "validation_error")),
        ("POST", "/workspace", {"json": {"data": {"n": "x" * 70_000}, "base_version": 0}}, (413, "http_413")),
        ("POST", "/workspace", {"content": '{"data": {"n": NaN}, "base_version": 0}'}, (422, "validation_error")),
        ("POST", "/workspace", {"json": {"data": {"n": "\0"}, "base_version": 0}}, (422, "validation_error")),
        ("POST", "/analytics/events", {"json": {"event": "typed_something"}}, (422, "validation_error")),
    ],
)
def test_every_error_has_the_same_shape(client: TestClient, broken_database, method, path, options, expected) -> None:
    assert error_of(client.request(method, path, **options)) == expected


def test_validation_message_names_the_field(client: TestClient) -> None:
    message = client.post("/search", json={"student": {"sat": 3000}}).json()["error"]["message"]
    assert message.startswith("student.sat: ")


def test_search_outlives_the_database_and_sync_says_it_is_down(client: TestClient, broken_database) -> None:
    assert client.post("/search", json={}).status_code == 200
    assert client.get("/health").status_code == 200
    for call in (client.get("/ready"), client.get("/workspace", headers=CODE), client.post("/analytics/events", json={"event": "visit"})):
        assert error_of(call) == (503, "http_503")


def test_a_bug_returns_a_plain_500_with_a_request_id(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("api.routes.schools.search", lambda *args: 1 / 0)
    response = client.post("/search", json={})
    assert error_of(response) == (500, "internal_server_error")
    assert "division" not in response.text and response.headers["x-request-id"]


def test_a_failed_save_does_not_put_the_list_in_the_logs(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def fail(*args):
        # Postgres quotes the failing row, so the driver's own message is as sensitive as the parameters.
        raise DataError("INSERT ...", {"data": "zebra note"}, ValueError("Failing row contains (zebra note)"))

    monkeypatch.setattr("services.workspaces.WorkspaceService.create", fail)
    response = client.post("/workspace", json={"data": {"notes": "zebra note"}, "base_version": 0})
    assert error_of(response) == (500, "internal_server_error")
    written = "".join(JsonFormatter().format(record) for record in caplog.records)
    assert "database_error" in written and "zebra" not in written + response.text


def test_a_shape_we_got_wrong_does_not_put_the_phrase_in_the_logs(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    # Pydantic quotes the value it rejects, and here that is what the student typed.
    monkeypatch.setattr("api.routes.schools.interpret", lambda corpus, q: SearchFilters(name=q * 20))
    response = client.post("/search/interpret", json={"q": "zebra studies"})
    assert error_of(response) == (500, "internal_server_error")
    written = "".join(JsonFormatter().format(record) for record in caplog.records if not record.name.startswith("httpx"))
    assert "invalid_response" in written and "SearchFilters" in written and "zebra" not in written + response.text


def test_a_very_long_name_is_cut_and_not_an_error(client: TestClient) -> None:
    response = client.post("/search/interpret", json={"q": "st " * 66})
    assert response.status_code == 200 and len(response.json()["filters"]["name"]) <= 100


def test_starting_lists_is_limited_more_tightly_than_saving_them(client: TestClient, broken_database) -> None:
    rate_limit._counters.clear()
    body = {"data": {}, "base_version": 0}
    assert {client.post("/workspace", json=body).status_code for _ in range(30)} == {503}
    assert error_of(client.post("/workspace", json=body)) == (429, "http_429")
    for _ in range(40):
        assert client.put("/workspace", headers=CODE, json={**body, "base_version": 1}).status_code == 503
    rate_limit._counters.clear()


def test_too_many_requests_say_when_to_return(client: TestClient, broken_database) -> None:
    for _ in range(get_settings().rate_limit_requests):
        client.post("/analytics/events", json={"event": "visit"})
    response = client.post("/analytics/events", json={"event": "visit"})
    assert error_of(response) == (429, "http_429") and int(response.headers["retry-after"]) > 0
    rate_limit._counters.clear()


def test_logs_hold_one_line_per_request_and_nothing_a_student_typed(client: TestClient, caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.INFO):
        client.post("/search/interpret", json={"q": "zebra studies 4321 sat"})
        client.get("/schools/suggest?q=zebra")
        client.post("/search", json={"student": {"income": "0-30k", "sat": 4321}, "filters": {"name": "zebra"}})
        client.get("/workspace", headers={"X-Sync-Code": "zebra"})
    access = [record for record in caplog.records if record.name == "access"]
    assert [(r.method, r.route, r.status) for r in access] == [
        ("POST", "/search/interpret", 200), ("GET", "/schools/suggest", 200), ("POST", "/search", 422), ("GET", "/workspace", 422),
    ]
    assert all(r.duration_ms >= 0 and r.request_id for r in access)
    ours = [record for record in caplog.records if not record.name.startswith("httpx")]
    written = json.dumps([{k: str(v) for k, v in vars(record).items()} for record in ours])
    assert "zebra" not in written and "4321" not in written and "0-30k" not in written
