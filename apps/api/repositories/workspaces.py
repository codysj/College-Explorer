from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.orm import Session

from models.workspace import Workspace


class WorkspaceRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def create(self, code_hash: str, data: dict[str, Any]) -> tuple[int, datetime]:
        row = self.db.execute(
            insert(Workspace).values(code_hash=code_hash, data=data).returning(Workspace.version, Workspace.updated_at)
        ).one()
        self.db.commit()
        return row.version, row.updated_at

    def read(self, code_hash: str) -> Workspace | None:
        return self.db.scalars(select(Workspace).where(Workspace.code_hash == code_hash)).first()

    def save(self, code_hash: str, base_version: int, data: dict[str, Any]) -> tuple[int, datetime] | None:
        """One conditional UPDATE, so two devices saving at once cannot both win. None if nothing matched."""
        row = self.db.execute(
            update(Workspace)
            .where(Workspace.code_hash == code_hash, Workspace.version == base_version)
            .values(data=data, version=Workspace.version + 1, updated_at=func.now())
            .returning(Workspace.version, Workspace.updated_at)
        ).first()
        self.db.commit()
        return None if row is None else (row.version, row.updated_at)

    def exists(self, code_hash: str) -> bool:
        return self.db.scalar(select(Workspace.version).where(Workspace.code_hash == code_hash)) is not None

    def delete(self, code_hash: str) -> bool:
        result = self.db.execute(delete(Workspace).where(Workspace.code_hash == code_hash))
        self.db.commit()
        return result.rowcount > 0

    def delete_untouched_for(self, age: timedelta) -> int:
        result = self.db.execute(delete(Workspace).where(Workspace.updated_at < func.now() - age))
        self.db.commit()
        return result.rowcount
