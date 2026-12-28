from typing import Literal

from pydantic import BaseModel, Field

from schemas.search import SpecialFocus
from schemas.student import Control, IncomeBracket, Region, Setting, Size

TestPolicy = Literal["required", "recommended", "considered", "not_considered", "unknown"]


class ScoreRange(BaseModel):
    """The middle half of enrolled students who submitted scores."""

    low: int
    high: int


class Admissions(BaseModel):
    admission_rate: float | None
    open_admission: bool
    test_policy: TestPolicy
    sat_reading: ScoreRange | None
    sat_math: ScoreRange | None
    act: ScoreRange | None


class Costs(BaseModel):
    cost_of_attendance: int | None = Field(description="Tuition, housing, food, books. In-state at public schools.")
    tuition_in_state: int | None
    tuition_out_of_state: int | None
    net_price: int | None = Field(description="Average after grants. In-state students only at public schools.")
    net_price_by_income: dict[IncomeBracket, int | None]
    average_grant: int | None
    pell_share: float | None
    median_debt: int | None
    price_calculator_url: str | None


class Outcomes(BaseModel):
    graduation_rate: float | None = Field(description="Within six years.")
    graduation_rate_4yr: float | None
    retention_rate: float | None
    median_earnings: int | None = Field(description="Ten years after starting, students who received federal aid.")


class StudentBody(BaseModel):
    undergraduates: int | None
    size: Size | None
    women_share: float | None
    first_generation_share: float | None
    race_ethnicity: dict[str, float]


class Campus(BaseModel):
    housing: bool | None
    athletics_division: str | None
    student_faculty_ratio: float | None
    research_level: Literal["very_high", "high"] | None
    focus: list[SpecialFocus]
    religious_affiliation: str | None


class ProgramOutcome(BaseModel):
    cip4: str
    title: str
    major: str | None = Field(description="Slug of the student-facing major this belongs to, if any.")
    earnings: int | None = Field(description="Median, four years after finishing.")
    earnings_national: int | None
    debt: int | None


class NationalMedians(BaseModel):
    """Medians across every school in the corpus, for context beside a school's own numbers."""

    admission_rate: float
    graduation_rate: float
    graduation_rate_4yr: float
    retention_rate: float
    net_price: int
    median_earnings: int
    median_debt: int
    student_faculty_ratio: float


class SchoolProfile(BaseModel):
    school_id: int
    slug: str
    name: str
    nicknames: list[str]
    city: str
    state: str
    region: Region
    latitude: float | None
    longitude: float | None
    control: Control
    setting: Setting | None
    website: str | None
    admissions: Admissions
    costs: Costs
    outcomes: Outcomes
    students: StudentBody
    campus: Campus
    programs: list[ProgramOutcome] = Field(description="Bachelor's programs, highest published earnings first.")
    national: NationalMedians
    reporting_years: dict[str, str] = Field(description="Metric group to the year or cohort it describes.")
    data_version: str


SimilarVariant = Literal["overall", "cheaper", "easier_to_get_into", "higher_graduation"]


class SimilarSchool(BaseModel):
    school_id: int
    slug: str
    name: str
    city: str
    state: str
    admission_rate: float | None
    net_price: int | None
    graduation_rate: float | None
    undergraduates: int | None
    reasons: list[str]


class SimilarSchoolsResponse(BaseModel):
    school_id: int
    variant: SimilarVariant
    results: list[SimilarSchool]


class MajorOption(BaseModel):
    slug: str
    label: str
    family: str


class SchoolIndexEntry(BaseModel):
    school_id: int
    slug: str
    name: str
    state: str


class MetaResponse(BaseModel):
    data_version: str
    refreshed_at: str
    ranking_version: str
    school_count: int
    program_count: int
    majors: list[MajorOption]
    states: list[str]
    national: NationalMedians
    reporting_years: dict[str, str]
