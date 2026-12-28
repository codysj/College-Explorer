"""The committed corpus files: reading, writing, validating, and diffing them.

The CSV columns are the table columns in models/school.py, so there is no second schema to
keep in step. An empty cell means "not published" and loads as NULL, never as zero.
"""

from __future__ import annotations

import csv
import json
from collections import Counter
from pathlib import Path

from sqlalchemy import Boolean, Float, Integer
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

from models.school import Program, School, SchoolProgram

REPO_ROOT = Path(__file__).resolve().parents[3]
SEED_DIR = REPO_ROOT / "data" / "seed"
REFERENCE_DIR = REPO_ROOT / "data" / "reference"

TABLES = {"schools": School, "programs": Program, "school_programs": SchoolProgram}

REGIONS = {
    "Northeast": "CT ME MA NH NJ NY PA RI VT",
    "Southeast": "AL AR DC DE FL GA KY LA MD MS NC SC TN VA WV",
    "Midwest": "IA IL IN KS MI MN MO ND NE OH SD WI",
    "Southwest": "AZ NM OK TX",
    "Mountain": "CO ID MT NV UT WY",
    "West": "AK CA HI OR WA",
    "Territories": "AS FM GU MH MP PR PW VI",
}
STATE_REGIONS = {state: region for region, states in REGIONS.items() for state in states.split()}

# Highest share of empty cells a refresh may have before it is treated as broken. Roughly
# twice what the 2026.1 release measured, so ordinary federal gaps pass.
MAX_NULL_SHARE = {
    "latitude": 0.01,
    "longitude": 0.01,
    "setting": 0.01,
    "website": 0.02,
    "undergraduates": 0.0,
    "women_share": 0.02,
    "admission_rate": 0.25,
    "sat_math_25": 0.55,
    "cost_of_attendance": 0.10,
    "tuition_in_state": 0.08,
    "net_price": 0.10,
    "net_price_0_30k": 0.15,
    "graduation_rate": 0.10,
    "median_earnings": 0.15,
    "median_debt": 0.20,
    "student_faculty_ratio": 0.05,
}
SCHOOL_COUNT = (1400, 1800)

RANGES = {
    "latitude": (-15, 72),
    "undergraduates": (200, 200_000),
    **{name: (0, 1) for name in (
        "admission_rate", "graduation_rate", "graduation_rate_4yr", "retention_rate", "pell_share",
        "women_share", "first_generation_share",
    )},
    **{name: (200, 800) for name in ("sat_reading_25", "sat_reading_75", "sat_math_25", "sat_math_75")},
    "act_25": (1, 36),
    "act_75": (1, 36),
    **{name: (0, 150_000) for name in (
        "cost_of_attendance", "tuition_in_state", "tuition_out_of_state", "net_price",
        "net_price_0_30k", "net_price_30_48k", "net_price_48_75k", "net_price_75_110k",
        "net_price_110k_plus", "average_grant", "median_debt",
    )},
    "median_earnings": (5_000, 300_000),
    "student_faculty_ratio": (1, 100),
}
SCORE_PAIRS = [("sat_reading_25", "sat_reading_75"), ("sat_math_25", "sat_math_75"), ("act_25", "act_75")]
REQUIRED = ("id", "name", "city", "state", "region", "control")


def columns(table: str) -> list[str]:
    return [column.name for column in TABLES[table].__table__.columns]


def parse_cell(column, text: str):
    kind = column.type
    if isinstance(kind, ARRAY):
        return text.split("|") if text else []
    if isinstance(kind, JSONB):
        return json.loads(text) if text else {}
    if text == "":
        return False if isinstance(kind, Boolean) else None
    if isinstance(kind, Boolean):
        return {"true": True, "false": False}[text]
    if isinstance(kind, Integer):
        return int(text)
    return float(text) if isinstance(kind, Float) else text


def format_cell(value) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, list):
        return "|".join(value)
    if isinstance(value, dict):
        return json.dumps(value, sort_keys=True, separators=(",", ":")) if value else ""
    return str(value)


def read_table(table: str, directory: Path = SEED_DIR) -> list[dict]:
    types = TABLES[table].__table__.columns
    with (directory / f"{table}.csv").open(encoding="utf-8", newline="") as handle:
        return [
            {name: parse_cell(types[name], text) for name, text in row.items()}
            for row in csv.DictReader(handle)
        ]


def read_dataset(directory: Path = SEED_DIR) -> dict:
    """{"meta": dataset.json, "schools": [...], "programs": [...], "school_programs": [...]}"""
    meta = json.loads((directory / "dataset.json").read_text(encoding="utf-8"))
    return {"meta": meta, **{table: read_table(table, directory) for table in TABLES}}


def write_dataset(dataset: dict, directory: Path = SEED_DIR) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    for table in TABLES:
        names = columns(table)
        with (directory / f"{table}.csv").open("w", encoding="utf-8", newline="") as handle:
            writer = csv.writer(handle, lineterminator="\n")
            writer.writerow(names)
            writer.writerows([format_cell(row.get(name)) for name in names] for row in dataset[table])
    (directory / "dataset.json").write_text(
        json.dumps(dataset["meta"], indent=2) + "\n", encoding="utf-8", newline="\n"
    )


def null_shares(schools: list[dict]) -> dict[str, float]:
    total = max(len(schools), 1)
    return {
        name: sum(row.get(name) in (None, "", [], {}) for row in schools) / total
        for name in columns("schools")
    }


def validate(dataset: dict, *, check_coverage: bool = True) -> list[str]:
    """Every problem found, as readable lines. Empty means the dataset may be written or loaded."""
    errors: list[str] = []
    schools, programs, offered = dataset["schools"], dataset["programs"], dataset["school_programs"]

    for label, keys in (
        ("school id", [row.get("id") for row in schools]),
        ("cip4", [row.get("cip4") for row in programs]),
        ("school program", [(row.get("school_id"), row.get("cip4")) for row in offered]),
    ):
        errors += [f"duplicate {label} {key}" for key, count in Counter(keys).items() if count > 1]

    for row in schools:
        where = f"school {row.get('id')}"
        errors += [f"{where}: missing {name}" for name in REQUIRED if not row.get(name)]
        for name, (low, high) in RANGES.items():
            value = row.get(name)
            if value is not None and not low <= value <= high:
                errors.append(f"{where}: {name}={value} outside {low}..{high}")
        # US and territories, including Guam and American Samoa, which straddle the date line.
        longitude = row.get("longitude")
        if longitude is not None and not (-180 <= longitude <= -64 or 140 <= longitude <= 180):
            errors.append(f"{where}: longitude={longitude} outside the US")
        for low, high in SCORE_PAIRS:
            if (row.get(low) is None) != (row.get(high) is None):
                errors.append(f"{where}: {low} and {high} must be published together")
            elif row.get(low) is not None and row[low] > row[high]:
                errors.append(f"{where}: {low} is above {high}")
        if row.get("control") not in ("public", "private"):
            errors.append(f"{where}: control={row.get('control')!r}")
        if row.get("state") and STATE_REGIONS.get(row["state"]) != row.get("region"):
            errors.append(f"{where}: region {row.get('region')!r} does not match state {row['state']}")

    school_ids = {row.get("id") for row in schools}
    codes = {row.get("cip4") for row in programs}
    for row in programs:
        if not (len(row.get("cip4") or "") == 4 and row["cip4"].isdigit() and row.get("title")):
            errors.append(f"program {row.get('cip4')!r}: needs a four-digit code and a title")
    for row in offered:
        where = f"program {row.get('cip4')} at school {row.get('school_id')}"
        if row.get("school_id") not in school_ids or row.get("cip4") not in codes:
            errors.append(f"{where}: unknown school or program")
        for name, high in (("earnings", 500_000), ("debt", 150_000)):
            if row.get(name) is not None and not 0 < row[name] <= high:
                errors.append(f"{where}: {name}={row[name]} is implausible")

    if check_coverage:
        if not SCHOOL_COUNT[0] <= len(schools) <= SCHOOL_COUNT[1]:
            errors.append(f"{len(schools)} schools, expected {SCHOOL_COUNT[0]}..{SCHOOL_COUNT[1]}")
        shares = null_shares(schools)
        errors += [
            f"{name} is empty for {shares[name]:.0%} of schools (limit {limit:.0%})"
            for name, limit in MAX_NULL_SHARE.items()
            if shares[name] > limit
        ]
    return errors


def diff(old: dict, new: dict, threshold: float = 0.4) -> list[str]:
    """What a human should look at before committing a refresh."""
    before = {row["id"]: row for row in old["schools"]}
    after = {row["id"]: row for row in new["schools"]}
    lines = [f"added {key} {after[key]['name']}" for key in sorted(after.keys() - before.keys())]
    lines += [f"removed {key} {before[key]['name']}" for key in sorted(before.keys() - after.keys())]
    for key in sorted(before.keys() & after.keys()):
        for name in ("net_price", "median_earnings", "admission_rate"):
            was, now = before[key].get(name), after[key].get(name)
            if was is not None and now is not None and abs(now - was) > threshold * abs(was):
                lines.append(f"moved {key} {after[key]['name']}: {name} {was} -> {now}")
    return lines
