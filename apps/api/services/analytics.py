"""Counting visitors without tracking them (docs/decisions.md D13)."""

import hashlib
import hmac
import secrets
from datetime import UTC, datetime

from fastapi import Request

from core.config import get_settings
from core.rate_limit import client_identifier
from repositories.analytics import AnalyticsRepository
from schemas.analytics import CountRow, DailyUsage, EventCreate, UsageSummary
from services.corpus import Corpus

# Without a configured secret, visitor counts reset on restart instead of becoming guessable.
_PROCESS_SECRET = secrets.token_hex(32)


def visitor_key(request: Request, today: str | None = None) -> str:
    """Same person, same day, same key. Tomorrow's key cannot be linked to today's."""
    secret = get_settings().analytics_secret or _PROCESS_SECRET
    day = today or datetime.now(UTC).date().isoformat()
    message = "|".join((day, client_identifier(request), request.headers.get("user-agent", "")))
    return hmac.new(secret.encode(), message.encode(), hashlib.sha256).hexdigest()[:16]


def record_event(repository: AnalyticsRepository, event: EventCreate, request: Request) -> None:
    known = event.school_id in request.app.state.corpus.by_id
    repository.add(event.event, event.school_id if known else None, visitor_key(request))


def usage_summary(repository: AnalyticsRepository, corpus: Corpus, days: int) -> UsageSummary:
    def counts(rows: list[tuple[str, int]]) -> list[CountRow]:
        return [CountRow(key=key, count=count) for key, count in rows]

    def schools(event: str) -> list[CountRow]:
        # Names come from the corpus, so they match what students see. A school may have left it since.
        return counts([
            (corpus.by_id[id_].name if id_ in corpus.by_id else f"School {id_}", count)
            for id_, count in repository.top_schools(event, days)
        ])

    return UsageSummary(
        days=[DailyUsage(day=day, visitors=visitors, events=events) for day, visitors, events in repository.daily(days)],
        events=counts(repository.totals(days)),
        most_saved=schools("school_saved"),
        most_viewed=schools("school_viewed"),
    )
