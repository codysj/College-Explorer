"""Comparable schools (docs/decisions.md D7)."""

from dataclasses import replace

import pytest

from services.corpus import Corpus
from services.similar import similar_schools

UCLA, HARVARD, SPELMAN, JUILLIARD, OHIO_STATE = 110662, 166027, 141060, 192110, 204796


def names(corpus: Corpus, school_id: int, variant: str = "overall") -> list[str]:
    return [s.name for s in similar_schools(corpus, school_id, variant, 6).results]


def test_neighbours_are_ones_people_would_name(corpus: Corpus) -> None:
    assert {"University of California, Berkeley", "University of Michigan, Ann Arbor"} <= set(names(corpus, UCLA))
    assert {"Morehouse College", "Howard University"} <= set(names(corpus, SPELMAN))
    assert {"The New England Conservatory of Music", "Manhattan School of Music"} <= set(names(corpus, JUILLIARD))


@pytest.mark.parametrize("school_id", [UCLA, HARVARD, OHIO_STATE, SPELMAN])
def test_variants_are_better_by_enough_to_matter(corpus: Corpus, school_id: int) -> None:
    base = corpus.by_id[school_id]
    for school in similar_schools(corpus, school_id, "cheaper", 20).results:
        assert base.net_price - school.net_price >= 2_000
    for school in similar_schools(corpus, school_id, "easier_to_get_into", 20).results:
        assert corpus.by_id[school.school_id].admits - base.admission_rate >= 0.10
    for school in similar_schools(corpus, school_id, "higher_graduation", 20).results:
        assert school.graduation_rate - base.graduation_rate >= 0.05


def test_reasons_are_true_and_do_not_repeat(corpus: Corpus) -> None:
    for base in corpus.schools[::25]:
        for school in similar_schools(corpus, base.id, "cheaper", 6).results:
            assert 1 <= len(school.reasons) <= 3
            assert "cheaper" in school.reasons[0]
            assert not any(reason.startswith("Similar price") for reason in school.reasons)
            other = corpus.by_id[school.school_id]
            if any(reason.startswith("Also a") and "college in" in reason for reason in school.reasons):
                assert (other.control, other.setting) == (base.control, base.setting)


def test_a_school_we_know_little_about_is_not_suggested(corpus: Corpus) -> None:
    berkeley = next(s for s in corpus.schools if s.name == "University of California, Berkeley")
    sparse = replace(berkeley, graduation_rate=None, median_earnings=None, net_price=None, program_mix={})
    thinner = replace(corpus, schools=tuple(sparse if s is berkeley else s for s in corpus.schools))
    assert berkeley.name in names(corpus, UCLA)
    assert berkeley.name not in names(thinner, UCLA)


def test_unknown_price_cannot_be_called_cheaper(corpus: Corpus) -> None:
    unpriced = next(s for s in corpus.schools if s.net_price is None)
    assert names(corpus, unpriced.id, "cheaper") == []
    assert similar_schools(corpus, 1, "overall", 6) is None


def test_reasons_claim_a_likeness_only_where_there_is_one(corpus: Corpus) -> None:
    generic = 0
    for base in corpus.schools[::10]:
        for school in similar_schools(corpus, base.id, "overall", 6).results:
            other = corpus.by_id[school.school_id]
            generic += school.reasons == ["Close on size, results, and subjects taken together"]
            for reason in school.reasons:
                if reason.startswith("Similar size"):
                    assert 0.6 < other.undergraduates / base.undergraduates < 1.7, (base.name, other.name)
                if reason.startswith("About as hard to get into"):
                    assert abs(other.admits - base.admits) <= 0.10, (base.name, other.name)
    assert generic, "some pairs are close overall and on nothing in particular"
