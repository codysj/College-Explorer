import pytest
from fastapi.testclient import TestClient

from core import rate_limit
from main import app
from repositories.schools import CorpusRows, read_committed
from services.corpus import Corpus, corpus_from


@pytest.fixture(scope="session")
def rows() -> CorpusRows:
    return read_committed()


@pytest.fixture(scope="session")
def corpus(rows: CorpusRows) -> Corpus:
    return corpus_from(rows)


@pytest.fixture
def client(corpus: Corpus) -> TestClient:
    """The real app over the committed data. Not entered as a context manager, which would run the
    startup hook and need a database."""
    rate_limit._counters.clear()
    app.state.corpus = corpus
    return TestClient(app, raise_server_exceptions=False)
