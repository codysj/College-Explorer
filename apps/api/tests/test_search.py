"""Filtering, sorting, paging, and typeahead."""

import json

import pytest

from ingestion.dataset import REFERENCE_DIR
from repositories.schools import CorpusRows
from schemas.search import SearchFilters, SearchRequest, SearchResponse
from schemas.student import StudentProfile
from services.corpus import Corpus, display_names, normalize, size_band
from services.search import UnknownCity, search, suggest


def find(corpus: Corpus, student: dict | None = None, **request) -> SearchResponse:
    filters = {k: request.pop(k) for k in list(request) if k in SearchFilters.model_fields}
    return search(corpus, SearchRequest(
        filters=filters, student=None if student is None else StudentProfile(**student), **{"page_size": 60, **request}
    ))


@pytest.mark.parametrize(("undergraduates", "band"), [(2_999, "small"), (3_000, "medium"), (9_999, "medium"), (10_000, "large"), (None, None)])
def test_size_band_edges(undergraduates, band) -> None:
    assert size_band(undergraduates) == band


def test_without_a_student_there_is_no_fit_and_big_schools_lead(corpus: Corpus) -> None:
    result = find(corpus)
    assert result.total == len(corpus.schools)
    assert all(card.fit is None for card in result.results)
    sizes = [card.undergraduates for card in result.results]
    assert sizes == sorted(sizes, reverse=True)


def test_filters_narrow_together(corpus: Corpus) -> None:
    result = find(corpus, states=["OH", "MI"], controls=["public"], major="nursing", min_graduation_rate=0.6)
    assert result.total
    for card in result.results:
        school = corpus.by_id[card.school_id]
        assert school.state in {"OH", "MI"} and school.control == "public"
        assert "nursing" in school.majors and school.graduation_rate >= 0.6


def test_focus_means_all_of_them(corpus: Corpus) -> None:
    both = find(corpus, focus=["hbcu", "womens"])
    assert "Spelman College" in {card.name for card in both.results}
    assert all({"hbcu", "womens"} <= set(corpus.by_id[card.school_id].focus) for card in both.results)


def test_cost_filter_uses_this_students_estimate(corpus: Corpus) -> None:
    ohioan = find(corpus, {"home_state": "OH"}, name="ohio state university", max_cost=20_000)
    texan = find(corpus, {"home_state": "TX"}, name="ohio state university", max_cost=20_000)
    assert "Ohio State University" in {c.name for c in ohioan.results}
    assert "Ohio State University" not in {c.name for c in texan.results}


def test_schools_without_the_data_are_left_out_and_counted(corpus: Corpus) -> None:
    unpublished = sum(s.graduation_rate is None for s in corpus.schools)
    result = find(corpus, min_graduation_rate=0.0)
    assert result.excluded_for_missing_data == unpublished > 0
    assert result.total + unpublished == len(corpus.schools)
    # A school ruled out by something known is not "missing data".
    assert find(corpus, min_graduation_rate=0.0, states=["DE"]).excluded_for_missing_data <= 2


def test_distance_needs_a_home(corpus: Corpus) -> None:
    near = find(corpus, {"home_zip3": "432"}, max_distance_miles=50, sort="distance")
    distances = [card.distance_miles for card in near.results]
    assert distances and max(distances) <= 50 and distances == sorted(distances)
    nowhere = find(corpus, max_distance_miles=50)
    assert (nowhere.total, nowhere.excluded_for_missing_data) == (0, len(corpus.schools))


def test_near_a_city_is_a_radius_that_crosses_state_lines(corpus: Corpus) -> None:
    around = find(corpus, near="Boston, MA", near_miles=60)
    names = {card.name for card in around.results}
    assert {"Harvard University", "Boston University", "Brown University"} <= names
    assert "Brown University" not in {card.name for card in find(corpus, near="Boston, MA").results}
    assert find(corpus, near="boston").total == find(corpus, near="Boston, MA").total
    assert find(corpus, near="Springfield, IL").total and find(corpus, near="Springfield, IL").results[0].state == "IL"
    for nowhere in ("Gotham, NJ", "Boston, OH", " "):
        with pytest.raises(UnknownCity):
            find(corpus, near=nowhere)


@pytest.mark.parametrize(
    ("sort", "read", "descending"),
    [("cost", lambda c: c.cost.amount, False), ("earnings", lambda c: c.median_earnings, True),
     ("graduation_rate", lambda c: c.graduation_rate, True), ("admission_rate", lambda c: c.admission_rate, True),
     ("size", lambda c: c.undergraduates, True), ("name", lambda c: c.name.lower(), False)],
)
def test_sorts_start_in_the_useful_direction_and_unknowns_stay_last(corpus: Corpus, sort, read, descending) -> None:
    for flip in (False, True):
        direction = descending != flip
        cards = []
        for page in range(1, 5):
            request = {"descending": direction} if flip else {}
            cards += find(corpus, states=["PR", "NY"], sort=sort, page=page, **request).results
        values = [read(card) for card in cards if not (sort == "admission_rate" and corpus.by_id[card.school_id].open_admission)]
        known = [v for v in values if v is not None]
        assert known == sorted(known, reverse=direction)
        assert all(v is None for v in values[len(known):])


def test_pages_cover_everything_once(corpus: Corpus) -> None:
    student = {"home_state": "MA", "sat": 1300}
    pages = [find(corpus, student, states=["MA"], page=n, page_size=20) for n in range(1, 6)]
    ids = [card.school_id for page in pages for card in page.results]
    assert len(ids) == len(set(ids)) == pages[0].total
    assert find(corpus, student, states=["MA"], page=99).results == []


def test_points_cover_every_match_not_just_the_page(corpus: Corpus) -> None:
    result = find(corpus, {"home_state": "OH"}, states=["OH"], page_size=5, include_points=True)
    assert len(result.results) == 5 and len(result.points) == result.total
    assert not find(corpus, states=["OH"]).points
    assert result.home is None, "a state is not a point on the map"
    home = find(corpus, {"home_zip3": "432"}, include_points=True).home
    assert (home.latitude, home.longitude) == pytest.approx((40.0, -83.0), abs=0.2)
    assert find(corpus, {"home_zip3": "432"}).home is None


def test_unknown_major_in_a_saved_profile_is_ignored_but_in_a_filter_matches_nothing(corpus: Corpus) -> None:
    assert find(corpus, {"major": "alchemy"}).total == len(corpus.schools)
    assert find(corpus, major="alchemy").total == 0


# Typeahead


@pytest.mark.parametrize(
    ("typed", "first"),
    [
        ("ucla", "University of California, Los Angeles"),
        ("UCLA ", "University of California, Los Angeles"),
        ("mit", "Massachusetts Institute of Technology"),
        ("uva", "University of Virginia"),
        ("penn state", "Pennsylvania State University"),
        ("penn", "University of Pennsylvania"),
        ("cal poly", "California Polytechnic State University, San Luis Obispo"),
        ("umich", "University of Michigan, Ann Arbor"),
        ("u of m", "University of Michigan, Ann Arbor"),
        ("texas a&m", "Texas A&M University, College Station"),
        ("texas a and m", "Texas A&M University, College Station"),
        ("univ of washington", "University of Washington, Seattle Campus"),
        ("st olaf", "St Olaf College"),
        ("st. olaf", "St Olaf College"),
        ("penn st", "Pennsylvania State University"),
        ("st johns", "St. John's University, New York"),
        ("saint louis", "Saint Louis University"),
        ("ohio state university-main campus", "Ohio State University"),
        ("saint olaf", "St Olaf College"),
        ("st. john's", "St. John's University, New York"),
        ("ohio st", "Ohio State University"),
        ("mount st", "Mount St. Mary's University"),
        ("harv", "Harvard University"),
        ("georgia tech", "Georgia Institute of Technology"),
        ("ole miss", "University of Mississippi"),
        ("osu", "Ohio State University"),
        ("bc", "Boston College"),
    ],
)
def test_suggest_finds_what_students_type(corpus: Corpus, typed: str, first: str) -> None:
    assert suggest(corpus, typed, 8)[0].name == first


@pytest.mark.parametrize(
    ("typed", "expected"),
    [
        ("osu", {"Ohio State University", "Oklahoma State University", "Oregon State University"}),
        ("usc", {"University of Southern California", "University of South Carolina, Columbia"}),
        ("um", {"University of Michigan, Ann Arbor", "University of Miami"}),
    ],
)
def test_ambiguous_nicknames_offer_every_candidate_largest_first(corpus: Corpus, typed: str, expected: set[str]) -> None:
    found = [corpus.by_id[s.school_id] for s in suggest(corpus, typed, 8)]
    candidates = [s for s in found if typed in {normalize(n) for n in s.nicknames}]
    assert expected <= {s.name for s in candidates}
    assert [s.undergraduates for s in candidates] == sorted((s.undergraduates for s in candidates), reverse=True)


def test_suggest_survives_nonsense(corpus: Corpus) -> None:
    for typed in ("", "   ", "...", "zzzzzz", "%"):
        assert suggest(corpus, typed, 8) == []
    assert len(suggest(corpus, "university", 3)) == 3


def test_names_read_as_people_write_them() -> None:
    official = [
        "Ohio State University-Main Campus", "Ohio State University-Lima Campus", "University of Akron Main Campus",
        "University of California-Davis", "University of California-Irvine", "University of New Hampshire-Main Campus",
        "Pennsylvania State University-Penn State Altoona", "Texas A & M University-Corpus Christi",
        # Hyphens that belong to the name
        "Winston-Salem State University", "University of Illinois Urbana-Champaign", "Embry-Riddle Aeronautical University-Prescott",
        # Shortening these would leave two schools with one name
        "Bethel University-Main Campus", "Bethel University",
    ]
    assert list(display_names(official).values()) == [
        "Ohio State University", "Ohio State University, Lima Campus", "University of Akron",
        "University of California, Davis", "University of California, Irvine", "University of New Hampshire",
        "Penn State Altoona", "Texas A&M University, Corpus Christi",
        "Winston-Salem State University", "University of Illinois Urbana-Champaign", "Embry-Riddle Aeronautical University, Prescott",
        "Bethel University, Main Campus", "Bethel University",
    ]


def test_curated_nicknames_belong_to_the_schools_they_name(corpus: Corpus, rows: CorpusRows) -> None:
    official = {row["id"]: row["name"] for row in rows.schools}
    entries = json.loads((REFERENCE_DIR / "nicknames.json").read_text(encoding="utf-8"))
    assert len(entries) >= 100
    for unitid, entry in entries.items():
        school = corpus.by_id[int(unitid)]
        assert official[school.id] == entry["name"]
        assert {normalize(n) for n in entry["nicknames"]} <= {normalize(n) for n in school.nicknames}


def test_no_nickname_is_a_data_error(corpus: Corpus) -> None:
    assert not [name for school in corpus.schools for name in school.nicknames if "null" in name]
    assert "USNA" in corpus.by_id[164155].nicknames


@pytest.mark.parametrize(
    ("major", "schools"),
    [
        ("business", ["Santa Clara University", "Cornell University", "Butler University", "Wofford College",
                      "University of Portland", "University of Virginia"]),
        ("biology", ["Princeton University", "Colorado School of Mines"]),
        ("psychology", ["University of North Carolina at Chapel Hill", "United States Military Academy"]),
        ("computer-engineering", ["Rice University"]),
        ("cybersecurity", ["Purdue University"]),
        ("biochemistry", ["Harvard University", "University of California, Berkeley"]),
    ],
)
def test_a_major_reported_under_another_code_still_counts(corpus: Corpus, major: str, schools: list[str]) -> None:
    by_name = {school.name: school for school in corpus.schools}
    assert [name for name in schools if major not in by_name[name].majors] == []


@pytest.mark.parametrize(
    ("field", "major"),
    [("business_marketing", "business"), ("biological", "biology"), ("psychology", "psychology"), ("english", "english"),
     ("history", "history"), ("mathematics", "mathematics"), ("engineering", "general-engineering"), ("education", "elementary-education")],
)
def test_schools_that_specialize_in_a_field_offer_its_main_major(corpus: Corpus, field: str, major: str) -> None:
    """A tenth of a school's degrees are in the field, so saying it does not teach it is our mistake."""
    failing = [s.name for s in corpus.schools if s.programs and s.program_mix.get(field, 0) >= 0.10 and major not in s.majors]
    assert len(failing) <= 6, failing
