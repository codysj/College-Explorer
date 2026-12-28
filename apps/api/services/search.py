from collections.abc import Callable
from statistics import fmean
from typing import Any

from schemas.search import (
    Chance,
    HomePoint,
    MajorOutcome,
    MapPoint,
    SchoolCard,
    SchoolSuggestion,
    SearchFilters,
    SearchRequest,
    SearchResponse,
    SortKey,
)
from services.corpus import Corpus, School, normalize, spellings
from services.personal import Personal, Viewer, cost_estimate, explain_chance, miles_between
from services.ranking import RANKING_VERSION, Ranker, Scored, rank_key

# True: passes. False: fails. None: the school does not publish what the filter needs.
Check = Callable[[School, Personal], bool | None]

DESCENDING_BY_DEFAULT: dict[SortKey, bool] = {
    "fit": True, "name": False, "cost": False, "graduation_rate": True, "earnings": True,
    "admission_rate": True, "size": True, "distance": False,
}


def search(corpus: Corpus, request: SearchRequest) -> SearchResponse:
    filters, student = request.filters, request.student
    viewer = Viewer(corpus, student, major=filters.major)
    checks = build_checks(viewer, filters)

    matches: list[tuple[School, Personal]] = []
    missing = 0
    for school in corpus.schools:
        personal = viewer.look_at(school)
        results = [check(school, personal) for check in checks]
        if False in results:
            continue
        if None in results:
            missing += 1
        else:
            matches.append((school, personal))

    ranker = Ranker(viewer) if student is not None else None
    scored = {school.id: ranker.score(school, personal) for school, personal in matches} if ranker else {}
    ordered = sort_matches(matches, scored, viewer, request.sort, request.descending)

    start = (request.page - 1) * request.page_size
    return SearchResponse(
        ranking_version=RANKING_VERSION,
        data_version=corpus.version,
        results=[
            build_card(viewer, ranker, school, personal, scored.get(school.id))
            for school, personal in ordered[start : start + request.page_size]
        ],
        points=[
            MapPoint(
                school_id=school.id,
                name=school.name,
                latitude=school.latitude,
                longitude=school.longitude,
                fit=round(scored[school.id].fit) if ranker else None,
                band=personal.band,
            )
            for school, personal in ordered
            if school.latitude is not None and school.longitude is not None
        ] if request.include_points else None,
        home=HomePoint(latitude=viewer.home[0], longitude=viewer.home[1]) if request.include_points and viewer.home else None,
        page=request.page,
        page_size=request.page_size,
        total=len(ordered),
        excluded_for_missing_data=missing,
    )


def build_checks(viewer: Viewer, filters: SearchFilters) -> list[Check]:
    f = filters
    checks: list[Check] = []

    def member(wanted: list, value: Callable[[School], Any]) -> None:
        if wanted:
            allowed = frozenset(wanted)
            checks.append(lambda s, p: None if value(s) is None else value(s) in allowed)

    if f.school_ids is not None:
        ids = frozenset(f.school_ids)
        checks.append(lambda s, p: s.id in ids)
    if names := spellings(f.name):
        checks.append(lambda s, p: any(matches_name(s, name) for name in names))
    elif f.name.strip():
        checks.append(lambda s, p: False)  # Only punctuation: nothing is called that.
    member(f.states, lambda s: s.state)
    member(f.regions, lambda s: s.region)
    member(f.controls, lambda s: s.control)
    member(f.settings, lambda s: s.setting)
    member(f.sizes, lambda s: s.size)
    if f.major:
        # A school with no program rows did not report; it is unknown, not empty.
        checks.append(lambda s, p: f.major in s.majors if s.programs else None)
    if f.near:
        center = city_center(viewer.corpus, f.near)
        if center is None:
            raise UnknownCity(f'No college in "{f.near}". Name a city that has one, like "Boston, MA".')
        checks.append(lambda s, p: (
            None if s.latitude is None or s.longitude is None
            else miles_between(center[1], (s.latitude, s.longitude)) <= f.near_miles
        ))
    if f.chances:
        bands = frozenset(f.chances)
        checks.append(lambda s, p: None if p.band == "unknown" and "unknown" not in bands else p.band in bands)
    if f.focus:
        # All of them, unlike the other lists: a college can be both Catholic and a women's college.
        checks.append(lambda s, p: all(focus in s.focus for focus in f.focus))
    if f.max_cost is not None:
        checks.append(lambda s, p: None if p.amount is None else p.amount <= f.max_cost)
    if f.min_graduation_rate is not None:
        checks.append(lambda s, p: None if s.graduation_rate is None else s.graduation_rate >= f.min_graduation_rate)
    if f.min_admission_rate is not None or f.max_admission_rate is not None:
        low, high = f.min_admission_rate or 0, 1 if f.max_admission_rate is None else f.max_admission_rate
        checks.append(lambda s, p: None if (rate := s.admits) is None else low <= rate <= high)
    if f.max_distance_miles is not None:
        # Without a home ZIP every distance is unknown, so nothing matches and all are counted missing.
        checks.append(lambda s, p: None if p.distance is None else p.distance <= f.max_distance_miles)
    if f.test_optional:
        checks.append(
            lambda s, p: None if s.test_policy == "unknown" else s.test_policy in ("considered", "not_considered")
        )
    return checks


class UnknownCity(ValueError): ...


def city_center(corpus: Corpus, place: str) -> tuple[str, tuple[float, float]] | None:
    """("Boston, MA", the middle of its colleges). Without a state, the one where the most students are."""
    city, _, state = place.partition(",")
    found: dict[str, list[School]] = {}
    for school in corpus.schools:
        if school.search_city == normalize(city) and school.latitude is not None and school.longitude is not None:
            found.setdefault(school.state, []).append(school)
    wanted = state.strip().upper()
    if not found or (wanted and wanted not in found):
        return None
    chosen = wanted or max(found, key=lambda code: (sum(s.undergraduates or 0 for s in found[code]), code))
    here = found[chosen]
    return f"{here[0].city}, {chosen}", (fmean(s.latitude for s in here), fmean(s.longitude for s in here))


def matches_name(school: School, query: str) -> bool:
    """The query as a run of words in one name or the city, or all its words across them."""
    haystacks = (*school.search_names, school.search_city)
    if any(f" {query}" in f" {name}" for name in haystacks):
        return True
    words = {word for name in haystacks for word in name.split()}
    return all(any(word.startswith(token) for word in words) for token in query.split())


def sort_matches(
    matches: list[tuple[School, Personal]],
    scored: dict[int, Scored],
    viewer: Viewer,
    sort: SortKey,
    descending: bool | None,
) -> list[tuple[School, Personal]]:
    if sort == "fit" and not scored:
        sort = "size"  # No student, no fit: lead with schools people have heard of.
    if descending is None:
        descending = DESCENDING_BY_DEFAULT[sort]
    if sort == "fit":
        best_first = sorted(matches, key=lambda m: rank_key(scored[m[0].id], m[0].id))
        return best_first if descending else best_first[::-1]

    def value(match: tuple[School, Personal]) -> Any:
        school, personal = match
        if sort == "name":
            return school.name.lower()
        if sort == "cost":
            return personal.amount
        if sort == "earnings":
            # With a major chosen, its graduates are the ones worth comparing.
            result = viewer.major_result(school)
            return result.earnings if result else None if viewer.major else school.median_earnings
        if sort == "admission_rate":
            return school.admits
        if sort == "size":
            return school.undergraduates
        return personal.distance if sort == "distance" else getattr(school, sort)

    known = [m for m in matches if value(m) is not None]
    unknown = [m for m in matches if value(m) is None]
    tie_break = (lambda m: rank_key(scored[m[0].id], m[0].id)) if scored else (lambda m: m[0].id)
    known.sort(key=tie_break)
    unknown.sort(key=tie_break)
    known.sort(key=value, reverse=descending)  # Stable, so ties keep the order above.
    return known + unknown


def build_card(
    viewer: Viewer, ranker: Ranker | None, school: School, personal: Personal, scored: Scored | None
) -> SchoolCard:
    return SchoolCard(
        school_id=school.id,
        slug=school.slug,
        name=school.name,
        city=school.city,
        state=school.state,
        region=school.region,
        control=school.control,
        setting=school.setting,
        size=school.size,
        undergraduates=school.undergraduates,
        admission_rate=school.admission_rate,
        graduation_rate=school.graduation_rate,
        median_earnings=school.median_earnings,
        cost=cost_estimate(school, personal, viewer.student),
        chance=Chance(band=personal.band, explanation=explain_chance(school, personal, viewer.student)),
        distance_miles=None if personal.distance is None else round(personal.distance),
        major=major_outcome(viewer, school),
        fit=ranker.explain(school, personal, scored) if ranker and scored else None,
    )


def major_outcome(viewer: Viewer, school: School) -> MajorOutcome | None:
    """None when no major was chosen, or when the school reports no programs at all."""
    if viewer.major is None or not school.programs:
        return None
    result = school.majors.get(viewer.major)
    national = viewer.corpus.major_earnings_national[viewer.major]
    return MajorOutcome(
        slug=viewer.major,
        label=viewer.corpus.majors[viewer.major].label,
        offered=result is not None,
        earnings=result.earnings if result else None,
        earnings_national=(result.earnings_national if result else None) or national,
        debt=result.debt if result else None,
    )


def suggest(corpus: Corpus, query: str, limit: int) -> list[SchoolSuggestion]:
    """Exact name or nickname, then names starting with the query, then word starts, then anywhere."""
    readings = spellings(query)
    ranked = []
    for school in corpus.schools:
        tiers = [tier for reading in readings if (tier := suggestion_tier(school, reading)) is not None]
        if tiers:
            ranked.append((min(tiers), -(school.undergraduates or 0), school.id, school))
    ranked.sort(key=lambda item: item[:3])
    return [
        SchoolSuggestion(school_id=s.id, slug=s.slug, name=s.name, city=s.city, state=s.state)
        for *_, s in ranked[:limit]
    ]


def suggestion_tier(school: School, text: str) -> int | None:
    names = school.search_names
    if text in names:
        return 0
    if any(name.startswith(text) for name in names):
        return 1
    if any(f" {text}" in name for name in names):
        return 2
    words = [word for name in names for word in name.split()]
    if all(any(word.startswith(token) for word in words) for token in text.split()):
        return 3
    # Two letters appear inside almost every name, so mid-word matching starts at three.
    if len(text) >= 3 and any(text in name for name in names):
        return 4
    return None
