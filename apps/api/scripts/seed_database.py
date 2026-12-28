"""Load data/seed into Postgres, replacing the corpus in one transaction.

    python apps/api/scripts/seed_database.py              # always reload
    python apps/api/scripts/seed_database.py --if-empty   # skip if this version is loaded

DELETE rather than TRUNCATE: TRUNCATE is not MVCC-safe, so a concurrent reader could see
an empty table. With DELETE readers keep the old corpus until the commit.
"""

from __future__ import annotations

import argparse
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import psycopg  # noqa: E402
from psycopg import sql  # noqa: E402
from psycopg.types.json import Jsonb  # noqa: E402

from core.config import get_settings  # noqa: E402
from ingestion import dataset as files  # noqa: E402

# Parents before children; deleted in reverse.
LOAD_ORDER = ("programs", "schools", "school_programs")


def load(database_url: str, data: dict, *, if_empty: bool = False) -> bool:
    """True if the corpus was replaced."""
    meta = data["meta"]
    url = database_url.replace("postgresql+psycopg://", "postgresql://", 1)
    with psycopg.connect(url) as connection, connection.cursor() as cursor:
        # Two loaders at once would otherwise both pass the delete and collide on insert.
        cursor.execute("LOCK TABLE datasets IN EXCLUSIVE MODE")
        if if_empty:
            cursor.execute("SELECT 1 FROM datasets WHERE version = %s", (meta["version"],))
            if cursor.fetchone():
                return False
        for table in (*reversed(LOAD_ORDER), "datasets"):
            cursor.execute(sql.SQL("DELETE FROM {}").format(sql.Identifier(table)))
        for table in LOAD_ORDER:
            names = files.columns(table)
            statement = sql.SQL("COPY {} ({}) FROM STDIN").format(
                sql.Identifier(table), sql.SQL(", ").join(map(sql.Identifier, names))
            )
            with cursor.copy(statement) as copy:
                for row in data[table]:
                    copy.write_row(
                        [Jsonb(row[name]) if isinstance(row[name], dict) else row[name] for name in names]
                    )
        cursor.execute(
            "INSERT INTO datasets (version, refreshed_at, reporting_years) VALUES (%s, %s, %s)",
            (meta["version"], datetime.fromisoformat(meta["refreshed_at"]), Jsonb(meta["reporting_years"])),
        )
    return True


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--if-empty", action="store_true", help="skip if this dataset version is already loaded")
    args = parser.parse_args()
    data = files.read_dataset()
    errors = files.validate(data)
    if errors:
        raise SystemExit("\n".join(errors[:20]))
    if load(get_settings().database_url, data, if_empty=args.if_empty):
        print(f"Loaded {data['meta']['version']}: " + ", ".join(f"{len(data[t])} {t}" for t in LOAD_ORDER))
    else:
        print(f"{data['meta']['version']} is already loaded.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
