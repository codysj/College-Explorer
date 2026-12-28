"""The immutable school snapshot every request computes over (docs/decisions.md D8).

Everything that does not depend on the student is worked out once, here: percentiles, size
bands, how each major looks at each school, search names, and national medians.
"""

import csv
import json
import re
import unicodedata
from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field, fields, replace
from datetime import datetime
from pathlib import Path
from statistics import median
from typing import Any

from sqlalchemy.orm import Session

from repositories.schools import CorpusRows, SchoolRepository
from schemas.schools import NationalMedians
from schemas.student import Size

REFERENCE_DIR = Path(__file__).resolve().parents[3] / "data" / "reference"

INCOME_COLUMNS = {
    "0-30k": "net_price_0_30k",
    "30-48k": "net_price_30_48k",
    "48-75k": "net_price_48_75k",
    "75-110k": "net_price_75_110k",
    "110k+": "net_price_110k_plus",
}

# Metrics scored by standing among all schools, and whether a higher value is better.
PERCENTILE_METRICS = {
    "graduation_rate": True,
    "graduation_rate_4yr": True,
    "retention_rate": True,
    "student_faculty_ratio": False,
    "median_earnings": True,
    "median_debt": False,
    "majors_offered": True,
}


STATE_NAMES = {
    "AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas", "CA": "California", "CO": "Colorado",
    "CT": "Connecticut", "DE": "Delaware", "FL": "Florida", "GA": "Georgia", "HI": "Hawaii", "ID": "Idaho",
    "IL": "Illinois", "IN": "Indiana", "IA": "Iowa", "KS": "Kansas", "KY": "Kentucky", "LA": "Louisiana",
    "ME": "Maine", "MD": "Maryland", "MA": "Massachusetts", "MI": "Michigan", "MN": "Minnesota", "MS": "Mississippi",
    "MO": "Missouri", "MT": "Montana", "NE": "Nebraska", "NV": "Nevada", "NH": "New Hampshire", "NJ": "New Jersey",
    "NM": "New Mexico", "NY": "New York", "NC": "North Carolina", "ND": "North Dakota", "OH": "Ohio",
    "OK": "Oklahoma", "OR": "Oregon", "PA": "Pennsylvania", "RI": "Rhode Island", "SC": "South Carolina",
    "SD": "South Dakota", "TN": "Tennessee", "TX": "Texas", "UT": "Utah", "VT": "Vermont", "VA": "Virginia",
    "WA": "Washington", "WV": "West Virginia", "WI": "Wisconsin", "WY": "Wyoming", "DC": "Washington, DC",
    "PR": "Puerto Rico", "GU": "Guam", "VI": "Virgin Islands", "AS": "American Samoa",
    "MP": "Northern Mariana Islands",
}

# Two-digit federal code -> (key in School.program_mix, plain name). Degree shares are published by
# broad field only, so "how big a deal is this subject here" is answered at that level.
FIELDS = {
    "01": ("agriculture", "agriculture"), "03": ("resources", "environment and natural resources"),
    "04": ("architecture", "architecture"), "05": ("ethnic_cultural_gender", "area and gender studies"),
    "09": ("communication", "communication"), "10": ("communications_technology", "media technology"),
    "11": ("computer", "computing"), "12": ("personal_culinary", "culinary and personal services"),
    "13": ("education", "education"), "14": ("engineering", "engineering"),
    "15": ("engineering_technology", "engineering technology"), "16": ("language", "languages"),
    "19": ("family_consumer_science", "family and consumer sciences"), "22": ("legal", "legal studies"),
    "23": ("english", "English"), "24": ("humanities", "liberal arts and humanities"),
    "26": ("biological", "biology"), "27": ("mathematics", "math and statistics"),
    "29": ("military", "military technology"), "30": ("multidiscipline", "interdisciplinary studies"),
    "31": ("parks_recreation_fitness", "fitness and recreation"),
    "38": ("philosophy_religious", "philosophy and religion"),
    "39": ("theology_religious_vocation", "theology"), "40": ("physical_science", "physical sciences"),
    "41": ("science_technology", "science technology"), "42": ("psychology", "psychology"),
    "43": ("security_law_enforcement", "criminal justice and security"),
    "44": ("public_administration_social_service", "public service and social work"),
    "45": ("social_science", "social sciences"), "46": ("construction", "construction"),
    "49": ("transportation", "transportation"), "50": ("visual_performing", "visual and performing arts"),
    "51": ("health", "health"), "52": ("business_marketing", "business"), "54": ("history", "history"),
}


@dataclass(frozen=True, slots=True)
class Program:
    cip4: str
    title: str
    major: str | None
    earnings: int | None
    earnings_national: int | None
    debt: int | None


@dataclass(frozen=True, slots=True)
class Major:
    slug: str
    label: str
    family: str
    cip4: tuple[str, ...]
    synonyms: tuple[str, ...]
    # Codes (or their first digits) some schools report this major under instead: Princeton's biology is
    # "Ecology" and "Molecular Biology". They count only when a school has none of the codes above.
    also: tuple[str, ...] = ()
    # Broader codes that may or may not contain it. Berkeley reports its whole business school as one
    # degree, so its silence about finance is neither a yes nor a no.
    general: tuple[str, ...] = ()
    # Every code counts equally: "engineering" and "business" mean all of them.
    umbrella: bool = False

    @property
    def spoken(self) -> str:
        """For use inside a sentence: "Engineering (any type)" is a menu entry."""
        return self.label.split(" (")[0]

    @property
    def field(self) -> tuple[str, str]:
        """Where the major usually belongs. A school that teaches it may file it elsewhere: see MajorResult."""
        return FIELDS[self.cip4[0][:2]]


@dataclass(frozen=True, slots=True)
class MajorResult:
    """One student-facing major at one school."""

    earnings: int | None
    earnings_national: int | None
    debt: int | None
    # (program_mix key, name) of the broad field this school files it under, which varies: cybersecurity
    # is computing at one school and criminal justice at the next.
    field: tuple[str, str]


@dataclass(frozen=True, slots=True)
class School:
    """A row of the schools table, plus what can be derived from it. None means not published."""

    id: int
    name: str
    nicknames: tuple[str, ...]
    city: str
    state: str
    region: str
    latitude: float | None
    longitude: float | None
    control: str
    setting: str | None
    website: str | None
    price_calculator_url: str | None
    undergraduates: int | None
    women_share: float | None
    first_generation_share: float | None
    pell_share: float | None
    race_ethnicity: Mapping[str, float]
    admission_rate: float | None
    open_admission: bool
    test_policy: str
    sat_reading_25: int | None
    sat_reading_75: int | None
    sat_math_25: int | None
    sat_math_75: int | None
    act_25: int | None
    act_75: int | None
    cost_of_attendance: int | None
    tuition_in_state: int | None
    tuition_out_of_state: int | None
    net_price: int | None
    net_price_0_30k: int | None
    net_price_30_48k: int | None
    net_price_48_75k: int | None
    net_price_75_110k: int | None
    net_price_110k_plus: int | None
    average_grant: int | None
    median_debt: int | None
    graduation_rate: float | None
    graduation_rate_4yr: float | None
    retention_rate: float | None
    median_earnings: int | None
    student_faculty_ratio: float | None
    housing: bool | None
    athletics_division: str | None
    research_level: str | None
    focus: tuple[str, ...]
    religious_affiliation: str | None
    program_mix: Mapping[str, float]

    # Derived in build_corpus.
    slug: str = ""
    size: Size | None = None
    programs: tuple[Program, ...] = ()
    majors: Mapping[str, MajorResult] = field(default_factory=dict)
    majors_offered: int | None = None
    # 0 to 100, already flipped so that higher is always better for the student.
    percentiles: Mapping[str, float] = field(default_factory=dict)
    # How prominent each broad field is here, 0 to 100: share of degrees and number of graduates,
    # each ranked among the schools that teach it, then averaged.
    field_standing: Mapping[str, float] = field(default_factory=dict)
    # Normalized name first, then nicknames, then the city.
    search_names: tuple[str, ...] = ()
    search_city: str = ""

    @property
    def admits(self) -> float | None:
        """Open-admission schools rarely publish a rate, but the policy itself answers the question."""
        return 1.0 if self.admission_rate is None and self.open_admission else self.admission_rate

    @property
    def sat_range(self) -> tuple[int, int] | None:
        """Section quartiles added together: the usual approximation, since totals are not published."""
        parts = (self.sat_reading_25, self.sat_math_25, self.sat_reading_75, self.sat_math_75)
        if None in parts:
            return None
        return parts[0] + parts[1], parts[2] + parts[3]  # type: ignore[operator]

    @property
    def act_range(self) -> tuple[int, int] | None:
        return None if self.act_25 is None or self.act_75 is None else (self.act_25, self.act_75)


@dataclass(frozen=True)
class Corpus:
    version: str
    refreshed_at: datetime
    reporting_years: Mapping[str, str]
    schools: tuple[School, ...]
    by_id: Mapping[int, School]
    majors: Mapping[str, Major]
    # Major -> the national median for its main program, shown when a school's own is unpublished.
    major_earnings_national: Mapping[str, int | None]
    program_count: int
    zip3: Mapping[str, tuple[float, float]]
    national: NationalMedians
    # Sorted published prices per income bracket ("average" for all aided students), to place one
    # student's estimate among every college's.
    prices: Mapping[str, tuple[int, ...]]
    # The same prices divided by graduation rate.
    prices_per_graduate: Mapping[str, tuple[float, ...]]


@dataclass(frozen=True, eq=False, slots=True)
class ByIdentity:
    """A cache key for work done once per corpus. A Corpus holds dicts, so it cannot be hashed itself."""

    value: Corpus

    def __hash__(self) -> int:
        return id(self.value)

    def __eq__(self, other: object) -> bool:
        return isinstance(other, ByIdentity) and other.value is self.value


STORED_FIELDS = tuple(f.name for f in fields(School))[: [f.name for f in fields(School)].index("slug")]

_ABBREVIATIONS = {
    "st": "saint", "univ": "university", "coll": "college", "inst": "institute",
    "mt": "mount", "ft": "fort", "u": "university",
}


def normalize(text: str, expand: bool = True) -> str:
    """One spelling for matching: "St. John's Univ." and "saint johns university" become equal."""
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    ascii_text = ascii_text.replace("&", " and ").replace("'", "")
    words = re.findall(r"[a-z0-9]+", ascii_text)
    return " ".join(_ABBREVIATIONS.get(word, word) if expand else word for word in words)


def spellings(query: str) -> tuple[str, ...]:
    """The ways a half-typed query could be meant: "ohio st" is on its way to "state", "st olaf" is a saint."""
    return tuple(dict.fromkeys(text for text in (normalize(query), normalize(query, expand=False)) if text))


_INSTITUTION = re.compile(r"(?:University|College|Institute|Institute of Technology|Center)$")


def display_names(official: Sequence[str]) -> dict[str, str]:
    """Federal names as people write them: "University of California, Los Angeles", "Ohio State University".

    A hyphen becomes a comma only when what comes before it is an institution on its own: it ends
    like one, or other schools share it. That leaves Winston-Salem and Urbana-Champaign alone.
    """
    prefixes = Counter(name.rpartition("-")[0] or name for name in official)
    shown = {}
    for name in official:
        if "-Penn State " in name:
            shown[name] = name.partition("-")[2]  # "Penn State Altoona" already names the system.
            continue
        system, _, campus = name.rpartition("-")
        separate = system and (_INSTITUTION.search(system) or prefixes[system] > 1)
        shown[name] = re.sub(r"\bA & M\b", "A&M", f"{system}, {campus}" if separate else name)

    short = {name: re.sub(r"[-, ]+Main(?: Campus)?$", "", text) for name, text in shown.items()}
    taken = Counter(short.values())
    return {name: text if taken[text] == 1 else shown[name] for name, text in short.items()}


def slugify(name: str) -> str:
    ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", ascii_name.replace("&", " and ").replace("'", "")).strip("-")


def size_band(undergraduates: int | None) -> Size | None:
    if undergraduates is None:
        return None
    return "small" if undergraduates < 3_000 else "medium" if undergraduates < 10_000 else "large"


def percentile(ordered: Sequence[float], value: float) -> float:
    """Mid-rank position of value in a sorted list, 0 to 100, so ties share one score."""
    if not ordered:
        return 50.0
    return 50.0 * (bisect_left(ordered, value) + bisect_right(ordered, value)) / len(ordered)


def load_majors(path: Path = REFERENCE_DIR / "majors.json") -> dict[str, Major]:
    entries = json.loads(path.read_text(encoding="utf-8"))
    return {
        entry["slug"]: Major(
            slug=entry["slug"],
            label=entry["label"],
            family=entry["family"],
            cip4=tuple(entry["cip4"]),
            synonyms=tuple(entry["synonyms"]),
            also=tuple(entry.get("also", ())),
            general=tuple(entry.get("general", ())),
            umbrella=entry.get("umbrella", False),
        )
        for entry in entries
    }


def load_zip3(path: Path = REFERENCE_DIR / "zip3.csv") -> list[dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as file:
        return list(csv.DictReader(file))


def load_nicknames(path: Path = REFERENCE_DIR / "nicknames.json") -> dict[int, list[str]]:
    """What students type for well-known colleges where the federal list has little or nothing."""
    entries = json.loads(path.read_text(encoding="utf-8"))
    return {int(school_id): entry["nicknames"] for school_id, entry in entries.items()}


def build_corpus(
    rows: CorpusRows,
    majors: Mapping[str, Major],
    zip3: Iterable[Mapping[str, Any]] = (),
    nicknames: Mapping[int, list[str]] | None = None,
) -> Corpus:
    titles = {row["cip4"]: row for row in rows.programs}
    major_of = {cip4: major.slug for major in reversed(majors.values()) for cip4 in major.cip4}
    offered: dict[int, list[Program]] = defaultdict(list)
    for row in rows.school_programs:
        program = titles[row["cip4"]]
        offered[row["school_id"]].append(
            Program(
                cip4=row["cip4"],
                title=program["title"],
                major=major_of.get(row["cip4"]),
                earnings=row["earnings"],
                earnings_national=program["earnings_national"],
                debt=row["debt"],
            )
        )

    names = display_names([row["name"] for row in rows.schools])
    schools = [
        _derive(row, names[row["name"]], offered.get(row["id"], []), majors, (nicknames or {}).get(row["id"], []))
        for row in rows.schools
    ]
    schools = _with_percentiles(schools)
    return Corpus(
        version=rows.version,
        refreshed_at=rows.refreshed_at,
        reporting_years=rows.reporting_years,
        schools=tuple(schools),
        by_id={school.id: school for school in schools},
        majors=majors,
        major_earnings_national={
            slug: next((titles[c]["earnings_national"] for c in major.cip4 if c in titles and titles[c]["earnings_national"]), None)
            for slug, major in majors.items()
        },
        program_count=len(rows.school_programs),
        zip3={row["zip3"]: (float(row["latitude"]), float(row["longitude"])) for row in zip3},
        national=_national_medians(schools),
        prices={
            basis: tuple(sorted(max(p, 0) for s in schools if (p := getattr(s, column)) is not None))
            for basis, column in _price_columns().items()
        },
        prices_per_graduate={
            basis: tuple(sorted(
                max(p, 0) / s.graduation_rate
                for s in schools
                if (p := getattr(s, column)) is not None and s.graduation_rate
            ))
            for basis, column in _price_columns().items()
        },
    )


def corpus_from(rows: CorpusRows) -> Corpus:
    """The full corpus: a release from the database or from the CSV files, plus the reference data."""
    return build_corpus(rows, load_majors(), load_zip3(), load_nicknames())


def load_corpus(db: Session) -> Corpus:
    return corpus_from(SchoolRepository(db).load())


def _price_columns() -> dict[str, str]:
    return {"average": "net_price", **INCOME_COLUMNS}


def _derive(
    row: Mapping[str, Any], name: str, programs: list[Program], majors: Mapping[str, Major], extra_nicknames: list[str]
) -> School:
    stored = {field: row[field] for field in STORED_FIELDS} | {"name": name}
    # Curated first; the federal list repeats some of them with different punctuation.
    # The release has "NA" turned into "null" inside a few names ("USnull"). Those are not names.
    published = [nickname for nickname in row["nicknames"] or () if "null" not in nickname]
    unique = {normalize(nickname): nickname for nickname in reversed((*extra_nicknames, *published))}
    stored["nicknames"] = tuple(reversed(unique.values()))
    stored["focus"] = tuple(row["focus"] or ())
    programs = sorted(programs, key=lambda p: (p.earnings is None, -(p.earnings or 0), p.title))
    by_major = _major_results(programs, majors)
    # The federal spelling stays searchable next to the one we show.
    searchable = [normalize(text) for text in (name, row["name"], *stored["nicknames"])]
    return School(
        **stored,
        slug=slugify(name),
        size=size_band(row["undergraduates"]),
        programs=tuple(programs),
        majors=by_major,
        # No program rows means the school did not report, not that it teaches nothing.
        majors_offered=len(by_major) or None,
        search_names=tuple(dict.fromkeys(text for text in searchable if text)),
        search_city=normalize(row["city"]),
    )


def _major_results(programs: list[Program], majors: Mapping[str, Major]) -> dict[str, MajorResult]:
    at_school = {program.cip4: program for program in programs}
    results = {}
    for slug, major in majors.items():
        # A major can span several federal codes, listed most typical first. The first with published
        # earnings speaks for the major: a median cannot be averaged across programs without counts.
        if major.umbrella:
            matches = [p for p in programs if p.cip4.startswith(major.cip4 + major.also)]
            published = [p for p in matches if p.earnings is not None]
            matches = published[len(published) // 2 :] + matches  # The middle earner stands for the field.
        else:
            matches = [at_school[cip4] for cip4 in major.cip4 if cip4 in at_school]
            matches = matches or [at_school[cip4] for cip4 in major.also if cip4 in at_school]
        if matches:
            best = next((p for p in matches if p.earnings is not None), matches[0])
            results[slug] = MajorResult(best.earnings, best.earnings_national, best.debt, FIELDS[best.cip4[:2]])
    return results


def _with_percentiles(schools: list[School]) -> list[School]:
    ordered = {
        name: sorted(v for s in schools if (v := getattr(s, name)) is not None) for name in PERCENTILE_METRICS
    }
    shares: dict[str, list[float]] = defaultdict(list)
    counts: dict[str, list[float]] = defaultdict(list)
    for school in schools:
        for key, share in school.program_mix.items():
            shares[key].append(share)
            counts[key].append(share * (school.undergraduates or 0))
    for values in (*shares.values(), *counts.values()):
        values.sort()

    result = []
    for school in schools:
        standing = {
            key: (percentile(shares[key], share) + percentile(counts[key], share * (school.undergraduates or 0))) / 2
            for key, share in school.program_mix.items()
        }
        scores = {}
        for name, higher_is_better in PERCENTILE_METRICS.items():
            value = getattr(school, name)
            if value is not None:
                position = percentile(ordered[name], value)
                scores[name] = position if higher_is_better else 100 - position
        result.append(replace(school, percentiles=scores, field_standing=standing))
    return result


def _national_medians(schools: list[School]) -> NationalMedians:
    values = {}
    for name in NationalMedians.model_fields:
        values[name] = median(v for s in schools if (v := getattr(s, name)) is not None)
    return NationalMedians(**{
        name: round(value) if NationalMedians.model_fields[name].annotation is int else round(value, 4)
        for name, value in values.items()
    })
