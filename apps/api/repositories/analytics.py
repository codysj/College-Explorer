from datetime import date

from sqlalchemy import Date, cast, desc, func, insert, select
from sqlalchemy.orm import Session

from models.event import Event


class AnalyticsRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def add(self, name: str, school_id: int | None, visitor: str) -> None:
        self.db.execute(insert(Event).values(name=name, school_id=school_id, visitor=visitor))
        self.db.commit()

    def daily(self, days: int) -> list[tuple[date, int, int]]:
        """(day, distinct visitors, events), oldest first. Days are UTC, like the visitor key."""
        day = cast(func.timezone("UTC", Event.created_at), Date)
        rows = self.db.execute(
            select(day, func.count(func.distinct(Event.visitor)), func.count())
            .where(_recent(days)).group_by(day).order_by(day)
        )
        return [tuple(row) for row in rows]

    def totals(self, days: int) -> list[tuple[str, int]]:
        rows = self.db.execute(
            select(Event.name, func.count()).where(_recent(days)).group_by(Event.name).order_by(desc(func.count()), Event.name)
        )
        return [tuple(row) for row in rows]

    def top_schools(self, name: str, days: int, limit: int = 10) -> list[tuple[int, int]]:
        rows = self.db.execute(
            select(Event.school_id, func.count())
            .where(Event.name == name, Event.school_id.is_not(None), _recent(days))
            .group_by(Event.school_id)
            .order_by(desc(func.count()), Event.school_id)
            .limit(limit)
        )
        return [tuple(row) for row in rows]


def _recent(days: int):
    return Event.created_at >= func.now() - func.make_interval(0, 0, 0, days)
