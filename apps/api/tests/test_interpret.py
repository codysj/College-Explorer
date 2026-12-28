"""Phrases to filters (docs/decisions.md D6). One table: what is typed, and the filters it becomes."""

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
    "small liberal arts college in vermont": {"sizes": ["small"], "controls": ["private"], "states": ["VT"]},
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
    "western washington": {"states": ["WA"]},
    "kansas city": {"name": "kansas city"},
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


def test_near_a_city_is_a_radius_and_never_crosses_the_country(corpus: Corpus) -> None:
    result = interpret(corpus, "women's colleges near boston")
    assert [t.label for t in result.terms][1] == "Within 25 miles of Boston, MA"
    schools = [corpus.by_id[i] for i in result.filters.school_ids]
    assert {s.state for s in schools} <= {"MA", "NH", "RI"} and "Harvard University" in {s.name for s in schools}
    # The state named next to it picks between cities of the same name.
    ohio = interpret(corpus, "near springfield ohio").filters.school_ids
    assert {corpus.by_id[i].state for i in ohio} == {"OH"}


def test_crowded_cities_keep_the_nearest_and_say_so(corpus: Corpus) -> None:
    result = interpret(corpus, "business in new york city")
    assert len(result.filters.school_ids) == 60
    assert result.terms[1].label == "The 60 colleges nearest New York, NY"


def test_cheap_means_the_cheapest_third_today(corpus: Corpus) -> None:
    limit = interpret(corpus, "cheap public school in Texas").filters.max_cost
    prices = [s.net_price for s in corpus.schools if s.net_price is not None]
    assert 0.28 < sum(p <= limit for p in prices) / len(prices) < 0.38


@pytest.mark.parametrize(
    "phrase",
    ["hogwarts", "nursing or biology", "division iii schools", "private, not religious", "1200 sat nursing", "in-state tuition in Ohio"],
)
def test_words_that_changed_nothing_are_reported(corpus: Corpus, phrase: str) -> None:
    assert any(term.label.startswith(NOT_USED) for term in interpret(corpus, phrase).terms)


@pytest.mark.parametrize("phrase", [*PHRASES, "İstanbul nursing", "😀 nursing in Ohio", "a" * 200, "((((", "under under 20k 20k", "\0"])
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
