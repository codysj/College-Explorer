"""Cost, chances, and distance for one student (docs/decisions.md D2 and D3)."""

from dataclasses import replace

import pytest

from schemas.student import StudentProfile
from services.corpus import Corpus, School
from services.personal import Viewer, chance_band, estimate_cost, explain_chance

OHIO_STATE, HARVARD, UCLA = 204796, 166027, 110662


@pytest.fixture
def public(corpus: Corpus) -> School:
    """A public school in Ohio with round numbers."""
    return replace(
        corpus.by_id[OHIO_STATE], net_price=20_000, net_price_0_30k=8_000, net_price_110k_plus=28_000,
        tuition_in_state=12_000, tuition_out_of_state=35_000,
    )


@pytest.mark.parametrize(
    ("income", "home", "expected"),
    [
        ("0-30k", "OH", (8_000, "income", 0)),
        (None, "OH", (20_000, "average", 0)),
        # The published net price is for residents, so a visitor pays the tuition difference on top.
        ("0-30k", "MI", (31_000, "income", 23_000)),
        (None, "MI", (43_000, "average", 23_000)),
        # Home unknown: nothing to add, and the UI says the estimate assumes in-state.
        ("0-30k", None, (8_000, "income", 0)),
    ],
)
def test_cost_follows_income_and_residency(public: School, income, home, expected) -> None:
    assert estimate_cost(public, income, home) == expected


def test_private_colleges_charge_everyone_the_same(corpus: Corpus) -> None:
    harvard = corpus.by_id[HARVARD]
    assert estimate_cost(harvard, None, "OH") == estimate_cost(harvard, None, "MA") == (harvard.net_price, "average", 0)


def test_missing_prices_stay_unknown_instead_of_becoming_zero(public: School) -> None:
    assert estimate_cost(replace(public, net_price_0_30k=None), "0-30k", "OH") == (20_000, "average", 0)
    assert estimate_cost(replace(public, net_price_0_30k=None, net_price=None), "0-30k", "OH") == (None, "unknown", 0)
    # A visitor to a public school with no published out-of-state tuition must not see the resident price.
    assert estimate_cost(replace(public, tuition_out_of_state=None), "0-30k", "MI") == (None, "unknown", 0)


def test_cost_is_never_negative_and_reciprocity_never_discounts(public: School) -> None:
    assert estimate_cost(replace(public, net_price_0_30k=-900), "0-30k", "OH")[0] == 0
    assert estimate_cost(replace(public, tuition_out_of_state=10_000), "0-30k", "MI") == (8_000, "income", 0)


def test_top_bracket_below_the_average_is_not_believed(public: School) -> None:
    assert estimate_cost(replace(public, net_price_110k_plus=15_000), "110k+", "OH") == (20_000, "average", 0)


@pytest.fixture
def selective(corpus: Corpus) -> School:
    """Requires scores. SAT middle half 1200 to 1400, ACT 26 to 32."""
    return replace(
        corpus.by_id[OHIO_STATE], open_admission=False, test_policy="required",
        sat_reading_25=600, sat_reading_75=700, sat_math_25=600, sat_math_75=700, act_25=26, act_75=32,
    )


FAR_BELOW, BELOW, INSIDE, ABOVE = 1099, 1190, 1300, 1410


@pytest.mark.parametrize(
    ("rate", "sat", "band"),
    [
        (0.60, None, "likely"), (0.5999, None, "target"), (0.25, None, "target"), (0.2499, None, "reach"),
        (0.60, BELOW, "target"), (0.60, ABOVE, "likely"), (0.40, BELOW, "reach"), (0.40, INSIDE, "target"), (0.40, ABOVE, "likely"),
        # More than 100 points under the range moves two bands; exactly 100 still moves one.
        (0.7999, FAR_BELOW, "reach"), (0.60, FAR_BELOW, "reach"), (0.40, FAR_BELOW, "reach"), (0.60, 1100, "target"),
        # A school that admits 80% or more is never a reach, and one that admits under 40% is never likely.
        (0.80, FAR_BELOW, "target"), (0.98, FAR_BELOW, "target"), (0.80, BELOW, "target"),
        (0.3999, ABOVE, "target"), (0.27, ABOVE, "target"), (0.25, ABOVE, "target"),
        # 15% to 25% can become a target at best, and under 15% is a reach for everyone.
        (0.20, ABOVE, "target"), (0.15, ABOVE, "target"), (0.1499, ABOVE, "reach"), (0.05, ABOVE, "reach"),
        # The middle half includes both of its ends.
        (0.40, 1200, "target"), (0.40, 1400, "target"),
        (None, ABOVE, "unknown"), (None, None, "unknown"),
    ],
)
def test_every_band_edge(selective: School, rate, sat, band) -> None:
    assert chance_band(replace(selective, admission_rate=rate), sat, None)[0] == band


def test_act_moves_two_bands_past_three_points(selective: School) -> None:
    school = replace(selective, admission_rate=0.70)
    assert [chance_band(school, None, act)[0] for act in (26, 25, 23, 22)] == ["likely", "target", "target", "reach"]


def test_a_score_that_need_not_be_sent_moves_one_band_at_most(selective: School) -> None:
    optional = replace(selective, test_policy="considered")
    assert chance_band(replace(optional, admission_rate=0.70), FAR_BELOW, None)[0] == "target"
    assert chance_band(replace(optional, admission_rate=0.50), FAR_BELOW, None)[0] == "reach"


def test_real_schools_the_rules_were_written_for(corpus: Corpus) -> None:
    by_name = {s.name: s for s in corpus.schools}
    for name in ("The University of Texas at Austin", "Lehigh University"):
        assert chance_band(by_name[name], 1600, 36)[0] == "target", name
    assert chance_band(by_name["Alabama State University"], 700, 10)[0] == "target"


def test_open_admission_is_likely_whatever_else_is_published(selective: School) -> None:
    assert chance_band(replace(selective, admission_rate=None, open_admission=True), FAR_BELOW, None)[0] == "likely"


def test_test_blind_schools_ignore_scores(selective: School) -> None:
    blind = replace(selective, admission_rate=0.40, test_policy="not_considered")
    assert chance_band(blind, BELOW, None) == chance_band(blind, ABOVE, None) == ("target", None)


def test_the_better_of_two_tests_counts(selective: School) -> None:
    band, fit = chance_band(replace(selective, admission_rate=0.40), BELOW, 33)
    assert (band, fit.test) == ("likely", "ACT")
    # Both below, one far below: adding a worse SAT must not turn a target into a reach.
    school = replace(selective, admission_rate=0.70)
    assert chance_band(school, None, 24)[0] == chance_band(school, FAR_BELOW, 24)[0] == "target"


@pytest.mark.parametrize(
    ("changes", "student", "expected"),
    [
        ({"admission_rate": 0.4}, {"sat": INSIDE}, "Admits 40% of applicants, and your SAT of 1300 is within its usual range (1200 to 1400)."),
        ({"admission_rate": 0.4, "test_policy": "considered"}, {"act": 20}, "Admits 40% of applicants, and your ACT of 20 is below its usual range (26 to 32), though you can apply without scores."),
        ({"admission_rate": 0.4}, {"act": 20}, "Admits 40% of applicants, and your ACT of 20 is below its usual range (26 to 32)."),
        ({"admission_rate": 0.27}, {"sat": ABOVE}, "Admits 27% of applicants, and your SAT of 1410 is above its usual range (1200 to 1400), but it turns down most people who apply."),
        ({"admission_rate": 0.4}, {}, "Admits 40% of applicants."),
        ({"admission_rate": 0.05}, {"sat": ABOVE}, "Admits 5% of applicants, which makes it a reach for everyone, whatever their scores."),
        ({"admission_rate": None}, {"sat": ABOVE}, "This school does not publish an admission rate."),
    ],
)
def test_chance_is_explained_with_the_numbers(corpus: Corpus, selective: School, changes, student, expected) -> None:
    school, profile = replace(selective, **changes), StudentProfile(**student)
    assert explain_chance(school, Viewer(corpus, profile).look_at(school), profile) == expected


def test_distance_is_great_circle_miles_from_the_zip_area(corpus: Corpus) -> None:
    from_boston = Viewer(corpus, StudentProfile(home_zip3="021"))
    assert from_boston.look_at(corpus.by_id[HARVARD]).distance < 10
    assert from_boston.look_at(corpus.by_id[UCLA]).distance == pytest.approx(2_595, abs=15)
    assert Viewer(corpus, StudentProfile(home_zip3="000")).look_at(corpus.by_id[UCLA]).distance is None
