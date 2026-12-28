"""Ranking v2: sensible lists, honest gaps, and explanations that hold up (docs/scoring-methodology.md)."""

import itertools
from collections import Counter
from dataclasses import replace

import pytest

from repositories.schools import CorpusRows
from schemas.search import SearchRequest, SearchResponse
from schemas.student import StudentProfile
from services.corpus import Corpus, corpus_from
from services.personal import Viewer
from services.ranking import CATEGORIES, NEUTRAL, Ranker
from services.search import search

# Students a counselor might meet, and what they see first. A change here means the ranking
# or the data moved: read the new list as a counselor would before accepting it.
PERSONAS: dict[str, tuple[dict, list[str]]] = {
    "ohio nursing student on a budget": (
        {"major": "nursing", "home_state": "OH", "home_zip3": "432", "income": "30-48k", "sat": 1080,
         "max_distance_miles": 150, "max_annual_cost": 18_000},
        ["Mount Carmel College of Nursing", "Otterbein University", "Kettering College", "Ohio University", "Ursuline College"],
    ),
    "texas computer science": (
        {"major": "computer-science", "home_state": "TX", "home_zip3": "787", "income": "110k+", "sat": 1480},
        ["The University of Texas at Austin", "Trinity University", "The University of Texas at San Antonio",
         "The University of Texas at Dallas", "Texas A&M University, College Station"],
    ),
    "undecided, only the state": (
        {"home_state": "PA"},
        ["Lehigh University", "Holy Family University", "University of Pittsburgh, Pittsburgh Campus",
         "Villanova University", "Bucknell University"],
    ),
    "first-generation in mississippi": (
        {"home_state": "MS", "home_zip3": "392", "income": "0-30k", "act": 20, "max_annual_cost": 10_000},
        ["University of Mississippi", "Southern Illinois University, Carbondale", "Belhaven University",
         "Christian Brothers University", "Southern Illinois University Edwardsville"],
    ),
    "boston film": (
        {"major": "film", "home_state": "MA", "home_zip3": "021", "income": "75-110k", "settings": ["city"],
         "sat": 1250, "regions": ["Northeast"]},
        ["Clark University", "Muhlenberg College", "Massachusetts College of Art and Design", "Emerson College",
         "Lycoming College"],
    ),
    "montana, rural and small": (
        {"home_state": "MT", "home_zip3": "598", "income": "48-75k", "settings": ["rural", "town"],
         "sizes": ["small", "medium"], "regions": ["Mountain"], "weights": {"campus": 3, "location": 3}},
        ["Montana Technological University", "University of Wyoming", "The College of Idaho",
         "Montana State University, Northern", "Colorado School of Mines"],
    ),
    "parent who only cares about cost": (
        {"home_state": "GA", "income": "48-75k",
         "weights": {"cost": 4, "academics": 0, "outcomes": 0, "admissions": 0, "location": 0, "campus": 0}},
        ["University of Minnesota, Morris", "Wesleyan University", "Smith College", "Wake Forest University",
         "Andrews University"],
    ),
    "ambitious pre-med": (
        {"major": "biology", "home_state": "IL", "home_zip3": "606", "income": "110k+", "sat": 1520,
         "strategy": "ambitious", "wants": ["research"],
         "weights": {"cost": 1, "academics": 4, "outcomes": 3, "admissions": 2, "location": 0, "campus": 2}},
        ["Yale University", "Princeton University", "Harvard University", "Duke University", "Boston College"],
    ),
    "california psychology": (
        {"home_state": "CA", "income": "75-110k", "major": "psychology", "sat": 1200},
        ["University of California, Irvine", "University of California, Santa Barbara", "University of California, San Diego",
         "University of California, Davis", "California Polytechnic State University, San Luis Obispo"],
    ),
}
STUDENTS = {name: StudentProfile(**answers) for name, (answers, _) in PERSONAS.items()}


def ranked(corpus: Corpus, student: StudentProfile, size: int = 60) -> SearchResponse:
    return search(corpus, SearchRequest(student=student, page_size=size))


@pytest.mark.parametrize("persona", PERSONAS)
def test_golden_top_five(corpus: Corpus, persona: str) -> None:
    assert [card.name for card in ranked(corpus, STUDENTS[persona], 5).results] == PERSONAS[persona][1]


def test_different_students_see_different_schools(corpus: Corpus) -> None:
    seen = Counter(card.school_id for student in STUDENTS.values() for card in ranked(corpus, student, 10).results)
    assert max(seen.values()) <= 3
    assert len(seen) >= 0.75 * 10 * len(STUDENTS)


def test_scores_spread_enough_to_mean_something(corpus: Corpus) -> None:
    for student in STUDENTS.values():
        ranker, viewer = Ranker(viewer := Viewer(corpus, student)), viewer
        fits = sorted(ranker.score(s, viewer.look_at(s)).fit for s in corpus.schools)
        tenth, ninetieth = fits[len(fits) // 10], fits[9 * len(fits) // 10]
        assert ninetieth - tenth > 18


def test_low_graduation_schools_do_not_win_on_price(corpus: Corpus) -> None:
    for card in ranked(corpus, STUDENTS["parent who only cares about cost"], 20).results:
        assert card.graduation_rate is None or card.graduation_rate >= 0.40, card.name


def test_order_is_total_and_repeatable(corpus: Corpus) -> None:
    student = STUDENTS["texas computer science"]
    first, second = ranked(corpus, student), ranked(corpus, student)
    assert [c.school_id for c in first.results] == [c.school_id for c in second.results]
    shuffled = replace(corpus, schools=tuple(reversed(corpus.schools)))
    assert [c.school_id for c in ranked(shuffled, student).results] == [c.school_id for c in first.results]


def test_far_from_home_has_to_be_earned_unless_asked_for(corpus: Corpus) -> None:
    home = {"home_state": "MS", "home_zip3": "392", "income": "0-30k", "act": 19, "max_annual_cost": 12_000, "major": "business"}
    top = ranked(corpus, StudentProfile(**home), 8).results
    assert top[0].state == "MS" and len({card.state for card in top}) > 3, "near, but not always in state"
    for card in top:
        if card.distance_miles > 500:
            assert any("miles from home" in t.text for t in card.fit.tradeoffs), card.name
    west = ranked(corpus, StudentProfile(**home, regions=["West"]), 8).results
    assert {card.region for card in west} == {"West"}


def test_what_it_costs_and_leads_to_is_said_before_where_it_is(corpus: Corpus) -> None:
    for student in STUDENTS.values():
        for card in ranked(corpus, student).results:
            leading = [r.category in ("cost", "academics", "outcomes") for r in card.fit.reasons]
            assert leading == sorted(leading, reverse=True)


# Weights


def test_all_zero_weights_mean_equal_weights(corpus: Corpus) -> None:
    def order(weight: int) -> list[int]:
        weights = dict.fromkeys(CATEGORIES, weight)
        student = STUDENTS["boston film"].model_copy(update={"weights": type(StudentProfile().weights)(**weights)})
        return [card.school_id for card in ranked(corpus, student).results]

    assert order(0) == order(2) == order(4)


def test_unasked_categories_are_absent_and_the_rest_add_up(corpus: Corpus) -> None:
    fit = ranked(corpus, StudentProfile(), 1).results[0].fit
    by_category = {c.category: c for c in fit.categories}
    assert by_category["location"].score is None and by_category["campus"].score is None
    assert by_category["location"].weight == by_category["campus"].weight == 0
    assert sum(c.weight for c in fit.categories) == pytest.approx(1, abs=0.001)
    assert fit.coverage == 1, "a question the student skipped is not a gap in the school's data"


# Missing data

# Removing these swaps in a documented substitute (D2, D3) instead of leaving a gap.
HAS_SUBSTITUTE = ("net_price", "sat_", "act_", "open_admission", "test_policy", "tuition_", "housing")
REQUIRED = {"id", "name", "city", "state", "region", "control"}
# The lists behind these cover every school, so a blank is an answer: not a research university, not religious.
BLANK_IS_AN_ANSWER = {"research_level", "religious_affiliation"}


def test_removing_any_one_field_never_fails_and_never_punishes(corpus: Corpus, rows: CorpusRows) -> None:
    """Each field is blanked at six schools of its own, all in one rebuilt corpus."""
    fields = sorted(set(rows.schools[0]) - REQUIRED - BLANK_IS_AN_ANSWER)
    full = [row for row in rows.schools if sum(value is None for value in row.values()) <= 4]
    assert len(full) > 6 * len(fields)
    picks = dict(zip((row["id"] for row in full[:: len(full) // (6 * len(fields))]), itertools.cycle(fields)))
    nullable = {f for f in fields if any(row[f] is None for row in rows.schools)}
    blanked = [
        {**row, picks[row["id"]]: None} if picks.get(row["id"]) in nullable else row for row in rows.schools
    ]
    rebuilt = corpus_from(replace(rows, schools=blanked))

    for student in STUDENTS.values():
        before, after = Viewer(corpus, student), Viewer(rebuilt, student)
        ranker_before, ranker_after = Ranker(before), Ranker(after)
        for school_id, field in picks.items():
            old, new = corpus.by_id[school_id], rebuilt.by_id[school_id]
            old_score = ranker_before.score(old, before.look_at(old))
            new_score = ranker_after.score(new, after.look_at(new))
            ranker_after.explain(new, after.look_at(new), new_score)
            assert new_score.coverage <= old_score.coverage + 0.001
            if field.startswith(HAS_SUBSTITUTE):
                continue
            pairs = zip(
                itertools.chain(*ranker_before.components(old, before.look_at(old))),
                itertools.chain(*ranker_after.components(new, after.look_at(new))),
            )
            lost_strength = any(a[1] is not None and a[1] > NEUTRAL and b[1] is None for a, b in pairs)
            if not lost_strength:
                # One point of slack: blanking a value also shifts everyone's percentiles a hair.
                assert new_score.fit >= old_score.fit - 1, (old.name, field)


def test_a_gap_counts_exactly_as_the_middle(corpus: Corpus) -> None:
    student = StudentProfile(weights={"cost": 1, "academics": 0, "outcomes": 1, "admissions": 0, "location": 0, "campus": 0})
    viewer = Viewer(corpus, student)
    ranker = Ranker(viewer)
    school = next(s for s in corpus.schools if s.percentiles.get("median_earnings", 0) > 90 and s.net_price)
    whole = ranker.score(school, viewer.look_at(school))
    unknown = replace(school, percentiles={k: v for k, v in school.percentiles.items() if k != "median_earnings"})
    partial = ranker.score(unknown, viewer.look_at(unknown))
    cost, outcomes = whole.scores[0], whole.scores[2]
    assert whole.fit == pytest.approx((cost + outcomes) / 2, abs=0.01)
    assert partial.fit == pytest.approx((cost + NEUTRAL) / 2, abs=0.01)
    assert (partial.coverage, partial.scores[2]) == (0.5, None)


def test_a_score_far_below_the_range_keeps_a_school_from_leading(corpus: Corpus) -> None:
    """Test-optional schools stay a target (D3), which must not put Ohio State first for a 1080."""
    student = STUDENTS["ohio nursing student on a budget"]
    ohio_state = search(corpus, SearchRequest(student=student, filters={"school_ids": [204796]})).results[0]
    assert ohio_state.chance.band == "target"
    assert ohio_state.fit.score < ranked(corpus, student, 10).results[-1].fit.score


def test_no_program_data_is_not_the_same_as_not_offering_the_major(corpus: Corpus) -> None:
    viewer = Viewer(corpus, StudentProfile(major="nursing"))
    ranker = Ranker(viewer)
    without_nursing = next(s for s in corpus.schools if s.programs and "nursing" not in s.majors)
    silent = replace(without_nursing, programs=(), majors={})
    assert "major_missing" in ranker.dealbreakers(without_nursing, viewer.look_at(without_nursing))
    assert "major_missing" not in ranker.dealbreakers(silent, viewer.look_at(silent))
    field = dict((name, value) for name, value, _ in ranker._academics(silent))["field"]
    assert field == dict((name, value) for name, value, _ in ranker._academics(without_nursing))["field"]


# Explanations


@pytest.mark.parametrize("persona", PERSONAS)
def test_every_explanation_is_short_specific_and_consistent(corpus: Corpus, persona: str) -> None:
    for card in ranked(corpus, STUDENTS[persona]).results:
        reasons, tradeoffs = card.fit.reasons, card.fit.tradeoffs
        assert len(reasons) <= 3 and len(tradeoffs) <= 2
        assert len({r.category for r in reasons}) == len(reasons)
        texts = [insight.text for insight in reasons + tradeoffs]
        assert len(set(texts)) == len(texts)
        for text in texts:
            assert text.endswith(".") and len(text) < 170 and "None" not in text and "$-" not in text, text
        told_both_ways = {r.category for r in reasons} & {t.category for t in tradeoffs} & {"cost", "location", "admissions"}
        assert not told_both_ways, (card.name, texts)


def test_budget_reason_uses_the_students_own_numbers(corpus: Corpus) -> None:
    card = next(c for c in ranked(corpus, STUDENTS["ohio nursing student on a budget"]).results if "Otterbein" in c.name)
    cost = next(r.text for r in card.fit.reasons if r.category == "cost")
    assert cost == "About $12,700 a year for your family's income, $5,300 under budget."


def test_free_reads_as_free(corpus: Corpus) -> None:
    student = StudentProfile(income="0-30k", max_annual_cost=5_000)
    viewer = Viewer(corpus, student)
    ranker = Ranker(viewer)
    school = next(s for s in corpus.schools if s.net_price_0_30k == 0 and s.percentiles.get("graduation_rate", 0) > 50)
    personal = viewer.look_at(school)
    texts = [r.text for r in ranker.explain(school, personal, ranker.score(school, personal)).reasons]
    assert "Grants cover the full price for your family's income." in texts


def test_a_missing_major_is_the_first_tradeoff_and_sinks_the_school(corpus: Corpus) -> None:
    results = search(corpus, SearchRequest(student=StudentProfile(major="nursing", home_state="MA"), filters={"name": "Harvard"}))
    harvard = results.results[0]
    assert harvard.fit.tradeoffs[0].text == "Federal data shows no bachelor's degree in Nursing here."
    assert harvard.fit.score < 50


def look(corpus: Corpus, name: str, **answers):
    student = StudentProfile(**answers)
    school = next(s for s in corpus.schools if s.name == name)
    return search(corpus, SearchRequest(student=student, filters={"school_ids": [school.id]})).results[0]


def test_a_broader_degree_is_neither_a_yes_nor_a_no(corpus: Corpus) -> None:
    """Berkeley reports its whole business school as one degree, so finance there is unknown."""
    berkeley = look(corpus, "University of California, Berkeley", major="finance", home_state="CA")
    assert not berkeley.major.offered
    assert berkeley.fit.tradeoffs[0].text == "Federal data shows a broader business degree here, but not one in Finance."
    viewer = Viewer(corpus, StudentProfile(major="finance"))
    assert Ranker(viewer).dealbreakers(corpus.by_id[berkeley.school_id], viewer.look_at(corpus.by_id[berkeley.school_id]))["major_unclear"] == 0.85


def test_a_program_is_measured_in_the_field_its_school_files_it_under(corpus: Corpus) -> None:
    """UMBC's cybersecurity degree is a computing degree there, not a criminal justice one."""
    fit = look(corpus, "University of Maryland, Baltimore County", major="cybersecurity").fit
    texts = [insight.text for insight in fit.reasons + fit.tradeoffs]
    assert any("computing, your field" in text for text in texts) and not any("criminal justice" in text for text in texts)


def test_a_resident_price_is_called_one_until_we_know_where_home_is(corpus: Corpus) -> None:
    def price(name: str, **answers) -> str:
        fit = look(corpus, name, **answers).fit
        return next(i.text for i in fit.reasons + fit.tradeoffs if i.category == "cost")

    public, private = "University of Florida", "Princeton University"
    assert "for the average in-state student" in price(public)
    assert "for in-state families with your income" in price(public, income="30-48k", max_annual_cost=20_000, home_zip3="432")
    assert "in-state" not in price(public, income="30-48k", home_state="FL") + price(private)


def test_no_price_sentence_hides_that_it_is_a_resident_price(corpus: Corpus) -> None:
    for answers in ({}, {"income": "0-30k"}, {"max_annual_cost": 15_000}):
        for card in ranked(corpus, StudentProfile(**answers, weights={"cost": 4})).results:
            for insight in card.fit.reasons + card.fit.tradeoffs:
                if card.control == "public" and insight.text.startswith(("About $", "Grants cover")):
                    assert "in-state" in insight.text, (card.name, insight.text)


def test_a_service_academy_is_not_a_commuter_college(corpus: Corpus) -> None:
    fit = look(corpus, "United States Merchant Marine Academy", home_state="CA", home_zip3="900").fit
    assert not any("living at home" in t.text or "commute" in t.text for t in fit.tradeoffs)
