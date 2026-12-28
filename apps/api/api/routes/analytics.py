from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from api.deps import get_corpus, get_db
from core.rate_limit import RateLimit, require_analytics_token
from repositories.analytics import AnalyticsRepository
from schemas.analytics import EventCreate, UsageSummary
from services.analytics import record_event, usage_summary
from services.corpus import Corpus

router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.post(
    "/events",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(RateLimit("events"))],
    summary="Count something that happened",
)
def create_event(event: EventCreate, request: Request, db: Session = Depends(get_db)) -> None:
    record_event(AnalyticsRepository(db), event, request)


@router.get(
    "/summary",
    response_model=UsageSummary,
    dependencies=[Depends(require_analytics_token)],
    summary="Daily visitors and event totals (operator only)",
)
def summary(
    days: int = Query(default=30, ge=1, le=365), db: Session = Depends(get_db), corpus: Corpus = Depends(get_corpus)
) -> UsageSummary:
    return usage_summary(AnalyticsRepository(db), corpus, days)
