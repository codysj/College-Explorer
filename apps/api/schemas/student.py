"""What a student tells us. Sent with each request that needs it, never stored or logged."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

IncomeBracket = Literal["0-30k", "30-48k", "48-75k", "75-110k", "110k+"]
Control = Literal["public", "private"]
Setting = Literal["city", "suburb", "town", "rural"]
# small: under 3,000 undergraduates; medium: 3,000 to 9,999; large: 10,000 and up.
Size = Literal["small", "medium", "large"]
Region = Literal["Northeast", "Southeast", "Midwest", "Southwest", "Mountain", "West", "Territories"]
# Only wishes the federal data can answer for a given school.
Want = Literal["small_classes", "housing", "division_1", "research", "graduates_on_time", "low_debt"]
ListStrategy = Literal["safer", "balanced", "ambitious"]
Category = Literal["cost", "academics", "outcomes", "admissions", "location", "campus"]

StateCode = Annotated[str, StringConstraints(pattern=r"^[A-Z]{2}$")]
# How much a category matters: 0 not at all, 1 a little, 2 somewhat, 3 a lot, 4 most of all.
Importance = Annotated[int, Field(ge=0, le=4)]


class Weights(BaseModel):
    model_config = ConfigDict(extra="forbid")

    cost: Importance = 3
    academics: Importance = 3
    outcomes: Importance = 2
    admissions: Importance = 2
    location: Importance = 2
    campus: Importance = 1


class StudentProfile(BaseModel):
    """Every field is optional: an unanswered question is left out of the score, not guessed."""

    model_config = ConfigDict(extra="forbid")

    major: str | None = Field(default=None, max_length=60, description="Major slug from GET /meta.")
    home_state: StateCode | None = None
    # First three digits only. Enough for distance, too coarse to identify a household.
    home_zip3: Annotated[str, StringConstraints(pattern=r"^\d{3}$")] | None = None
    income: IncomeBracket | None = None
    max_annual_cost: int | None = Field(default=None, ge=0, le=200_000)
    sat: int | None = Field(default=None, ge=400, le=1600)
    act: int | None = Field(default=None, ge=1, le=36)
    regions: list[Region] = Field(default_factory=list, max_length=7)
    max_distance_miles: int | None = Field(default=None, ge=1, le=6000)
    settings: list[Setting] = Field(default_factory=list, max_length=4)
    sizes: list[Size] = Field(default_factory=list, max_length=3)
    controls: list[Control] = Field(default_factory=list, max_length=2)
    wants: list[Want] = Field(default_factory=list, max_length=6)
    strategy: ListStrategy = "balanced"
    weights: Weights = Field(default_factory=Weights)
