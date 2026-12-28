"""Sync codes (docs/decisions.md D10) and visitor counting (D13).

The tests that need Postgres run when TEST_DATABASE_URL names a scratch database, as in CI.
"""

import os
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import fields
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session, sessionmaker

from api.deps import get_db
from ingestion.dataset import read_dataset
from main import app
from repositories.schools import EmptyDatabase
from services.analytics import visitor_key
from services.corpus import Corpus, load_corpus
from services.workspaces import ALPHABET, hash_code, new_code

API_DIR = Path(__file__).resolve().parents[1]
DATABASE_URL = os.getenv("TEST_DATABASE_URL")
needs_database = pytest.mark.skipif(not DATABASE_URL, reason="needs TEST_DATABASE_URL (a scratch database)")


# Without a database


def test_codes_are_long_random_and_easy_to_copy() -> None:
    codes = {new_code() for _ in range(200)}
    assert len(codes) == 200
    for code in codes:
        letters = code.replace("-", "")
        assert len(letters) == 26 and set(letters) <= set(ALPHABET)
        assert not set(letters) & set("ILOU")


def test_codes_survive_being_retyped() -> None:
    code = "01AB-CDEF-GHJK-MNPQ-RSTV-WXYZ-01"
    for typed in (code.lower(), code.replace("-", " "), code.replace("-", ""), f" {code} ", code.replace("0", "O"), code.replace("1", "l")):
        assert hash_code(typed) == hash_code(code)
    assert hash_code(code.replace("A", "B")) != hash_code(code)


class Visitor:
    """The parts of a request the visitor key reads."""

    def __init__(self, ip: str, agent: str) -> None:
        self.headers = {"user-agent": agent}
        self.client = type("Client", (), {"host": ip})()


def test_visitor_key_is_stable_for_a_day_and_unlinkable_after() -> None:
    phone = Visitor("203.0.113.9", "Phone")
    today = visitor_key(phone, "2026-12-27")
    assert today == visitor_key(phone, "2026-12-27") and len(today) == 16
    assert today != visitor_key(phone, "2026-12-28")
    assert today != visitor_key(Visitor("203.0.113.9", "Laptop"), "2026-12-27")
    assert today != visitor_key(Visitor("203.0.113.10", "Phone"), "2026-12-27")


# With one


@pytest.fixture(scope="module")
def sessions() -> Iterator[sessionmaker[Session]]:
    from alembic import command
    from alembic.config import Config

    from scripts.seed_database import load

    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("DATABASE_URL", DATABASE_URL)
        config = Config(str(API_DIR / "alembic.ini"))
        config.set_main_option("script_location", str(API_DIR / "alembic"))
        command.upgrade(config, "head")
    load(DATABASE_URL, read_dataset(), if_empty=True)
    engine = create_engine(DATABASE_URL, pool_size=10)
    yield sessionmaker(engine)
    engine.dispose()


@pytest.fixture
def live(client: TestClient, sessions: sessionmaker[Session]) -> Iterator[TestClient]:
    with sessions() as db:
        db.execute(text("DELETE FROM workspaces"))
        db.execute(text("DELETE FROM events"))
        db.commit()

    def override() -> Iterator[Session]:
        with sessions() as db:
            yield db

    app.dependency_overrides[get_db] = override
    yield client
    app.dependency_overrides.clear()


@needs_database
def test_corpus_from_postgres_equals_corpus_from_the_files(sessions: sessionmaker[Session], corpus: Corpus) -> None:
    with sessions() as db:
        stored = load_corpus(db)
    for field in fields(Corpus):
        assert getattr(stored, field.name) == getattr(corpus, field.name), field.name


@needs_database
def test_an_empty_database_stops_startup_and_names_the_fix(sessions: sessionmaker[Session]) -> None:
    with sessions() as db:
        db.execute(text("DELETE FROM datasets"))  # Rolled back when the session closes.
        with pytest.raises(EmptyDatabase, match="seed_database.py"):
            load_corpus(db)


@needs_database
def test_ready_names_the_release_being_served(live: TestClient, corpus: Corpus) -> None:
    body = live.get("/ready").json()
    assert (body["status"], body["database"], body["data_version"]) == ("ready", "ok", corpus.version)


@needs_database
def test_a_list_moves_between_devices(live: TestClient, sessions: sessionmaker[Session]) -> None:
    created = live.post("/workspace", json={"data": {"saved": [204796]}, "base_version": 0})
    assert created.status_code == 201
    code, version = created.json()["code"], created.json()["version"]
    phone = {"X-Sync-Code": code.lower().replace("-", " ")}

    assert live.get("/workspace", headers=phone).json()["data"] == {"saved": [204796]}
    saved = live.put("/workspace", headers=phone, json={"data": {"saved": [1, 2]}, "base_version": version})
    assert (saved.status_code, saved.json()["version"]) == (200, version + 1)

    # The laptop still holds the first version. It must not overwrite the phone.
    stale = live.put("/workspace", headers={"X-Sync-Code": code}, json={"data": {}, "base_version": version})
    assert (stale.status_code, stale.json()["error"]["code"]) == (409, "http_409")
    assert live.get("/workspace", headers=phone).json()["data"] == {"saved": [1, 2]}

    with sessions() as db:
        assert code not in str(db.execute(text("SELECT * FROM workspaces")).all())
    assert live.delete("/workspace", headers=phone).status_code == 204
    for call in (live.get, live.delete):
        assert call("/workspace", headers=phone).status_code == 404
    assert live.put("/workspace", headers=phone, json={"data": {}, "base_version": 1}).status_code == 404


@needs_database
def test_of_many_simultaneous_saves_exactly_one_wins(live: TestClient) -> None:
    created = live.post("/workspace", json={"data": {}, "base_version": 0}).json()
    headers = {"X-Sync-Code": created["code"]}

    def save(device: int) -> int:
        body = {"data": {"device": device}, "base_version": created["version"]}
        return live.put("/workspace", headers=headers, json=body).status_code

    with ThreadPoolExecutor(8) as pool:
        statuses = sorted(pool.map(save, range(8)))
    assert statuses == [200] + [409] * 7
    assert live.get("/workspace", headers=headers).json()["version"] == created["version"] + 1


@needs_database
def test_lists_untouched_for_a_year_are_deleted(live: TestClient, sessions: sessionmaker[Session]) -> None:
    codes = [live.post("/workspace", json={"data": {}, "base_version": 0}).json()["code"] for _ in range(2)]
    with sessions() as db:
        db.execute(
            text("UPDATE workspaces SET updated_at = now() - interval '366 days' WHERE code_hash = :hash"),
            {"hash": hash_code(codes[0])},
        )
        db.commit()
    live.post("/workspace", json={"data": {}, "base_version": 0})
    assert [live.get("/workspace", headers={"X-Sync-Code": code}).status_code for code in codes] == [404, 200]


@needs_database
def test_usage_counts_people_not_page_loads(live: TestClient, sessions: sessionmaker[Session]) -> None:
    phone, laptop = {"User-Agent": "Phone"}, {"User-Agent": "Laptop"}
    for headers, body in [
        (phone, {"event": "visit"}), (phone, {"event": "visit"}), (laptop, {"event": "visit"}),
        (phone, {"event": "school_saved", "school_id": 204796}), (laptop, {"event": "school_saved", "school_id": 204796}),
        (laptop, {"event": "school_saved", "school_id": 1}),
    ]:
        assert live.post("/analytics/events", json=body, headers=headers).status_code == 204

    summary = live.get("/analytics/summary?days=7").json()
    assert [(day["visitors"], day["events"]) for day in summary["days"]] == [(2, 6)]
    assert summary["events"] == [{"key": "school_saved", "count": 3}, {"key": "visit", "count": 3}]
    assert summary["most_saved"] == [{"key": "Ohio State University", "count": 2}], "an unknown school is counted, not named"
    with sessions() as db:
        stored = str(db.execute(text("SELECT * FROM events")).all())
    assert "Phone" not in stored and "testclient" not in stored
