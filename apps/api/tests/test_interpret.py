"""Phrases to filters (docs/decisions.md D6). One table: what is typed, and the filters it becomes."""

import time

import pytest

from schemas.search import SearchRequest
from services.corpus import Corpus
from services.interpret import IVY_LEAGUE, NOT_USED, interpret
from services.search import search

SOUTH = ["AL", "AR", "DC", "DE", "FL", "GA", "KY", "LA", "MD", "MS", "NC", "OK", "SC", "TN", "TX", "VA", "WV"]

PHRASES = {
    "nursing in Ohio under 20k": {"major": "nursing", "states": ["OH"], "max_cost": 20_000},
    "NURSING IN OHIO": {"major": "nursing", "states": ["OH"]},
    "i want to study business in texas under $15,000 a year": {"major": "business", "states": ["TX"], "max_cost": 15_000},
    "less than $25,000": {"max_cost": 25_000},
    "big state university in Ohio": {"sizes": ["large"], "controls": ["public"], "states": ["OH"]},
    # Liberal arts is a kind of college unless someone says major or degree
    "small liberal arts college in vermont": {"sizes": ["small"], "controls": ["private"], "states": ["VT"]},
    "small liberal arts near boston": {"sizes": ["small"], "controls": ["private"], "near": "Boston, MA"},
    "major in liberal arts": {"major": "liberal-arts"},
    "liberal arts degree": {"major": "liberal-arts"},
    # Two-letter codes that are also words
    "psychology or biology in oregon": {"major": "psychology", "states": ["OR"]},
    "nursing in PA": {"major": "nursing", "states": ["PA"]},
    "schools in ma": {"states": ["MA"]},
    "is it good for math": {"major": "mathematics"},
    "IT": {"major": "information-technology"},
    "colleges near me": {"max_distance_miles": 100},
    # Places inside other places
    "nursing in west virginia": {"major": "nursing", "states": ["WV"]},
    "colleges in new mexico": {"states": ["NM"]},
    "washington dc": {"states": ["DC"]},
    "nursing in western washington": {"major": "nursing", "states": ["WA"]},
    "kansas city": {"name": "kansas city"},
    "colleges in Ohio": {"states": ["OH"]},
    "Ohio": {"states": ["OH"]},
    # Cities are a radius, because many of a city's colleges sit just outside it
    "colleges in boston": {"near": "Boston, MA"},
    "nursing near columbus ohio": {"major": "nursing", "near": "Columbus, OH"},
    "near springfield, il": {"near": "Springfield, IL"},
    "near new york": {"near": "New York, NY"},
    "within 50 miles of chicago": {"near": "Chicago, IL", "near_miles": 50},
    "CS degree in the Bay Area": {"major": "computer-science", "near": "San Francisco, CA", "near_miles": 50},
    "ohio or michigan": {"states": ["OH", "MI"]},
    "test optional schools in new england": {"test_optional": True, "states": ["CT", "ME", "MA", "NH", "RI", "VT"]},
    "mid-size public universities in the south": {"sizes": ["medium"], "controls": ["public"], "states": SOUTH},
    "catholic college in the midwest": {"focus": ["religious"], "regions": ["Midwest"]},
    # School names win over the states and majors inside them
    "university of michigan": {"name": "university of michigan"},
    "nursing at ohio state": {"name": "ohio state", "major": "nursing"},
    "washington state": {"name": "washington state"},
    "georgia tech": {"name": "georgia tech"},
    "ucla": {"name": "ucla"},
    "ohio st": {"name": "ohio st"},
    "nursing at penn st": {"name": "penn st", "major": "nursing"},
    "boston college": {"name": "boston college"},
    "texas tech": {"name": "texas tech"},
    "miami university": {"name": "miami university"},
    "boston": {"name": "boston"},
    # Rates, sizes, and settings
    "graduation rate over 80%": {"min_graduation_rate": 0.8},
    "80% graduation rate": {"min_graduation_rate": 0.8},
    "acceptance rate under 20%": {"max_admission_rate": 0.2},
    "easy to get into engineering schools": {"min_admission_rate": 0.6, "major": "general-engineering"},
    "under 3000 students in maine": {"sizes": ["small"], "states": ["ME"]},
    "college town": {"settings": ["town"]},
    "rural colleges in montana": {"settings": ["rural"], "states": ["MT"]},
    "hbcu with nursing": {"focus": ["hbcu"], "major": "nursing"},
    "ivy league": {"school_ids": IVY_LEAGUE},
    # Longest major wins
    "computer engineering": {"major": "computer-engineering"},
    "tech-focused school in Georgia": {"major": "computer-science", "states": ["GA"]},
    # "Not" is never read as its opposite. What is set aside ends where the next wish starts
    "not in Texas": {},
    "nursing not in Texas under 20k": {"major": "nursing", "max_cost": 20_000},
    "nursing but not in texas": {"major": "nursing"},
    "not in texas, oklahoma, or arkansas": {},
    "not in western washington": {},
    "outside of california": {},
    "not near Boston": {},
    "anywhere but Boston College": {},
    "not georgia tech": {},
    "anything except engineering": {},
    "undecided, not nursing or biology": {},
    "not hbcu": {},
    "private, not religious, nursing": {"controls": ["private"], "major": "nursing"},
    "not a religious school in Ohio": {"states": ["OH"]},
    "not competitive": {"min_admission_rate": 0.6},
    "not too selective": {"min_admission_rate": 0.6},
    "not hard to get into": {"min_admission_rate": 0.6},
    "not too far from boston": {"near": "Boston, MA"},
    "not far from home": {"max_distance_miles": 100},
    "test scores not required": {"test_optional": True},
    # Numbers that are not the most a student can pay
    "admits under 25%": {"max_admission_rate": 0.25},
    "graduation rate below 40%": {},
    "below 40% graduation rate": {},
    "under 25%": {},
    "at least 30k": {},
    "over 20k": {},
    "20k or more": {},
    "SAT under 1100": {},
    "ACT below 20": {},
    "income under 40k": {},
    "nursing, family income of 60k": {"major": "nursing"},
    "income between 40k and 50k": {},
    "income 40k and 20k budget": {"max_cost": 20_000},
    "salary over 70k": {},
    "salary between 50k and 70k": {},
    "over 10k students": {},
    "class size under 20": {},
    "under 3 hours from boston": {},
    # and numbers that are
    "under 10k per semester": {"max_cost": 20_000},
    "under $900 a month": {"max_cost": 10_800},
    "between 10k and 20k": {"max_cost": 20_000},
    "under 20k and 4 year": {"max_cost": 20_000},
    "we can pay up to 20k": {"max_cost": 20_000},
    # Nothing to filter on
    "undecided": {},
    "colleges with 1200 sat": {},
    "hogwarts": {},
    "%%% $ in": {},
}


@pytest.mark.parametrize("phrase", PHRASES)
def test_phrase_becomes_filters(corpus: Corpus, phrase: str) -> None:
    result = interpret(corpus, phrase)
    assert result.filters.model_dump(exclude_defaults=True) == PHRASES[phrase]


@pytest.mark.parametrize(
    ("phrase", "sort"),
    [("best earnings in computer science", "earnings"), ("cheapest colleges in florida", "cost"),
     ("highest graduation rate", "graduation_rate"), ("biggest schools in texas", "size"), ("nursing", None)],
)
def test_phrase_becomes_sort(corpus: Corpus, phrase: str, sort: str | None) -> None:
    assert interpret(corpus, phrase).sort == sort


def test_each_word_says_how_it_was_read(corpus: Corpus) -> None:
    terms = interpret(corpus, "small liberal arts near boston").terms
    assert [(t.text, t.label) for t in terms] == [
        ("small liberal arts", "Small private colleges, the closest match to “liberal arts college”"),
        ("near boston", "Within 25 miles of Boston, MA"),
    ]


def test_cheap_means_the_cheapest_third_today(corpus: Corpus) -> None:
    limit = interpret(corpus, "cheap public school in Texas").filters.max_cost
    prices = [s.net_price for s in corpus.schools if s.net_price is not None]
    assert 0.28 < sum(p <= limit for p in prices) / len(prices) < 0.38


@pytest.mark.parametrize(
    ("phrase", "profile"),
    [
        ("nursing 1200 sat family income 40k", {"sat": 1200, "income": "30-48k"}),
        ("my sat score is 1,150 and act is 24", {"sat": 1150, "act": 24}),
        ("we make $2,000 a month", {"income": "0-30k"}),
        ("income 48,000", {"income": "30-48k"}), ("income 48,001", {"income": "48-75k"}), ("200k household income", {"income": "110k+"}),
        # A limit or a range is about colleges, and an impossible score is a typo
        ("sat under 1100", {}), ("sat 1200-1300", {}), ("income under 40k", {}), ("income between 40k and 50k", {}),
        ("sat 2400", {}), ("act 40", {}), ("3.5 gpa", {}), ("under 20k", {}),
    ],
)
def test_what_a_phrase_says_about_the_student_is_handed_back(corpus: Corpus, phrase: str, profile: dict) -> None:
    result = interpret(corpus, phrase)
    assert result.profile.model_dump(exclude_none=True) == profile


def test_a_no_is_said_to_be_unused(corpus: Corpus) -> None:
    terms = interpret(corpus, "nursing not in Texas or Oklahoma under 20k").terms
    assert [(t.text, t.label) for t in terms][1] == (
        "not in Texas or Oklahoma", "Not used: we can filter for something, but not against it",
    )


@pytest.mark.parametrize("unit", ["max of ", "budget of ", "income of max of ", "not in ", "or ", "1,", "ab,", "st "])
def test_a_hostile_phrase_cannot_hold_the_server(corpus: Corpus, unit: str) -> None:
    started = time.perf_counter()
    interpret(corpus, ("sat " + unit * 200)[:200])
    assert time.perf_counter() - started < 1


@pytest.mark.parametrize(
    "phrase",
    ["hogwarts", "nursing or biology", "near boston or near chicago", "division iii schools", "private, not religious", "1200 sat nursing", "in-state tuition in Ohio"],
)
def test_words_that_changed_nothing_are_reported(corpus: Corpus, phrase: str) -> None:
    assert any(term.label.startswith(NOT_USED) for term in interpret(corpus, phrase).terms)


@pytest.mark.parametrize("phrase", [*PHRASES, "İstanbul nursing", "😀 nursing in Ohio", "a" * 200, "((((", "under under 20k 20k", "\0", "st " * 66, "not " * 50])
def test_terms_quote_the_query_in_order_and_filters_are_searchable(corpus: Corpus, phrase: str) -> None:
    result = interpret(corpus, phrase)
    position = 0
    for term in result.terms:
        position = phrase.index(term.text, position) + len(term.text)
    search(corpus, SearchRequest(filters=result.filters, sort=result.sort or "fit"))


def test_every_major_synonym_reaches_its_major(corpus: Corpus) -> None:
    for major in corpus.majors.values():
        for word in major.synonyms:
            query = f"{word} degree" if word != "it" else "IT"
            assert interpret(corpus, query).filters.major == major.slug, word
