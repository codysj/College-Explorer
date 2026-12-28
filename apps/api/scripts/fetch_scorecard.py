"""Refresh data/seed from the College Scorecard API and the IPEDS supplement.

    python apps/api/scripts/fetch_scorecard.py            # fetch, validate, diff, write
    python apps/api/scripts/fetch_scorecard.py --check    # the same without writing

The key is SCORECARD_API_KEY from the environment or the repo .env. It travels only in the
request URL, so no message here ever includes a URL. A refresh is about 40 Scorecard requests.

Selection rule: operating public or private nonprofit institutions that mainly award
bachelor's degrees, are not online-only, and enroll at least 200 undergraduates.
See docs/data-dictionary.md.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from dotenv import load_dotenv  # noqa: E402

from ingestion import dataset as files  # noqa: E402

API_ROOT = "https://api.data.gov/ed/collegescorecard/v1/schools"
IPEDS_ROOT = "https://educationdata.urban.org/api/v1/college-university"
DATA_VERSION = "scorecard-2026.1"
# The API answers 500 when 100 schools with all their programs are asked for at once.
PER_PAGE = 50

# One year per metric group for every school, never `latest`, so a column does not mix
# vintages. Scores are a year behind because 2023 covers more schools than 2024.
ADMISSIONS, SCORES, COST, COMPLETION, STUDENT, EARNINGS, DEBT = 2024, 2023, 2024, 2024, 2024, 2022, 2024
# IPEDS: the latest year each series actually reports.
RATIO_YEAR, HOUSING_YEAR, ATHLETICS_YEAR, GRANT_YEAR = 2024, 2023, 2021, 2021

REPORTING_YEARS = {
    "admissions": f"Admission rate and test policy: College Scorecard {ADMISSIONS} data year",
    "test_scores": f"College Scorecard {SCORES} data year, enrolled students who submitted scores",
    "cost": f"College Scorecard {COST} data year",
    "completion": f"College Scorecard {COMPLETION} data year",
    "students": f"College Scorecard {STUDENT} data year",
    "first_generation": "College Scorecard latest release (no year-by-year series)",
    "earnings": f"College Scorecard {EARNINGS} data year, ten years after students first enrolled",
    "debt": f"College Scorecard {DEBT} data year, federal loans of students who graduated",
    "programs": "College Scorecard latest field-of-study release, four years after finishing",
    "student_faculty_ratio": f"IPEDS {RATIO_YEAR}",
    "housing": f"IPEDS {HOUSING_YEAR}",
    "athletics": f"Equity in Athletics {ATHLETICS_YEAR}",
    "average_grant": f"IPEDS {GRANT_YEAR}, first-year students who received a grant",
}

BRACKETS = {
    "net_price_0_30k": "0-30000",
    "net_price_30_48k": "30001-48000",
    "net_price_48_75k": "48001-75000",
    "net_price_75_110k": "75001-110000",
    "net_price_110k_plus": "110001-plus",
}
RACE = {
    "white": "white", "black": "black", "hispanic": "hispanic", "asian": "asian",
    "aian": "american_indian", "nhpi": "pacific_islander", "two_or_more": "two_or_more",
    "non_resident_alien": "international", "unknown": "unknown",
}
PROGRAM_FAMILIES = (
    "agriculture resources architecture ethnic_cultural_gender communication communications_technology "
    "computer personal_culinary education engineering engineering_technology language "
    "family_consumer_science legal english humanities library biological mathematics military "
    "multidiscipline parks_recreation_fitness philosophy_religious theology_religious_vocation "
    "physical_science science_technology psychology security_law_enforcement "
    "public_administration_social_service social_science construction mechanic_repair_technology "
    "precision_production transportation visual_performing health business_marketing history"
).split()

# Output column -> Scorecard field, for values copied straight across.
DIRECT = {
    "undergraduates": f"{STUDENT}.student.size",
    "women_share": f"{STUDENT}.student.demographics.women",
    "first_generation_share": "latest.student.demographics.first_generation",
    "retention_rate": f"{STUDENT}.student.retention_rate.four_year.full_time",
    "pell_share": f"{COST}.aid.pell_grant_rate",
    "admission_rate": f"{ADMISSIONS}.admissions.admission_rate.overall",
    "sat_reading_25": f"{SCORES}.admissions.sat_scores.25th_percentile.critical_reading",
    "sat_reading_75": f"{SCORES}.admissions.sat_scores.75th_percentile.critical_reading",
    "sat_math_25": f"{SCORES}.admissions.sat_scores.25th_percentile.math",
    "sat_math_75": f"{SCORES}.admissions.sat_scores.75th_percentile.math",
    "act_25": f"{SCORES}.admissions.act_scores.25th_percentile.cumulative",
    "act_75": f"{SCORES}.admissions.act_scores.75th_percentile.cumulative",
    "cost_of_attendance": f"{COST}.cost.attendance.academic_year",
    "tuition_in_state": f"{COST}.cost.tuition.in_state",
    "tuition_out_of_state": f"{COST}.cost.tuition.out_of_state",
    "median_debt": f"{DEBT}.aid.median_debt.completers.overall",
    "graduation_rate": f"{COMPLETION}.completion.completion_rate_4yr_150nt",
    "graduation_rate_4yr": f"{COMPLETION}.completion.completion_rate_4yr_100nt",
    "median_earnings": f"{EARNINGS}.earnings.10_yrs_after_entry.median",
    "latitude": "location.lat",
    "longitude": "location.lon",
}

# cost.net_price has a separate column family for public and for private schools.
NET_PRICE_FIELDS = [
    f"{COST}.cost.{stem}"
    for sector in ("public", "private")
    for stem in [f"avg_net_price.{sector}", *(f"net_price.{sector}.by_income_level.{b}" for b in BRACKETS.values())]
]
PROGRAMS = "latest.programs.cip_4_digit"
# Debt is Stafford plus Grad PLUS loans taken at this school (eval_inst), not all schools a
# student attended, and excludes Parent PLUS: the figure College Scorecard's own site shows.
PROGRAM_FIELDS = [
    f"{PROGRAMS}.{name}"
    for name in (
        "code", "title", "credential.level", "counts.ipeds_awards1", "counts.ipeds_awards2",
        "earnings.4_yr.overall_median_earnings", "earnings.4_yr.overall_median_earnings_national",
        "debt.staff_grad_plus.all.eval_inst.median",
    )
]
FIELDS = [
    "id", "school.name", "school.alias", "school.city", "school.state", "school.ownership", "school.locale",
    "school.school_url", "school.price_calculator_url", "school.online_only", "school.open_admissions_policy",
    "school.women_only", "school.religious_affiliation", "school.carnegie_basic",
    "school.minority_serving.historically_black",
    "school.minority_serving.tribal", f"{ADMISSIONS}.admissions.test_requirements",
    *DIRECT.values(), *NET_PRICE_FIELDS,
    *(f"{STUDENT}.student.demographics.race_ethnicity.{key}" for key in RACE),
    *(f"{STUDENT}.academics.program_percentage.{key}" for key in PROGRAM_FAMILIES),
]
FILTERS = {"school.degrees_awarded.predominant": "3", "school.ownership": "1,2", "school.operating": "1"}

TEST_POLICIES = {1: "required", 2: "recommended", 3: "not_considered", 5: "considered"}
SETTINGS = {1: "city", 2: "suburb", 3: "town", 4: "rural"}
# IPEDS value labels for religious_affiliation.
RELIGIONS = {
    22: "American Evangelical Lutheran Church", 24: "African Methodist Episcopal Zion Church",
    27: "Assemblies of God", 28: "Brethren Church", 29: "Brethren in Christ Church", 30: "Roman Catholic",
    33: "Wisconsin Evangelical Lutheran Synod", 34: "Christian and Missionary Alliance",
    35: "Christian Reformed Church", 36: "Evangelical Congregational Church",
    37: "Evangelical Covenant Church", 38: "Evangelical Free Church", 39: "Evangelical Lutheran Church",
    40: "United Pentecostal Church", 41: "Free Will Baptist", 42: "Interdenominational",
    43: "Mennonite Brethren", 44: "Moravian", 45: "North American Baptist",
    46: "American Lutheran and Lutheran Church in America", 47: "Pentecostal Holiness",
    48: "Christian Churches and Churches of Christ", 49: "Reformed Church in America", 50: "Episcopal",
    51: "African Methodist Episcopal", 52: "American Baptist", 53: "American Lutheran", 54: "Baptist",
    55: "Christian Methodist Episcopal", 56: "Church of Christ (Scientist)", 57: "Church of God",
    58: "Church of the Brethren", 59: "Church of the Nazarene", 60: "Cumberland Presbyterian",
    61: "Disciples of Christ", 64: "Free Methodist", 65: "Quaker", 66: "Presbyterian Church (USA)",
    67: "Lutheran Church in America", 68: "Lutheran Church - Missouri Synod", 69: "Mennonite",
    70: "General Conference Mennonite", 71: "United Methodist", 73: "Protestant Episcopal",
    74: "Churches of Christ", 75: "Southern Baptist", 76: "United Church of Christ", 77: "Protestant",
    78: "Multiple Protestant denominations", 79: "Other Protestant", 80: "Jewish",
    81: "Reformed Presbyterian", 82: "Reorganized Latter Day Saints", 83: "Seventh-day Adventist",
    84: "United Brethren", 86: "Independent Fundamental Churches of America", 87: "Missionary Church",
    88: "Undenominational", 89: "Wesleyan", 91: "Greek Orthodox", 92: "Russian Orthodox",
    93: "Unitarian Universalist", 94: "Latter-day Saints", 95: "Seventh-day Adventist",
    97: "Presbyterian Church in America", 98: "Salvation Army", 99: "Other", 100: "Original Free Will Baptist",
    101: "Ecumenical Christian", 102: "Evangelical Christian", 103: "Presbyterian", 105: "General Baptist",
    106: "Muslim", 107: "Plymouth Brethren", 108: "Nondenominational", 200: "Other",
}
# Scorecard's Hispanic-serving flag is null for every school, so this uses the enrollment share
# in the federal definition. It is not the Department of Education's designation list.
HISPANIC_SERVING_SHARE = 0.25
DIVISION = re.compile(r"\b(?:Division|D)\s*(III|II|I)\b")
ALIAS_JUNK = {"the", "inc", "main", "main campus", "n/a", "na", "none", "university", "college", "null", "unull"}


def get_json(url: str, timeout: int, attempts: int = 3) -> dict:
    """GET with a short backoff on timeouts, dropped connections and 5xx.

    Client errors are not retried: a malformed query will not fix itself, and Scorecard's
    429 is an hourly limit. Errors are re-raised without the URL, which carries the key.
    """
    for attempt in range(1, attempts + 1):
        try:
            with urllib.request.urlopen(url, timeout=timeout) as response:
                return json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as error:
            if error.code < 500 or attempt == attempts:
                raise RuntimeError(f"HTTP {error.code} from {urllib.parse.urlsplit(url).netloc}") from None
        except (OSError, ValueError) as error:
            if attempt == attempts:
                raise RuntimeError(f"{type(error).__name__} from {urllib.parse.urlsplit(url).netloc}") from None
        time.sleep(2**attempt)
    raise AssertionError("unreachable")


def fetch_scorecard(api_key: str) -> list[dict]:
    fields = ",".join([*FIELDS, *PROGRAM_FIELDS])

    def page(number: int) -> dict:
        query = {**FILTERS, "fields": fields, "per_page": str(PER_PAGE), "page": str(number), "api_key": api_key}
        return get_json(f"{API_ROOT}?{urllib.parse.urlencode(query)}", timeout=90)

    first = page(0)
    pages = range(1, (first["metadata"]["total"] - 1) // PER_PAGE + 1)
    with ThreadPoolExecutor(max_workers=6) as pool:
        payloads = [first, *pool.map(page, pages)]
    results = [result for payload in payloads for result in payload["results"]]
    if len(results) != first["metadata"]["total"]:
        raise RuntimeError(f"expected {first['metadata']['total']} institutions, received {len(results)}")
    check_fields(results)
    return results


def check_fields(results: list[dict]) -> None:
    """Fail if a requested field is empty everywhere.

    An unknown Scorecard field name is silently absent from every response, which is how a
    misspelled program field once hid Biology from every school.
    """
    programs = [program for result in results for program in result.get(PROGRAMS) or []]

    def dig(value, path: str):
        for part in path.split("."):
            value = (value or {}).get(part)
        return value

    missing = [field for field in FIELDS if all(result.get(field) is None for result in results)]
    missing += [
        field for field in PROGRAM_FIELDS
        if all(dig(program, field.removeprefix(f"{PROGRAMS}.")) is None for program in programs)
    ]
    if missing:
        raise RuntimeError(f"fields empty for every school (wrong name or year?): {', '.join(missing)}")


def is_selected(result: dict) -> bool:
    """A missing online flag keeps the school: exclusion needs a reported value."""
    return result.get("school.online_only") != 1 and (result.get(DIRECT["undergraduates"]) or 0) >= 200


def fetch_ipeds(unitids: list[int]) -> dict[str, dict[int, dict]]:
    """The four values Scorecard does not publish, one row per school per endpoint."""
    grant_filters = {
        # All grant aid (federal, state, local, institutional), first-time full-time
        # degree-seeking undergraduates. Excludes loans, which do not lower what a family pays.
        "type_of_aid": "3", "ftpt": "1", "class_level": "1", "level_of_study": "1", "degree_seeking": "1",
    }
    endpoints = {
        "ratio": (f"ipeds/student-faculty-ratio/{RATIO_YEAR}", {}),
        "housing": (f"ipeds/institutional-characteristics/{HOUSING_YEAR}", {}),
        "athletics": (f"eada/institutional-characteristics/{ATHLETICS_YEAR}", {}),
        "grants": (f"ipeds/sfa-ftft/{GRANT_YEAR}", grant_filters),
    }

    def chunk(job: tuple[str, list[int]]) -> tuple[str, list[dict]]:
        name, ids = job
        path, filters = endpoints[name]
        query = urllib.parse.urlencode({"unitid": ",".join(map(str, ids)), **filters}, safe=",")
        url, rows = f"{IPEDS_ROOT}/{path}/?{query}", []
        while url:
            payload = get_json(url, timeout=90)
            # Re-check the filters so an ignored parameter cannot substitute another population.
            rows += [row for row in payload["results"] if all(str(row.get(k)) == v for k, v in filters.items())]
            url = payload.get("next")
        return name, rows

    jobs = [(name, unitids[start:start + 150]) for name in endpoints for start in range(0, len(unitids), 150)]
    found: dict[str, dict[int, dict]] = {name: {} for name in endpoints}
    with ThreadPoolExecutor(max_workers=4) as pool:
        for name, rows in pool.map(chunk, jobs):
            found[name].update({int(row["unitid"]): row for row in rows})
    empty = [name for name, rows in found.items() if not rows]
    if empty:
        raise RuntimeError(f"IPEDS returned nothing for {', '.join(empty)}")
    return found


def whole(value) -> int | None:
    return None if value is None else int(round(value))


def ipeds_number(value) -> int | float | None:
    """IPEDS codes missing, not-applicable and suppressed as -1, -2, -3: never values."""
    if not isinstance(value, (int, float)) or value < 0:
        return None
    return int(value) if float(value).is_integer() else value


def athletics_division(name, other) -> str | None:
    """EADA classification to D1/D2/D3/NAIA. "Other" is read from its note, first division named."""
    text = other if name == "Other" else name
    if not isinstance(text, str):
        return None
    if "NAIA" in text.upper():
        return "NAIA"
    match = DIVISION.search(text)
    return f"D{len(match.group(1))}" if match else None


def squash(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.lower())


def nicknames(alias: str | None, name: str) -> list[str]:
    seen, kept = {squash(name)}, []
    for part in re.split(r"[|,;]|\s{2,}", alias or ""):
        part = re.sub(r"^(formerly( known as)?|f/?k/?a)\b[: ]*", "", part.strip(" .\"'()"), flags=re.I).strip()
        if 2 <= len(part) <= 60 and part.lower() not in ALIAS_JUNK and squash(part) and squash(part) not in seen:
            seen.add(squash(part))
            kept.append(part)
    return kept


def web_address(value) -> str | None:
    value = (value or "").strip()
    if "." not in value or " " in value:
        return None
    return value if re.match(r"https?://", value, re.I) else f"https://{value}"


def school_row(result: dict, ipeds: dict[str, dict[int, dict]]) -> dict:
    unitid = result["id"]
    state = result["school.state"]
    sector = "public" if result["school.ownership"] == 1 else "private"
    religion = result.get("school.religious_affiliation")
    religion = RELIGIONS.get(religion) if religion is not None else None
    carnegie = result.get("school.carnegie_basic")
    locale = result.get("school.locale") or 0

    row = {column: result.get(field) for column, field in DIRECT.items()}
    for column, value in row.items():
        if value is not None and column not in ("latitude", "longitude"):
            row[column] = round(value, 4) if column.endswith(("_rate", "_share", "_4yr")) else whole(value)
    # Federal files use 0 to mean nobody reported; a school with students admitted someone.
    if row["admission_rate"] == 0:
        row["admission_rate"] = None
    for low, high in files.SCORE_PAIRS:
        if row[low] is None or row[high] is None:
            row[low] = row[high] = None
        elif row[low] > row[high]:
            row[low], row[high] = row[high], row[low]

    # Net price is negative where grants exceed the cost of attendance. A family's cost
    # estimate bottoms out at zero, so it is floored here, once, for every consumer.
    prices = {"net_price": f"{COST}.cost.avg_net_price.{sector}"}
    prices |= {
        column: f"{COST}.cost.net_price.{sector}.by_income_level.{bracket}" for column, bracket in BRACKETS.items()
    }
    for column, field in prices.items():
        value = result.get(field)
        row[column] = None if value is None else max(0, whole(value))

    races = {
        label: round(value, 4)
        for key, label in RACE.items()
        if (value := result.get(f"{STUDENT}.student.demographics.race_ethnicity.{key}"))
    }
    mix = {
        key: round(value, 4)
        for key in PROGRAM_FAMILIES
        if (value := result.get(f"{STUDENT}.academics.program_percentage.{key}"))
    }
    focus = [
        label for label, applies in (
            ("hbcu", result.get("school.minority_serving.historically_black") == 1),
            ("hispanic_serving", races.get("hispanic", 0) >= HISPANIC_SERVING_SHARE),
            ("tribal", result.get("school.minority_serving.tribal") == 1),
            ("womens", result.get("school.women_only") == 1),
            ("religious", religion is not None),
        ) if applies
    ]
    eada = ipeds["athletics"].get(unitid, {})
    name = " ".join(result["school.name"].split())
    return {
        **row,
        "id": unitid,
        "name": name,
        "nicknames": nicknames(result.get("school.alias"), name),
        "city": result["school.city"].strip(),
        "state": state,
        "region": files.STATE_REGIONS.get(state),
        "control": sector,
        "setting": SETTINGS.get(locale // 10),
        "website": web_address(result.get("school.school_url")),
        "price_calculator_url": web_address(result.get("school.price_calculator_url")),
        "race_ethnicity": races,
        "open_admission": result.get("school.open_admissions_policy") == 1,
        "test_policy": TEST_POLICIES.get(result.get(f"{ADMISSIONS}.admissions.test_requirements"), "unknown"),
        "average_grant": ipeds_number(ipeds["grants"].get(unitid, {}).get("average_amount")),
        "student_faculty_ratio": ipeds_number(ipeds["ratio"].get(unitid, {}).get("student_faculty_ratio")),
        "housing": {1: True, 0: False}.get(ipeds["housing"].get(unitid, {}).get("oncampus_housing")),
        "athletics_division": athletics_division(
            eada.get("ath_classification_name"), eada.get("ath_classification_other")
        ),
        "research_level": {15: "very_high", 16: "high"}.get(carnegie),
        "focus": focus,
        "religious_affiliation": religion,
        "program_mix": mix,
    }


def program_tables(results: list[dict]) -> tuple[list[dict], list[dict]]:
    """Bachelor's programs: the catalogue and which school offers which.

    A program counts as offered if the school awarded it in either reported year or still
    publishes outcomes for it (UCLA's computer science earnings sit under code 1101 while
    its current degrees are reported under 1107).
    """
    catalogue: dict[str, dict] = {}
    offered: dict[tuple[int, str], dict] = {}
    for result in results:
        for program in result.get(PROGRAMS) or []:
            if program["credential"]["level"] != 3:
                continue
            code = program["code"]
            earnings = program["earnings"]["4_yr"]
            pay = whole(earnings.get("overall_median_earnings"))
            debt = whole(program["debt"]["staff_grad_plus"]["all"]["eval_inst"].get("median"))
            awards = program["counts"]
            if not (awards.get("ipeds_awards1") or awards.get("ipeds_awards2") or pay or debt):
                continue
            entry = catalogue.setdefault(
                code, {"cip4": code, "title": program["title"].rstrip("."), "earnings_national": None}
            )
            entry["earnings_national"] = entry["earnings_national"] or whole(
                earnings.get("overall_median_earnings_national")
            )
            row = offered.setdefault(
                (result["id"], code), {"school_id": result["id"], "cip4": code, "earnings": None, "debt": None}
            )
            row["earnings"] = row["earnings"] or pay
            row["debt"] = row["debt"] or debt
    return (
        [catalogue[code] for code in sorted(catalogue)],
        [offered[key] for key in sorted(offered)],
    )


def build(api_key: str) -> dict:
    results = [result for result in fetch_scorecard(api_key) if is_selected(result)]
    results.sort(key=lambda result: result["id"])
    ipeds = fetch_ipeds([result["id"] for result in results])
    programs, school_programs = program_tables(results)
    return {
        "meta": {
            "version": DATA_VERSION,
            "refreshed_at": datetime.now(UTC).replace(microsecond=0).isoformat(),
            "reporting_years": REPORTING_YEARS,
        },
        "schools": [school_row(result, ipeds) for result in results],
        "programs": programs,
        "school_programs": school_programs,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="fetch, validate and diff without writing")
    args = parser.parse_args()
    load_dotenv(files.REPO_ROOT / ".env")
    api_key = os.getenv("SCORECARD_API_KEY")
    if not api_key:
        raise SystemExit("Set SCORECARD_API_KEY (free from https://api.data.gov/signup) in the environment or .env.")

    try:
        new = build(api_key)
    except RuntimeError as error:
        raise SystemExit(f"Fetch failed: {error}") from None

    print(f"{len(new['schools'])} schools, {len(new['programs'])} programs, {len(new['school_programs'])} offerings")
    print("Empty share by column:")
    for name, share in files.null_shares(new["schools"]).items():
        print(f"  {name:26} {share:6.1%}")
    if (files.SEED_DIR / "dataset.json").exists():
        changes = files.diff(files.read_dataset(), new)
        print(f"Changes against the committed files: {len(changes)}")
        print("\n".join(f"  {line}" for line in changes))

    errors = files.validate(new)
    if errors:
        print("\n".join(errors[:50]), file=sys.stderr)
        raise SystemExit(f"{len(errors)} validation errors; nothing written.")
    if not args.check:
        files.write_dataset(new)
        print(f"Wrote {new['meta']['version']} to {files.SEED_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
