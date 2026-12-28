from fastapi import APIRouter, Depends, Response

from api.deps import get_corpus
from schemas.schools import MetaResponse, SchoolIndexEntry
from services.corpus import Corpus
from services.profiles import build_index, build_meta

router = APIRouter(tags=["reference"])


@router.get("/meta", response_model=MetaResponse, summary="Majors, states, national medians, and data vintage")
def meta(response: Response, corpus: Corpus = Depends(get_corpus)) -> MetaResponse:
    response.headers["Cache-Control"] = "public, max-age=3600"
    return build_meta(corpus)


@router.get("/schools", response_model=list[SchoolIndexEntry], summary="Every school's id and name, for the sitemap")
def school_index(response: Response, corpus: Corpus = Depends(get_corpus)) -> list[SchoolIndexEntry]:
    response.headers["Cache-Control"] = "public, max-age=3600"
    return build_index(corpus)
