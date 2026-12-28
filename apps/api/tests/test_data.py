"""The committed corpus and reference files, and the rules that gate a refresh. No network."""

import copy
import csv
import json
import math
import os
from pathlib import Path

import pytest

from ingestion import dataset as files

API_DIR = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="module")
def corpus() -> dict:
    return files.read_dataset()


def test_committed_files_pass_validation(corpus: dict) -> None:
    assert files.validate(corpus) == []


def test_well_known_schools_have_federal_ids(corpus: dict) -> None:
    names = {row["id"]: row["name"] for row in corpus["schools"]}
    assert names[110662] == "University of California-Los Angeles"
    assert names[166683] == "Massachusetts Institute of Technology"
    assert names[141060] == "Spelman College"


def test_missing_values_stay_missing(corpus: dict) -> None:
    # UCLA does not consider test scores; a zero here would look like a real score.
    ucla = next(row for row in corpus["schools"] if row["id"] == 110662)
    assert ucla["sat_math_25"] is None
    assert ucla["test_policy"] == "not_considered"


@pytest.mark.parametrize(
    ("field", "value", "message"),
    [
        ("admission_rate", 1.4, "outside"),
        ("sat_math_25", 900, "outside"),
        ("sat_math_25", 800, "above"),
        ("act_75", None, "together"),
        ("longitude", 2.35, "outside the US"),
        ("net_price", -10, "outside"),
        ("region", "West", "does not match"),
        ("name", "", "missing name"),
    ],
)
def test_validation_catches_bad_rows(corpus: dict, field: str, value: object, message: str) -> None:
    school = copy.deepcopy(next(row for row in corpus["schools"] if row["id"] == 204796))
    school[field] = value
    errors = files.validate({**corpus, "schools": [school], "school_programs": []}, check_coverage=False)
    assert any(message in error for error in errors), errors


def test_validation_catches_duplicates_unknown_programs_and_collapsed_coverage(corpus: dict) -> None:
    school = corpus["schools"][0]
    broken = {
        **corpus,
        "schools": [school, school],
        "school_programs": [{"school_id": school["id"], "cip4": "9999", "earnings": None, "debt": None}],
    }
    errors = "\n".join(files.validate(broken))
    assert "duplicate school id" in errors
    assert "unknown school or program" in errors
    assert "2 schools, expected" in errors


def test_diff_reports_added_removed_and_large_moves(corpus: dict) -> None:
    first, second, third = corpus["schools"][:3]
    moved = {**second, "median_earnings": second["median_earnings"] * 2}
    report = files.diff({"schools": [first, second]}, {"schools": [moved, third]})
    assert [line.split()[0] for line in report] == ["added", "removed", "moved"]


def test_files_round_trip(corpus: dict, tmp_path: Path) -> None:
    files.write_dataset(corpus, tmp_path)
    assert files.read_dataset(tmp_path) == corpus


def test_majors_map_to_real_programs_without_overlap(corpus: dict) -> None:
    majors = json.loads((files.REFERENCE_DIR / "majors.json").read_text(encoding="utf-8"))
    codes = [code for major in majors for code in major["cip4"]]
    assert len(codes) == len(set(codes)), "a CIP code belongs to at most one major"
    published = {row["cip4"] for row in corpus["programs"]}
    assert set(codes) <= published
    for major in majors:
        others = major.get("also", []) + major.get("general", [])
        assert all(any(code.startswith(other) for code in published) for other in others), major["slug"]
        assert not set(others) & set(major["cip4"]) and not set(major.get("also", [])) & set(major.get("general", [])), major["slug"]
    assert len({major["slug"] for major in majors}) == len(majors)
    synonyms = [word for major in majors for word in major["synonyms"]]
    assert len(synonyms) == len(set(synonyms))
    assert all(word == word.lower() for word in synonyms)
    by_slug = {major["slug"]: major for major in majors}
    assert {"1101", "1107"} <= set(by_slug["computer-science"]["cip4"])
    assert "premed" in by_slug["biology"]["synonyms"]
    mapped = sum(row["cip4"] in set(codes) for row in corpus["school_programs"])
    assert mapped / len(corpus["school_programs"]) > 0.98


def test_zip3_centroids_are_where_expected(corpus: dict) -> None:
    with (files.REFERENCE_DIR / "zip3.csv").open(encoding="utf-8") as handle:
        points = {r["zip3"]: (float(r["latitude"]), float(r["longitude"])) for r in csv.DictReader(handle)}
    assert len(points) > 880
    assert all(len(code) == 3 and code.isdigit() for code in points)
    for code, (latitude, longitude) in {"941": (37.77, -122.42), "100": (40.77, -73.97), "606": (41.88, -87.63)}.items():
        assert math.dist(points[code], (latitude, longitude)) < 0.2


@pytest.mark.skipif(not os.getenv("TEST_DATABASE_URL"), reason="needs TEST_DATABASE_URL (a scratch database)")
def test_migrate_seed_and_count(corpus: dict, monkeypatch: pytest.MonkeyPatch) -> None:
    import psycopg
    from alembic import command
    from alembic.config import Config

    from scripts.seed_database import load

    url = os.environ["TEST_DATABASE_URL"]
    monkeypatch.setenv("DATABASE_URL", url)
    config = Config(str(API_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(API_DIR / "alembic"))
    command.upgrade(config, "head")
    command.check(config)

    assert load(url, corpus) is True
    assert load(url, corpus) is True, "reloading replaces rather than collides"
    assert load(url, corpus, if_empty=True) is False
    with psycopg.connect(url.replace("+psycopg", "")) as connection:
        for table in ("schools", "programs", "school_programs"):
            count = connection.execute(f"SELECT count(*) FROM {table}").fetchone()[0]  # fixed names
            assert count == len(corpus[table])
