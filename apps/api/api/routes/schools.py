from fastapi import APIRouter, Depends, HTTPException, Query, Response

from api.deps import get_corpus
from schemas.schools import SchoolProfile, SimilarSchoolsResponse, SimilarVariant
from schemas.search import InterpretRequest, InterpretResponse, SchoolSuggestion, SearchRequest, SearchResponse
from services.corpus import Corpus
from services.interpret import interpret
from services.profiles import build_profile
from services.search import UnknownCity, search, suggest
from services.similar import similar_schools

router = APIRouter(tags=["schools"])

CACHEABLE = "public, max-age=3600"


@router.post("/search", response_model=SearchResponse, summary="Filter, personalize, and rank schools")
def search_schools(request: SearchRequest, corpus: Corpus = Depends(get_corpus)) -> SearchResponse:
    try:
        return search(corpus, request)
    except UnknownCity as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@router.post("/search/interpret", response_model=InterpretResponse, summary="Turn a typed phrase into filters")
def interpret_query(request: InterpretRequest, corpus: Corpus = Depends(get_corpus)) -> InterpretResponse:
    return interpret(corpus, request.q)


@router.get("/schools/suggest", response_model=list[SchoolSuggestion], summary="Typeahead by name or nickname")
def suggest_schools(
    response: Response,
    q: str = Query(min_length=1, max_length=80),
    limit: int = Query(default=8, ge=1, le=20),
    corpus: Corpus = Depends(get_corpus),
) -> list[SchoolSuggestion]:
    response.headers["Cache-Control"] = CACHEABLE
    return suggest(corpus, q, limit)


@router.get("/schools/{school_id}", response_model=SchoolProfile, summary="Everything published about one school")
def school_profile(school_id: int, response: Response, corpus: Corpus = Depends(get_corpus)) -> SchoolProfile:
    profile = build_profile(corpus, school_id)
    if profile is None:
        raise HTTPException(status_code=404, detail="School not found.")
    response.headers["Cache-Control"] = CACHEABLE
    return profile


@router.get("/schools/{school_id}/similar", response_model=SimilarSchoolsResponse, summary="Comparable schools")
def similar(
    school_id: int,
    response: Response,
    variant: SimilarVariant = "overall",
    limit: int = Query(default=6, ge=1, le=20),
    corpus: Corpus = Depends(get_corpus),
) -> SimilarSchoolsResponse:
    result = similar_schools(corpus, school_id, variant, limit)
    if result is None:
        raise HTTPException(status_code=404, detail="School not found.")
    response.headers["Cache-Control"] = CACHEABLE
    return result
