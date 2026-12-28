from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ingestion.dataset import read_dataset
from models.school import Dataset, Program, School, SchoolProgram

Row = Mapping[str, Any]


class EmptyDatabase(RuntimeError):
    pass


@dataclass(frozen=True)
class CorpusRows:
    """A release exactly as stored."""

    version: str
    refreshed_at: datetime
    reporting_years: dict[str, str]
    schools: list[Row]
    programs: list[Row]
    school_programs: list[Row]


def read_committed() -> CorpusRows:
    """The release in data/seed, for tests and offline scripts that should not need a database."""
    data = read_dataset()
    meta = data["meta"]
    return CorpusRows(
        version=meta["version"],
        refreshed_at=datetime.fromisoformat(meta["refreshed_at"]),
        reporting_years=meta["reporting_years"],
        schools=data["schools"],
        programs=data["programs"],
        school_programs=data["school_programs"],
    )


class SchoolRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def load(self) -> CorpusRows:
        dataset = self.db.scalars(select(Dataset).order_by(Dataset.loaded_at.desc()).limit(1)).first()
        schools = self._rows(School, School.id)
        if dataset is None or not schools:
            raise EmptyDatabase(
                "The database has no school data. Load it with: "
                "alembic upgrade head && python scripts/seed_database.py (from apps/api)"
            )
        return CorpusRows(
            version=dataset.version,
            refreshed_at=dataset.refreshed_at,
            reporting_years=dataset.reporting_years,
            schools=schools,
            programs=self._rows(Program, Program.cip4),
            school_programs=self._rows(SchoolProgram, SchoolProgram.school_id, SchoolProgram.cip4),
        )

    def _rows(self, model: Any, *order: Any) -> list[Row]:
        # Columns, not entities: 40,000 program rows load several times faster without the ORM.
        return list(self.db.execute(select(*model.__table__.columns).order_by(*order)).mappings())
