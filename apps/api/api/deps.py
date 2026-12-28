from collections.abc import Generator

from fastapi import Request
from sqlalchemy.orm import Session

from db.session import SessionLocal
from services.corpus import Corpus


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_corpus(request: Request) -> Corpus:
    """The immutable school snapshot loaded at startup (see docs/decisions.md D8)."""
    return request.app.state.corpus
