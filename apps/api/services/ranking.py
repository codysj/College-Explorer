"""Deterministic ranking. Every constant here is explained in docs/scoring-methodology.md.

Each category is a list of components: (name, score 0-100 or None if unpublished, weight). A
component is listed only when it applies to this student, so a None is always a gap in the
school's data and never a question the student skipped. That one distinction drives both the
renormalizing and the coverage number.
"""

from dataclasses import dataclass

from schemas.search import CategoryFit, Fit, Insight
from schemas.student import Category
from services.corpus import FIELDS, STATE_NAMES, Corpus, School, percentile
from services.personal import EVERYONES_REACH_RATE, NEVER_REACH_RATE, Personal, Viewer, explain_chance, percent

RANKING_VERSION = "v2.1"

CATEGORIES: tuple[Category, ...] = ("cost", "academics", "outcomes", "admissions", "location", "campus")

Component = tuple[str, float | None, float]

NEUTRAL = 50.0

BAND_SCORES = {
    "safer": {"likely": 100, "target": 60, "reach": 15},
    "balanced": {"likely": 80, "target": 100, "reach": 40},
    "ambitious": {"likely": 50, "target": 85, "reach": 100},
}
# Inside a band, scores below the usual range still make a school a worse bet. Scores above the
# range of a school that admits most people make it a smaller step than this student could take.
BELOW_RANGE_PENALTY = 25
ABOVE_RANGE_AT_LIKELY_PENALTY = 15
# With no stated preference beyond a home ZIP, a college this many miles away scores 50 on location,
# and one past FAR_FROM_HOME has to make up for it. Most students enroll within a day's drive.
HOME_HALF_DISTANCE = 200
FAR_FROM_HOME = 500

# Dealbreakers: facts that no strength elsewhere makes up for. Each multiplies the whole score.
MAJOR_NOT_OFFERED = 0.5
DEALBREAKER = 0.75
CAUTION = 0.85
FAR_CAUTION = 0.9
LOW_GRADUATION_RATE = 0.40
FAR_PAST_LIMIT = 1.5  # times the stated budget or distance
COMMUTE_MILES = 60
# Published cost of attendance beyond tuition. The median college allows $14,400; under $9,000
# means the average, and so the net price built on it, is mostly students living with their families.
LIVES_AT_HOME_ALLOWANCE = 9_000
NEARLY_FREE_TUITION = 1_000
NARROW_MAJORS = 8

SIZE_ORDER = {"small": 0, "medium": 1, "large": 2}
SETTING_ORDER = {"city": 0, "suburb": 1, "town": 2, "rural": 3}

REASON_FLOOR = 65.0
TRADEOFF_CEILING = 35.0
MAX_REASONS = 3
LEADING = ("cost", "academics", "outcomes")
MAX_TRADEOFFS = 2


@dataclass(frozen=True, slots=True)
class Scored:
    fit: float
    coverage: float
    scores: tuple[float | None, ...]  # in CATEGORIES order


class Ranker:
    def __init__(self, viewer: Viewer) -> None:
        self.viewer = viewer
        student = viewer.student
        self.student = student
        self.weights = tuple(getattr(student.weights, category) for category in CATEGORIES)
        self.wants = frozenset(student.wants)
        self.has_campus_wishes = bool(
            student.settings or student.sizes or student.controls or self.wants & {"housing", "division_1", "research"}
        )
        basis = student.income or "average"
        corpus = viewer.corpus
        self.prices = {"income": corpus.prices[basis], "average": corpus.prices["average"]}
        self.prices_per_graduate = {
            "income": corpus.prices_per_graduate[basis], "average": corpus.prices_per_graduate["average"],
        }

    # Scoring

    def score(self, school: School, personal: Personal) -> Scored:
        scores: list[float | None] = []
        parts: list[tuple[float, float, float]] = []  # weight, score with gaps filled, share backed by data
        for components, weight in zip(self.components(school, personal), self.weights):
            applicable = known = points = 0.0
            for _, value, share in components:
                applicable += share
                if value is not None:
                    known += share
                    points += value * share
            scores.append(points / known if known else None)
            if applicable:
                # A gap counts as the middle: it can cost a school its lead, never put it behind.
                parts.append((weight, (points + NEUTRAL * (applicable - known)) / applicable, known / applicable))
        if not any(weight for weight, _, _ in parts):
            # Nothing the student weighted applies, so everything that does counts equally.
            parts = [(1, score, backed) for _, score, backed in parts]
        total = sum(weight for weight, _, _ in parts)
        fit = sum(weight * score for weight, score, _ in parts) / total
        coverage = sum(weight * backed for weight, _, backed in parts) / total
        for factor in self.dealbreakers(school, personal).values():
            fit *= factor
        return Scored(round(fit, 2), round(coverage, 4), tuple(scores))

    def dealbreakers(self, school: School, personal: Personal) -> dict[str, float]:
        """What is wrong (a component name where there is one) -> factor on the whole score."""
        found = {}
        student = self.student
        if self.major_missing(school):
            if self.broader_degree(school):
                found["major_unclear"] = CAUTION
            else:
                found["major_missing"] = MAJOR_NOT_OFFERED
        if self.viewer.major is None and school.majors_offered is not None and school.majors_offered < NARROW_MAJORS:
            found["breadth"] = DEALBREAKER
        if student.strategy != "ambitious" and school.admission_rate is not None:
            scores = personal.score_fit
            # Applying without a far-off score keeps a school a target, but not one to put first.
            far_below = scores is not None and scores.shift == -2 and school.admission_rate < NEVER_REACH_RATE
            if (personal.band == "reach" and scores is not None and scores.position == "below") or far_below:
                found["chance"] = DEALBREAKER
            elif school.admission_rate < EVERYONES_REACH_RATE:
                found["chance"] = CAUTION
        if school.graduation_rate is not None and school.graduation_rate < LOW_GRADUATION_RATE:
            found["graduation"] = CAUTION
        if school.religious_affiliation == "Latter-day Saints":
            found["member_price"] = CAUTION
        if commuter_college(school) and self._too_far_to_commute(school, personal):
            found["commute"] = DEALBREAKER
        if student.settings and self._counts(5) and _near(school.setting, student.settings, SETTING_ORDER) == 0:
            found["setting"] = CAUTION
        budget, limit = student.max_annual_cost, student.max_distance_miles
        if self._counts(0):
            if budget is not None and personal.amount is not None and personal.amount > FAR_PAST_LIMIT * budget:
                found["price"] = DEALBREAKER
        if self._counts(4):
            if student.regions and school.region not in student.regions:
                found["region"] = DEALBREAKER
            if limit is not None and personal.distance is not None and personal.distance > FAR_PAST_LIMIT * limit:
                found["distance"] = DEALBREAKER
            if not student.regions and limit is None and (personal.distance or 0) > FAR_FROM_HOME:
                found["home"] = FAR_CAUTION
        return found

    def _counts(self, category: int) -> bool:
        """Whether the student gave this category any weight. All zeros means all equal."""
        return bool(self.weights[category]) or not any(self.weights)

    def _too_far_to_commute(self, school: School, personal: Personal) -> bool:
        if personal.distance is not None:
            return personal.distance > COMMUTE_MILES
        return self.viewer.home_state is not None and self.viewer.home_state != school.state

    def major_missing(self, school: School) -> bool:
        # No program data at all is unknown, not "not offered".
        return bool(self.viewer.major and school.programs and self.viewer.major not in school.majors)

    def broader_degree(self, school: School) -> str | None:
        """The field of a degree that may contain the student's major, when the major itself is not listed."""
        general = self.viewer.corpus.majors[self.viewer.major].general
        return next((FIELDS[p.cip4[:2]][1] for p in school.programs if p.cip4 in general), None)

    def components(self, school: School, personal: Personal) -> tuple[list[Component], ...]:
        """One list per category, in CATEGORIES order."""
        return (
            self._cost(school, personal),
            self._academics(school),
            self._outcomes(school),
            self._admissions(personal),
            self._location(school, personal),
            self._campus(school) if self.has_campus_wishes else [],
        )

    def _cost(self, school: School, personal: Personal) -> list[Component]:
        price = value = None
        amount = personal.amount
        if amount is not None:
            budget = self.student.max_annual_cost
            if budget is None:
                price = 100 - percentile(self.prices[personal.basis], amount)
            elif amount <= budget:
                price = 70 + 30 * min(1.0, 2 * (budget - amount) / budget) if budget else 100.0
            else:
                price = 60 * max(0.0, 1 - 2 * (amount - budget) / budget) if budget else 0.0
            if school.graduation_rate:
                value = 100 - percentile(self.prices_per_graduate[personal.basis], amount / school.graduation_rate)
        components: list[Component] = [("price", price, 0.65), ("value", value, 0.35)]
        if "low_debt" in self.wants:
            components.append(("debt", school.percentiles.get("median_debt"), 0.35))
        return components

    def _academics(self, school: School) -> list[Component]:
        standing = school.percentiles.get
        components: list[Component] = [
            ("graduation", standing("graduation_rate"), 0.40),
            ("retention", standing("retention_rate"), 0.20),
            ("ratio", standing("student_faculty_ratio"), 0.35 if "small_classes" in self.wants else 0.10),
        ]
        if self.viewer.major is None:
            components.append(("breadth", standing("majors_offered"), 0.25))
        else:
            # A field with no share of the degrees is a zero the school reported, unless it reported none at all.
            where = self.viewer.major_result(school) or self.viewer.corpus.majors[self.viewer.major]
            score = school.field_standing.get(where.field[0], 0.0) if school.program_mix else None
            components.append(("field", score, 0.35))
        if "graduates_on_time" in self.wants:
            components.append(("on_time", standing("graduation_rate_4yr"), 0.35))
        return components

    def _outcomes(self, school: School) -> list[Component]:
        school_earnings = school.percentiles.get("median_earnings")
        if self.viewer.major is None:
            return [("earnings", school_earnings, 1.0)]
        result = self.viewer.major_result(school)
        major_earnings = None
        if result and result.earnings and result.earnings_national:
            # The national median scores 50; a third above it scores 100.
            major_earnings = min(100.0, max(0.0, 50 + 150 * (result.earnings / result.earnings_national - 1)))
        return [("major_earnings", major_earnings, 0.60), ("earnings", school_earnings, 0.40)]

    def _admissions(self, personal: Personal) -> list[Component]:
        strategy = self.student.strategy
        if personal.band == "unknown":
            score = None
        else:
            score = BAND_SCORES[strategy][personal.band]
            scores = personal.score_fit
            position = scores.position if scores else "inside"
            if position == "below":
                score = max(0, score - BELOW_RANGE_PENALTY)
            elif position == "above" and personal.band == "likely" and strategy != "safer":
                score -= ABOVE_RANGE_AT_LIKELY_PENALTY
        return [("chance", score, 1.0)]

    def _location(self, school: School, personal: Personal) -> list[Component]:
        components: list[Component] = []
        if self.student.regions:
            components.append(("region", 100.0 if school.region in self.student.regions else 0.0, 1.0))
        limit = self.student.max_distance_miles
        if limit is not None and self.viewer.home is not None:
            score = None
            if personal.distance is not None:
                ratio = personal.distance / limit
                # Inside the limit, closer is a little better. Past it, the score runs out at twice the limit.
                score = 100 - 25 * ratio if ratio <= 1 else max(0.0, 60 * (2 - ratio))
            components.append(("distance", score, 1.0))
        if not components and self.viewer.home_state:
            components.append(("home", self._closeness(school, personal), 1.0))
        return components

    def _closeness(self, school: School, personal: Personal) -> float:
        """For a student who said where home is but not where they want to go: nearer is a little better."""
        if personal.distance is not None:
            return 100 * HOME_HALF_DISTANCE / (HOME_HALF_DISTANCE + personal.distance)
        if school.state == self.viewer.home_state:
            return 80.0
        return 40.0 if school.region == self.viewer.home_region else 10.0

    def _campus(self, school: School) -> list[Component]:
        student = self.student
        components: list[Component] = []
        if student.settings:
            components.append(("setting", _near(school.setting, student.settings, SETTING_ORDER), 1.0))
        if student.sizes:
            components.append(("size", _near(school.size, student.sizes, SIZE_ORDER), 1.0))
        if student.controls:
            components.append(("control", 100.0 if school.control in student.controls else 0.0, 1.0))
        if "housing" in self.wants:
            components.append(("housing", None if school.housing is None else 100.0 * school.housing, 1.0))
        if "division_1" in self.wants:
            division = school.athletics_division
            components.append(("division_1", None if division is None else 100.0 * (division == "D1"), 1.0))
        if "research" in self.wants:
            # Carnegie lists every research university, so absence from the list is an answer.
            level = {"very_high": 100.0, "high": 75.0, None: 0.0}[school.research_level]
            components.append(("research", level, 1.0))
        return components

    # Explaining

    def explain(self, school: School, personal: Personal, scored: Scored) -> Fit:
        applicable = [weight if score is not None else 0 for weight, score in zip(self.weights, scored.scores)]
        if not sum(applicable):
            applicable = [0 if score is None else 1 for score in scored.scores]
        total = sum(applicable) or 1
        shares = [weight / total for weight in applicable]
        reasons, tradeoffs = self._insights(school, personal, shares)
        return Fit(
            score=max(0, min(100, round(scored.fit))),
            coverage=round(scored.coverage, 2),
            categories=[
                CategoryFit(category=c, score=None if s is None else round(s, 1), weight=round(w, 4))
                for c, s, w in zip(CATEGORIES, scored.scores, shares)
            ],
            reasons=reasons,
            tradeoffs=tradeoffs,
        )

    def _insights(self, school: School, personal: Personal, shares: list[float]) -> tuple[list[Insight], list[Insight]]:
        good: list[tuple[float, Insight]] = []
        bad: list[tuple[float, Insight]] = []
        breakers = self.dealbreakers(school, personal)
        if {"major_missing", "major_unclear"} & breakers.keys():
            label = self.viewer.corpus.majors[self.viewer.major].spoken
            text = (
                f"Federal data shows a broader {self.broader_degree(school)} degree here, but not one in {label}."
                if "major_unclear" in breakers else f"Federal data shows no bachelor's degree in {label} here."
            )
            bad.append((1e9, Insight(category="academics", text=text)))
        if "commute" in breakers:
            text = (
                "Has no on-campus housing, and it is too far from home to commute." if school.housing is False
                else "Its published price mostly reflects students living at home, and it is too far for you to commute."
            )
            bad.append((1000 * (1 - DEALBREAKER), Insight(category="cost", text=text)))
        if "member_price" in breakers:
            # The same trap as in-state prices (D2), but federal data does not publish the difference.
            text = "Its published price is for members of its church; other students pay higher tuition."
            bad.append((1000 * (1 - CAUTION), Insight(category="cost", text=text)))
        describe = Describer(self, school, personal, breakers)
        for category, components, share in zip(CATEGORIES, self.components(school, personal), shares):
            known = sum(weight for _, value, weight in components if value is not None)
            best: dict[bool, tuple[float, Insight]] = {}
            for name, value, weight in components:
                if value is None:
                    continue
                is_good = describe.is_good(name, value)
                if name == "price" and is_good and {"commute", "member_price"} & breakers.keys():
                    continue  # Praise for a price this student would not pay.
                text = describe(name, value)
                if text is None:
                    continue
                # The floor lets a low-priority category still explain itself when nothing else does.
                influence = abs(value - NEUTRAL) * weight / known * max(share, 0.02)
                if name in breakers and not is_good:
                    influence += 1000 * (1 - breakers[name])
                if is_good not in best or influence > best[is_good][0]:
                    best[is_good] = (influence, Insight(category=category, text=text))
            if True in best:
                good.append(best[True])
            if False in best:
                bad.append(best[False])
        good.sort(key=lambda item: -item[0])
        bad.sort(key=lambda item: -item[0])
        reasons = [insight for _, insight in good[:MAX_REASONS]]
        # Influence decides which reasons appear. What it costs and leads to is said before where it is.
        reasons.sort(key=lambda insight: insight.category not in LEADING)
        return reasons, [insight for _, insight in bad[:MAX_TRADEOFFS]]


def commuter_college(school: School) -> bool:
    if school.housing is False:
        return True
    if school.tuition_in_state is not None and school.tuition_in_state < NEARLY_FREE_TUITION:
        return False  # A service academy houses and feeds everyone, so its low total says nothing.
    if school.cost_of_attendance is None or school.tuition_in_state is None:
        return False
    return school.cost_of_attendance - school.tuition_in_state < LIVES_AT_HOME_ALLOWANCE


def rank_key(scored: Scored, school_id: int) -> tuple[float, float, int]:
    return -scored.fit, -scored.coverage, school_id


def _near(actual: str | None, wanted: list, order: dict[str, int]) -> float | None:
    """100 for a match, 40 for the next step along (a suburb when the student asked for a city)."""
    if actual is None:
        return None
    if actual in wanted:
        return 100.0
    return 40.0 if min(abs(order[actual] - order[w]) for w in wanted) == 1 else 0.0


class Describer:
    """Turns one component into a sentence, or None when it is neither good nor bad enough to mention."""

    def __init__(self, ranker: Ranker, school: School, personal: Personal, breakers: dict[str, float]) -> None:
        self.ranker = ranker
        self.student = ranker.student
        self.viewer = ranker.viewer
        self.corpus: Corpus = ranker.viewer.corpus
        self.school = school
        self.personal = personal
        self.breakers = breakers

    def is_good(self, name: str, score: float) -> bool:
        if name == "price" and self.student.max_annual_cost is not None:
            return score >= 70  # Over budget is over budget, however slightly.
        if name == "chance" and self._below_range():
            return False  # Worth saying even at a school that admits nearly everyone.
        return score > NEUTRAL and name not in self.breakers

    def _below_range(self) -> bool:
        return self.personal.score_fit is not None and self.personal.score_fit.position == "below"

    def __call__(self, name: str, score: float) -> str | None:
        good = self.is_good(name, score)
        always = name in self.breakers or (not good and score > NEUTRAL)
        if not always and TRADEOFF_CEILING < score < REASON_FLOOR and name not in ("price", "chance"):
            return None
        method = getattr(self, f"_{name}", None)
        return method(good) if method else None

    def _price(self, good: bool) -> str | None:
        amount, budget = self.personal.amount, self.student.max_annual_cost
        assert amount is not None
        by_income = self.personal.basis == "income"
        if self.school.control == "public" and self.viewer.home_state is None:
            # The published price is for residents, and nobody has said this student is one.
            who = "for in-state families with your income" if by_income else "for the average in-state student"
        else:
            who = "for your family's income" if by_income else "for the average student"
        if amount < 50:
            return f"Grants cover the full price {who}."
        start = f"About {money(amount)} a year {who}"
        if budget is not None:
            gap = abs(budget - amount)
            start += f", {money(gap)} {'under' if good else 'over'} budget" if gap >= 50 else ", right at your budget"
        else:
            standing = 100 - percentile(self.ranker.prices[self.personal.basis], amount)
            if TRADEOFF_CEILING < standing < REASON_FLOOR:
                return None
            start += (
                f", less than at {share(standing)} of colleges" if good
                else f", more than at {share(100 - standing)} of colleges"
            )
        if not good and self.personal.out_of_state_added:
            start += f", counting {money(self.personal.out_of_state_added)} extra for out-of-state tuition"
        return f"{start}."

    def _debt(self, good: bool) -> str:
        standing = self.school.percentiles["median_debt"]
        comparison = f"less than at {share(standing)}" if good else f"more than at {share(100 - standing)}"
        return f"Graduates leave owing about {money(self.school.median_debt)} in federal loans, {comparison} of colleges."

    def _graduation(self, good: bool) -> str:
        rate, national = percent(self.school.graduation_rate), percent(self.corpus.national.graduation_rate)
        if good:
            return f"{rate} of students graduate within six years, compared with {national} at the typical college."
        return f"Only {rate} of students graduate within six years, compared with {national} at the typical college."

    def _on_time(self, good: bool) -> str:
        rate, national = percent(self.school.graduation_rate_4yr), percent(self.corpus.national.graduation_rate_4yr)
        return f"{'' if good else 'Only '}{rate} of students finish in four years; the typical college manages {national}."

    def _retention(self, good: bool) -> str | None:
        if self.school.graduation_rate is not None:
            return None  # The graduation rate says the same thing better.
        rate = percent(self.school.retention_rate)
        return f"{rate} of first-years come back." if good else f"Only {rate} of first-years come back."

    def _ratio(self, good: bool) -> str | None:
        ratio, national = self.school.student_faculty_ratio, self.corpus.national.student_faculty_ratio
        if not good and "small_classes" not in self.ranker.wants:
            return None
        return f"{ratio:.0f} students for every professor; the typical college has {national:.0f}."

    def _breadth(self, good: bool) -> str | None:
        count = self.school.majors_offered
        if good:
            return f"Teaches {count} of the {len(self.corpus.majors)} majors we track, so you can decide later."
        return f"Teaches only {count} of the {len(self.corpus.majors)} majors we track, which limits changing your mind."

    def _field(self, good: bool) -> str | None:
        result = self.viewer.major_result(self.school)
        if result is None:
            return None
        key, name = result.field
        field_share = self.school.program_mix.get(key, 0)
        if good:
            return f"{percent(field_share)} of the degrees it awards are in {name}, your field."
        if not field_share:
            return f"Awarded no degrees in {name} in the latest year, so the program is new or very small."
        return f"Only {percent(field_share)} of the degrees it awards are in {name}, so the program is small."

    def _major_earnings(self, good: bool) -> str:
        result = self.viewer.major_result(self.school)
        label = self.corpus.majors[self.viewer.major].spoken
        gap = result.earnings - result.earnings_national
        return (
            f"{label} graduates here earn about {money(result.earnings)} four years out, "
            f"{money(abs(gap))} {'above' if good else 'below'} the national median for the major."
        )

    def _earnings(self, good: bool) -> str | None:
        result = self.viewer.major_result(self.school)
        if result and result.earnings:
            return None  # The major's own number is the one that matters to this student.
        standing = self.school.percentiles["median_earnings"]
        comparison = f"more than at {share(standing)}" if good else f"less than at {share(100 - standing)}"
        return f"Students earn about {money(self.school.median_earnings)} ten years after starting, {comparison} of colleges."

    def _chance(self, good: bool) -> str | None:
        band, scores = self.personal.band, self.personal.score_fit
        if not good:
            if scores is not None and self._below_range():
                without = " You can apply without scores." if self.school.test_policy == "considered" else ""
                return f"Your {scores.test} of {scores.score} is below its usual range ({scores.low} to {scores.high}).{without}"
            return explain_chance(self.school, self.personal, self.student) if band == "reach" else None
        if band == "reach":
            return None  # An ambitious student asked for reaches, but long odds are not a reason to go.
        if self.school.open_admission or self.school.admission_rate is None:
            return "Open admission, so getting in is close to certain."
        admits = f"it admits {percent(self.school.admission_rate)} of applicants"
        if scores is not None:
            where = "above" if scores.position == "above" else "within"
            return f"Your {scores.test} of {scores.score} is {where} its usual range ({scores.low} to {scores.high}), and {admits}."
        return f"{'Good odds' if band == 'likely' else 'A realistic target'}: {admits}."

    def _region(self, good: bool) -> str:
        place = {"Mountain": "the Mountain West", "Territories": "a US territory"}.get(
            self.school.region, f"the {self.school.region}"
        )
        return f"In {place}, where you want to be." if good else f"In {place}, which is not a region you picked."

    def _distance(self, good: bool) -> str:
        limit = self.student.max_distance_miles
        return f"{self._miles()} from home." if good else f"{self._miles()} from home, past your {limit:,}-mile limit."

    def _home(self, good: bool) -> str:
        if self.personal.distance is not None:
            return f"{self._miles()} from home."
        if self.school.state == self.viewer.home_state:
            return "In your home state."
        return f"Out of state, in {STATE_NAMES[self.school.state]}."

    def _miles(self) -> str:
        miles = max(1, round(self.personal.distance))
        return "1 mile" if miles == 1 else f"{miles:,} miles"

    # Campus wishes. A match on several reads as one sentence, told by whichever component comes first.

    def _match(self) -> str:
        s, student = self.school, self.student
        size = f"{SIZE_WORDS[s.size]} " if student.sizes and s.size in student.sizes else ""
        control = f"{s.control} " if student.controls and s.control in student.controls else ""
        place = f" {IN_SETTING[s.setting]}" if student.settings and s.setting in student.settings else ""
        return f"A {size}{control}college{place}, as you wanted."

    def _setting(self, good: bool) -> str:
        return self._match() if good else f"It is {IN_SETTING[self.school.setting]}, which is not the setting you wanted."

    def _size(self, good: bool) -> str:
        if good:
            return self._match()
        smaller = SIZE_ORDER[self.school.size] < min(SIZE_ORDER[size] for size in self.student.sizes)
        return f"{self.school.undergraduates:,} undergraduates, {'smaller' if smaller else 'bigger'} than you wanted."

    def _control(self, good: bool) -> str:
        return self._match() if good else f"It is a {self.school.control} college, which is not what you asked for."

    def _housing(self, good: bool) -> str:
        return "Has on-campus housing." if good else "Has no on-campus housing."

    def _division_1(self, good: bool) -> str:
        return "Plays NCAA Division I sports." if good else "Does not play NCAA Division I sports."

    def _research(self, good: bool) -> str:
        return "A major research university." if good else "Not classified as a research university."


SIZE_WORDS = {"small": "small", "medium": "mid-sized", "large": "large"}
IN_SETTING = {"city": "in a city", "suburb": "in a suburb", "town": "in a town", "rural": "in a rural area"}


def money(amount: float) -> str:
    """Rounded to the hundred, because these are medians and estimates."""
    return f"${round(amount / 100) * 100:,}"


def share(standing: float) -> str:
    return f"{min(99, max(1, int(standing)))}%"
