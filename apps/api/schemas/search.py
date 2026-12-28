from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

from schemas.student import Category, Control, IncomeBracket, Region, Setting, Size, StateCode, StudentProfile

ChanceBand = Literal["likely", "target", "reach", "unknown"]
SortKey = Literal["fit", "name", "cost", "graduation_rate", "earnings", "admission_rate", "size", "distance"]
SpecialFocus = Literal["hbcu", "hispanic_serving", "tribal", "womens", "religious"]
Rate = Annotated[float, Field(ge=0, le=1)]


class SearchFilters(BaseModel):
    """Hard filters. A school with no data for a filtered field is excluded, and counted in
    SearchResponse.excluded_for_missing_data so the UI can say so."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(default="", max_length=100, description="Matches name, nickname, or city.")
    school_ids: list[int] | None = Field(default=None, max_length=60)
    major: str | None = Field(default=None, max_length=60, description="Only schools granting bachelor's degrees in it.")
    states: list[StateCode] = Field(default_factory=list, max_length=60)
    regions: list[Region] = Field(default_factory=list, max_length=7)
    controls: list[Control] = Field(default_factory=list, max_length=2)
    settings: list[Setting] = Field(default_factory=list, max_length=4)
    sizes: list[Size] = Field(default_factory=list, max_length=3)
    chances: list[ChanceBand] = Field(default_factory=list, max_length=4)
    focus: list[SpecialFocus] = Field(default_factory=list, max_length=5)
    max_cost: int | None = Field(default=None, ge=0, le=200_000, description="Compared with this student's estimated cost.")
    min_graduation_rate: Rate | None = None
    min_admission_rate: Rate | None = None
    max_admission_rate: Rate | None = None
    max_distance_miles: int | None = Field(default=None, ge=1, le=6000, description="Needs student.home_zip3.")
    near: str | None = Field(default=None, max_length=80, description='A city with a college in it, as "Boston, MA".')
    near_miles: int = Field(default=25, ge=1, le=500, description="Radius around `near`. Ignored without it.")
    test_optional: bool = False


class SearchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    filters: SearchFilters = Field(default_factory=SearchFilters)
    student: StudentProfile | None = Field(default=None, description="Omit for unpersonalized results; fit is then null.")
    sort: SortKey = "fit"
    descending: bool | None = Field(default=None, description="Defaults to the useful direction for the sort key.")
    page: int = Field(default=1, ge=1, le=500)
    page_size: int = Field(default=20, ge=1, le=60)
    include_points: bool = Field(default=False, description="Also return map points for every match, not just this page.")


class CostEstimate(BaseModel):
    """One year, after grants, before loans. See docs/scoring-methodology.md."""

    amount: int | None
    # income: the school's net price for this student's bracket. average: all aided students.
    basis: Literal["income", "average", "unknown"]
    income: IncomeBracket | None = None
    out_of_state_added: int = Field(default=0, description="Tuition difference added for a non-resident at a public school.")
    budget_difference: int | None = Field(default=None, description="Budget minus estimate. Negative means over budget.")


class Chance(BaseModel):
    band: ChanceBand
    explanation: str


class MajorOutcome(BaseModel):
    """How the student's chosen major looks at this school."""

    slug: str
    label: str
    offered: bool
    earnings: int | None = Field(default=None, description="Median, four years after finishing.")
    earnings_national: int | None = None
    debt: int | None = None


class CategoryFit(BaseModel):
    category: Category
    score: float | None = Field(description="0 to 100, or null when nothing about this school or student is known.")
    weight: float = Field(description="Share of the total after normalizing, 0 to 1.")


class Insight(BaseModel):
    category: Category
    text: str


class Fit(BaseModel):
    score: int = Field(ge=0, le=100)
    coverage: float = Field(ge=0, le=1, description="Share of the weighted score backed by published data.")
    categories: list[CategoryFit]
    reasons: list[Insight]
    tradeoffs: list[Insight]


class SchoolCard(BaseModel):
    school_id: int
    slug: str
    name: str
    city: str
    state: str
    region: Region
    control: Control
    setting: Setting | None
    size: Size | None
    undergraduates: int | None
    admission_rate: float | None
    graduation_rate: float | None
    median_earnings: int | None
    cost: CostEstimate
    chance: Chance
    distance_miles: int | None
    major: MajorOutcome | None
    fit: Fit | None


class MapPoint(BaseModel):
    school_id: int
    name: str
    latitude: float
    longitude: float
    fit: int | None
    band: ChanceBand


class HomePoint(BaseModel):
    """The middle of the student's three-digit ZIP area, not an address."""

    latitude: float
    longitude: float


class SearchResponse(BaseModel):
    ranking_version: str
    data_version: str
    results: list[SchoolCard]
    points: list[MapPoint] | None = None
    home: HomePoint | None = Field(default=None, description="With include_points, when student.home_zip3 is known.")
    page: int
    page_size: int
    total: int
    excluded_for_missing_data: int


class InterpretRequest(BaseModel):
    """In a body and never an address: people type their scores and income into the search box."""

    model_config = ConfigDict(extra="forbid")

    q: str = Field(min_length=1, max_length=200)


class InterpretedTerm(BaseModel):
    text: str = Field(description="The words this came from.")
    label: str = Field(description="How we read them.")


class InterpretedProfile(BaseModel):
    """What the phrase says about the student. Never applied here: offer to save it."""

    sat: int | None = None
    act: int | None = None
    income: IncomeBracket | None = None


class InterpretResponse(BaseModel):
    """A typed phrase turned into ordinary, removable filters."""

    query: str
    filters: SearchFilters
    sort: SortKey | None = None
    profile: InterpretedProfile
    terms: list[InterpretedTerm]


class SchoolSuggestion(BaseModel):
    school_id: int
    slug: str
    name: str
    city: str
    state: str
