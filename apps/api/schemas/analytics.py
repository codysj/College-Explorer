from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict

EventName = Literal[
    "visit", "search", "school_viewed", "quiz_completed", "school_saved", "schools_compared",
    "offers_compared", "list_shared", "sync_created",
]


class EventCreate(BaseModel):
    """Nothing a student typed is accepted: an event is a name and, at most, a school."""

    model_config = ConfigDict(extra="forbid")

    event: EventName
    school_id: int | None = None


class DailyUsage(BaseModel):
    day: date
    visitors: int
    events: int


class CountRow(BaseModel):
    key: str
    count: int


class UsageSummary(BaseModel):
    days: list[DailyUsage]
    events: list[CountRow]
    most_saved: list[CountRow]
    most_viewed: list[CountRow]
