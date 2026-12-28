"""What a school means for one student: their price, their odds, and how far it is.

Rules from docs/decisions.md D2 and D3. Unknown stays None throughout.
"""

from dataclasses import dataclass
from math import asin, cos, radians, sin, sqrt
from typing import Literal

from schemas.search import ChanceBand, CostEstimate
from schemas.student import IncomeBracket, StudentProfile
from services.corpus import INCOME_COLUMNS, Corpus, MajorResult, School

LIKELY_RATE = 0.60
REACH_RATE = 0.25
EVERYONES_REACH_RATE = 0.15
# Scores move a school between bands only so far. One that turns down most applicants is nobody's safe
# choice, and one that admits nearly everyone is nobody's long shot.
NEVER_LIKELY_RATE = 0.40
NEVER_REACH_RATE = 0.80
# Further below a school's 25th percentile than this moves the odds two bands instead of one.
FAR_BELOW = {"SAT": 100, "ACT": 3}
BANDS: tuple[ChanceBand, ...] = ("reach", "target", "likely")

ScorePosition = Literal["below", "inside", "above"]


@dataclass(frozen=True, slots=True)
class ScoreFit:
    """Where the student's better test sits against a school's middle half."""

    test: Literal["SAT", "ACT"]
    score: int
    low: int
    high: int

    @property
    def position(self) -> ScorePosition:
        return "below" if self.score < self.low else "above" if self.score > self.high else "inside"

    @property
    def shift(self) -> int:
        """Bands to move. Down can be two; up is only ever one, since scores alone never get anyone in."""
        if self.position == "below":
            return -2 if self.low - self.score > FAR_BELOW[self.test] else -1
        return 1 if self.position == "above" else 0


@dataclass(frozen=True, slots=True)
class Personal:
    amount: int | None
    basis: Literal["income", "average", "unknown"]
    out_of_state_added: int
    band: ChanceBand
    score_fit: ScoreFit | None
    distance: float | None


class Viewer:
    """One student, prepared once per request so scoring 1,500 schools does no repeated lookups."""

    def __init__(self, corpus: Corpus, student: StudentProfile | None, major: str | None = None) -> None:
        self.corpus = corpus
        self.student = student or StudentProfile()
        self.income: IncomeBracket | None = self.student.income
        slug = self.student.major or major
        # An unknown slug (say, from a list saved before a data update) counts as unanswered.
        self.major = slug if slug in corpus.majors else None
        zip3 = self.student.home_zip3
        self.home = corpus.zip3.get(zip3) if zip3 else None
        self.home_state = self.student.home_state
        self.home_region = next((s.region for s in corpus.schools if s.state == self.home_state), None)

    def look_at(self, school: School) -> Personal:
        amount, basis, added = estimate_cost(school, self.income, self.home_state)
        band, score_fit = chance_band(school, self.student.sat, self.student.act)
        return Personal(amount, basis, added, band, score_fit, self._distance(school))

    def _distance(self, school: School) -> float | None:
        if self.home is None or school.latitude is None or school.longitude is None:
            return None
        return miles_between(self.home, (school.latitude, school.longitude))

    def major_result(self, school: School) -> MajorResult | None:
        return school.majors.get(self.major) if self.major else None


def estimate_cost(
    school: School, income: IncomeBracket | None, home_state: str | None
) -> tuple[int | None, Literal["income", "average", "unknown"], int]:
    """(amount, basis, out-of-state tuition added). See D2."""
    price = getattr(school, INCOME_COLUMNS[income]) if income else None
    if income == "110k+" and price is not None and school.net_price is not None and price < school.net_price:
        # The highest bracket paying less than the average comes from a handful of families. 29 schools.
        price = None
    basis: Literal["income", "average"] = "income"
    if price is None:
        price, basis = school.net_price, "average"
    if price is None:
        return None, "unknown", 0

    added = 0
    if school.control == "public" and home_state and home_state != school.state:
        if school.tuition_out_of_state is None or school.tuition_in_state is None:
            # The published price is for residents. Showing it to this student is the mistake D2 fixes.
            return None, "unknown", 0
        added = max(school.tuition_out_of_state - school.tuition_in_state, 0)
    # Net price can be published as negative when grants exceed the full cost. Nobody is paid to attend.
    return max(price + added, 0), basis, added


def cost_estimate(school: School, personal: Personal, student: StudentProfile) -> CostEstimate:
    budget = student.max_annual_cost
    return CostEstimate(
        amount=personal.amount,
        basis=personal.basis,
        income=student.income if personal.basis == "income" else None,
        out_of_state_added=personal.out_of_state_added,
        budget_difference=None if budget is None or personal.amount is None else budget - personal.amount,
    )


def score_fit(school: School, sat: int | None, act: int | None) -> ScoreFit | None:
    """Compare the student's scores, using whichever test looks better, as they would when applying."""
    if school.test_policy == "not_considered":
        return None
    options = []
    if sat is not None and (sat_range := school.sat_range):
        options.append(ScoreFit("SAT", sat, *sat_range))
    if act is not None and (act_range := school.act_range):
        options.append(ScoreFit("ACT", act, *act_range))
    return max(options, key=lambda option: option.shift, default=None)


def chance_band(school: School, sat: int | None, act: int | None) -> tuple[ChanceBand, ScoreFit | None]:
    fit = score_fit(school, sat, act)
    if school.open_admission:
        return "likely", fit
    rate = school.admission_rate
    if rate is None:
        return "unknown", fit
    if rate < EVERYONES_REACH_RATE:
        return "reach", fit
    step = 0 if rate < REACH_RATE else 1 if rate < LIKELY_RATE else 2
    if fit is not None:
        # Where scores are optional, one far below the range costs no more than leaving it out would.
        step += max(fit.shift, -1) if school.test_policy == "considered" else fit.shift
    lowest = 1 if rate >= NEVER_REACH_RATE else 0
    highest = 1 if rate < NEVER_LIKELY_RATE else 2
    return BANDS[max(lowest, min(step, highest))], fit


def explain_chance(school: School, personal: Personal, student: StudentProfile) -> str:
    """One plain sentence with the numbers behind the band."""
    if school.open_admission:
        return "Open admission: it accepts nearly everyone who has finished high school."
    if school.admission_rate is None:
        return "This school does not publish an admission rate."
    admits = f"Admits {percent(school.admission_rate)} of applicants"
    if school.admission_rate < EVERYONES_REACH_RATE:
        return f"{admits}, which makes it a reach for everyone, whatever their scores."
    fit = personal.score_fit
    if fit is None:
        has_score = student.sat is not None or student.act is not None
        if has_score and school.test_policy == "not_considered":
            return f"{admits} and does not look at test scores."
        if has_score:
            return f"{admits}, and does not publish test scores to compare yours with."
        return f"{admits}."
    where = {"below": "is below", "inside": "is within", "above": "is above"}[fit.position]
    sentence = f"{admits}, and your {fit.test} of {fit.score} {where} its usual range ({fit.low} to {fit.high})"
    if fit.position == "below" and school.test_policy == "considered":
        return f"{sentence}, though you can apply without scores."
    if fit.position == "above" and school.admission_rate < NEVER_LIKELY_RATE:
        return f"{sentence}, but it turns down most people who apply."
    return f"{sentence}."


def miles_between(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lon1, lat2, lon2 = map(radians, (*a, *b))
    h = sin((lat2 - lat1) / 2) ** 2 + cos(lat1) * cos(lat2) * sin((lon2 - lon1) / 2) ** 2
    return 3958.8 * 2 * asin(sqrt(h))


def percent(rate: float) -> str:
    if 0 < rate < 0.01:
        return f"{rate * 100:.1f}%"
    return "99%" if 0.99 < rate < 1 else f"{rate * 100:.0f}%"
