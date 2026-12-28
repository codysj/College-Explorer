"""Comparable schools by measured features (docs/decisions.md D7).

Distance is a weighted root mean square over whatever features both schools publish. Numbers
are compared in standard deviations, categories as same or different, and subjects by the
angle between the two schools' shares of degrees. A missing feature is left out and the rest
rescaled, but a school known by too few features is not suggested at all.
"""

from collections.abc import Callable
from functools import lru_cache
from math import log, sqrt
from statistics import fmean, pstdev

from schemas.schools import SimilarSchool, SimilarSchoolsResponse, SimilarVariant
from services.corpus import FIELDS, STATE_NAMES, ByIdentity, Corpus, School
from services.personal import percent
from services.ranking import IN_SETTING, SETTING_ORDER, money

NUMBERS: dict[str, tuple[float, Callable[[School], float | None]]] = {
    "size": (1.0, lambda s: log(s.undergraduates) if s.undergraduates else None),
    # Square root, because 5% against 20% is a bigger difference than 75% against 90%.
    "selectivity": (1.5, lambda s: None if s.admits is None else sqrt(s.admits)),
    "graduation": (1.5, lambda s: s.graduation_rate),
    "earnings": (1.0, lambda s: s.median_earnings),
    "price": (0.75, lambda s: s.net_price),
}
SUBJECTS_WEIGHT, SETTING_WEIGHT, CONTROL_WEIGHT, MISSION_WEIGHT = 2.0, 0.75, 0.75, 1.0
# Subjects range from 0 (same mix) to 1 (nothing in common). Three makes "nothing in common"
# count like three standard deviations on a number.
SUBJECTS_SCALE = 3.0
TOTAL_WEIGHT = sum(w for w, _ in NUMBERS.values()) + SUBJECTS_WEIGHT + SETTING_WEIGHT + CONTROL_WEIGHT
MIN_KNOWN = 0.7
MISSIONS = frozenset({"hbcu", "tribal", "womens"})
# Past this nobody would call two schools alike, so a short list is better than a padded one.
MAX_DISTANCE = 1.25
CLOSE = 0.35
# Spread is wide among colleges that admit nearly everyone, so "as hard to get into" also needs a plain limit.
CLOSE_ADMIT_POINTS = 0.10
# What a variant already says, so the similarity reasons do not repeat it.
VARIANT_FEATURE = {"cheaper": "price", "easier_to_get_into": "selectivity", "higher_graduation": "graduation"}

FIELD_NAMES = dict(FIELDS.values())

Features = tuple[dict[str, float], dict[str, float]]


@lru_cache(maxsize=2)
def features(corpus: ByIdentity) -> dict[int, Features]:
    """Per school: standardized numbers, and the subject mix as a unit vector."""
    schools = corpus.value.schools
    scales = {}
    for name, (_, read) in NUMBERS.items():
        values = [v for s in schools if (v := read(s)) is not None]
        scales[name] = (fmean(values), pstdev(values) or 1.0) if values else (0.0, 1.0)
    result = {}
    for school in schools:
        numbers = {
            name: (value - scales[name][0]) / scales[name][1]
            for name, (_, read) in NUMBERS.items()
            if (value := read(school)) is not None
        }
        length = sqrt(sum(share * share for share in school.program_mix.values()))
        result[school.id] = numbers, {key: share / length for key, share in school.program_mix.items()} if length else {}
    return result


def differences(a: School, b: School, fa: Features, fb: Features) -> list[tuple[str, float, float]]:
    """(feature, difference, weight) for every feature both schools publish."""
    found = [
        (name, min(3.0, abs(fa[0][name] - fb[0][name])), weight)
        for name, (weight, _) in NUMBERS.items()
        if name in fa[0] and name in fb[0]
    ]
    if fa[1] and fb[1]:
        cosine = sum(share * fb[1].get(key, 0.0) for key, share in fa[1].items())
        found.append(("subjects", SUBJECTS_SCALE * (1 - cosine), SUBJECTS_WEIGHT))
    if a.setting and b.setting:
        found.append(("setting", abs(SETTING_ORDER[a.setting] - SETTING_ORDER[b.setting]) / 1.5, SETTING_WEIGHT))
    found.append(("control", 0.0 if a.control == b.control else 1.5, CONTROL_WEIGHT))
    missions = MISSIONS.intersection(a.focus), MISSIONS.intersection(b.focus)
    if missions[0] or missions[1]:
        found.append(("mission", 0.0 if missions[0] & missions[1] else 2.0, MISSION_WEIGHT))
    return found


def similar_schools(corpus: Corpus, school_id: int, variant: SimilarVariant, limit: int) -> SimilarSchoolsResponse | None:
    base = corpus.by_id.get(school_id)
    if base is None:
        return None
    table = features(ByIdentity(corpus))
    ranked = []
    for other in corpus.schools:
        if other.id == base.id or not qualifies(base, other, variant):
            continue
        parts = differences(base, other, table[base.id], table[other.id])
        known = sum(weight for _, _, weight in parts)
        if known < MIN_KNOWN * TOTAL_WEIGHT:
            continue
        distance = sqrt(sum(weight * diff * diff for _, diff, weight in parts) / known)
        if distance <= MAX_DISTANCE:
            ranked.append((distance, other.id, other, parts))
    ranked.sort(key=lambda item: item[:2])
    return SimilarSchoolsResponse(
        school_id=base.id,
        variant=variant,
        results=[
            SimilarSchool(
                school_id=s.id,
                slug=s.slug,
                name=s.name,
                city=s.city,
                state=s.state,
                admission_rate=s.admission_rate,
                net_price=s.net_price,
                graduation_rate=s.graduation_rate,
                undergraduates=s.undergraduates,
                reasons=explain(base, s, variant, parts),
            )
            for _, _, s, parts in ranked[:limit]
        ],
    )


def qualifies(base: School, other: School, variant: SimilarVariant) -> bool:
    """Better by enough to matter. Unknown on either side cannot be called better."""
    if variant == "cheaper":
        if base.net_price is None or other.net_price is None:
            return False
        return other.net_price <= min(0.85 * base.net_price, base.net_price - 2_000)
    if variant == "easier_to_get_into":
        return base.admits is not None and other.admits is not None and other.admits >= base.admits + 0.10
    if variant == "higher_graduation":
        if base.graduation_rate is None or other.graduation_rate is None:
            return False
        return other.graduation_rate >= base.graduation_rate + 0.05
    return True


def explain(base: School, other: School, variant: SimilarVariant, parts: list[tuple[str, float, float]]) -> list[str]:
    reasons = []
    if variant == "cheaper":
        who = f" for {STATE_NAMES[other.state]} residents" if other.control == "public" else ""
        reasons.append(f"About {money(base.net_price - other.net_price)} a year cheaper after grants{who}")
    elif variant == "easier_to_get_into":
        reasons.append(f"Admits {percent(other.admits)} of applicants, against {percent(base.admits)}")
    elif variant == "higher_graduation":
        reasons.append(f"{percent(other.graduation_rate)} graduate, against {percent(base.graduation_rate)}")

    names = [
        name for _, name in sorted((diff, name) for name, diff, _ in parts if diff <= CLOSE)
        if name != VARIANT_FEATURE.get(variant)
        and not (name == "selectivity" and abs(base.admits - other.admits) > CLOSE_ADMIT_POINTS)
    ]
    # Setting and control say little alone, so they share one sentence and only when both match.
    if "setting" in names and "control" in names:
        names[names.index("setting")] = "kind"
    for name in names:
        if len(reasons) == 3:
            break
        if text := describe(name, base, other):
            reasons.append(text)
    return reasons or ["Close on size, results, and subjects taken together"]


def describe(name: str, base: School, other: School) -> str | None:
    if name == "size":
        return f"Similar size, {other.undergraduates:,} undergraduates"
    if name == "selectivity":
        return f"About as hard to get into, admitting {percent(other.admits)}"
    if name == "graduation":
        return f"Similar graduation rate, {percent(other.graduation_rate)}"
    if name == "earnings":
        return f"Similar earnings after college, about {money(other.median_earnings)}"
    if name == "price":
        return f"Similar price after grants, about {money(other.net_price)} a year"
    if name == "subjects":
        shared = max(base.program_mix, key=lambda key: base.program_mix[key] * other.program_mix.get(key, 0.0))
        field = FIELD_NAMES.get(shared)
        return f"Similar mix of majors, with a lot of {field}" if field else "Similar mix of majors"
    if name == "kind":
        return f"Also a {other.control} college {IN_SETTING[other.setting]}"
    if name == "mission":
        shared_missions = MISSIONS.intersection(base.focus, other.focus)
        return "Also historically Black" if "hbcu" in shared_missions else (
            "Also a women’s college" if "womens" in shared_missions else "Also a tribal college"
        )
    return None
