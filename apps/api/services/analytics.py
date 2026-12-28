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


def usage_summary(repository: AnalyticsRepository, days: int) -> UsageSummary:
    def counts(rows: list[tuple[str, int]]) -> list[CountRow]:
        return [CountRow(key=key, count=count) for key, count in rows]

    return UsageSummary(
        days=[DailyUsage(day=day, visitors=visitors, events=events) for day, visitors, events in repository.daily(days)],
        events=counts(repository.totals(days)),
        most_saved=counts(repository.top_schools("school_saved", days)),
        most_viewed=counts(repository.top_schools("school_viewed", days)),
    )
