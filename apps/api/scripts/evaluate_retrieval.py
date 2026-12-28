"""Compare the phrase interpreter with Postgres full-text search on labelled queries.

    python apps/api/scripts/evaluate_retrieval.py --per-query
    python apps/api/scripts/evaluate_retrieval.py --queries data/evaluation/holdout_queries.json

Needs DATABASE_URL for the full-text arms; school data comes from data/seed. What the numbers
do and do not show is in data/evaluation/README.md.

RP@10 is the share of relevant schools in the first ten results, out of as many as could be
there: hits / min(10, relevant). Both arms start from the same explicit filters and break ties
by enrollment, so they differ only in what they make of the words.
"""

import argparse
import json
import random
import statistics
import sys
from collections import defaultdict
from pathlib import Path

API_DIR = Path(__file__).resolve().parents[1]
EVALUATION_DIR = API_DIR.parents[1] / "data" / "evaluation"
sys.path.insert(0, str(API_DIR))

from sqlalchemy import create_engine, text  # noqa: E402

from core.config import get_settings  # noqa: E402
from repositories.schools import read_committed  # noqa: E402
from schemas.search import SearchFilters, SearchRequest  # noqa: E402
from services.corpus import FIELDS, STATE_NAMES, Corpus, School, corpus_from, normalize  # noqa: E402
from services.interpret import interpret  # noqa: E402
from services.search import search  # noqa: E402

TOP = 10
RESAMPLES = 10_000

# The query is any of its words, ranked by how many match and how close together, which is what
# the previous engine used. Documents travel with the query: this is an evaluation, not a server.
FULL_TEXT = text("""
    SELECT t.id
    FROM unnest(CAST(:ids AS bigint[]), CAST(:documents AS text[]), CAST(:sizes AS bigint[])) AS t(id, document, size),
         websearch_to_tsquery('english', :query) AS q
    WHERE to_tsvector('english', t.document) @@ q
    ORDER BY ts_rank_cd(to_tsvector('english', t.document), q, 32) DESC, t.size DESC, t.id
    LIMIT :top
""")


def top_fields(school: School) -> list[str]:
    shares = sorted(((-share, key) for key, share in school.program_mix.items() if share), key=lambda item: item)
    return [key for _, key in shares[:3]]


def is_relevant(school: School, predicate: dict) -> bool:
    """Every key must hold. An unknown key is a mistake in the labels, so it raises."""
    checks = {
        "id_in": lambda v: school.id in v,
        "state_in": lambda v: school.state in v,
        "control": lambda v: school.control == v,
        "setting_in": lambda v: school.setting in v,
        "undergraduates_between": lambda v: school.undergraduates is not None and v[0] <= school.undergraduates <= v[1],
        "division_in": lambda v: school.athletics_division in v,
        "max_net_price": lambda v: school.net_price is not None and school.net_price <= v,
        "max_admission_rate": lambda v: school.admission_rate is not None and school.admission_rate <= v,
        "max_ratio": lambda v: school.student_faculty_ratio is not None and school.student_faculty_ratio <= v,
        "top_field_any": lambda v: not set(v).isdisjoint(top_fields(school)),
        "offers_field": lambda v: bool(school.program_mix.get(v)),
        "focus": lambda v: v in school.focus,
        "inside": lambda v: school.latitude is not None and v[0] <= school.latitude <= v[1] and v[2] <= school.longitude <= v[3],
    }
    return all(checks[key](value) for key, value in predicate.items())


def document(school: School, programs: bool) -> str:
    names = dict(FIELDS.values())
    parts = [
        school.name, *school.nicknames, f"{school.city}, {STATE_NAMES[school.state]} {school.state}", school.region,
        f"{school.control} {school.setting} {school.size or ''}", ", ".join(names.get(key, key.replace("_", " ")) for key in top_fields(school)),
        " ".join(school.focus).replace("_", " ").replace("hbcu", "hbcu historically black"),
        (school.athletics_division or "").replace("D", "Division "),
    ]
    if programs:
        parts += [program.title for program in school.programs]
    return "\n".join(part for part in parts if part)


def interpreter_arm(corpus: Corpus, query: dict) -> list[int]:
    read = interpret(corpus, query["query"])
    filters = read.filters.model_copy(update=query.get("filters", {}))
    request = SearchRequest(filters=SearchFilters(**filters.model_dump()), sort=read.sort or "fit", page_size=TOP)
    return [card.school_id for card in search(corpus, request).results]


def full_text_arm(connection, corpus: Corpus, query: dict, documents: dict[int, str]) -> list[int]:
    terms = " or ".join(normalize(query["query"]).split())
    allowed = passing(corpus, query)
    values = {
        "ids": [s.id for s in allowed], "documents": [documents[s.id] for s in allowed],
        "sizes": [s.undergraduates or 0 for s in allowed], "query": terms, "top": TOP,
    }
    return list(connection.execute(FULL_TEXT, values).scalars())


def passing(corpus: Corpus, query: dict) -> list[School]:
    filters = SearchFilters(**query.get("filters", {}))
    found, page = [], 1
    while True:
        result = search(corpus, SearchRequest(filters=filters, page=page, page_size=60))
        found += [corpus.by_id[card.school_id] for card in result.results]
        if len(found) >= result.total or not result.results:
            return found
        page += 1


def interval(values: list[float]) -> tuple[float, float]:
    """95% bootstrap interval of the mean, resampling queries. Seeded, so a rerun agrees."""
    rng = random.Random(0)
    means = sorted(statistics.fmean(rng.choices(values, k=len(values))) for _ in range(RESAMPLES))
    return means[int(0.025 * RESAMPLES)], means[int(0.975 * RESAMPLES)]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--queries", type=Path, default=EVALUATION_DIR / "retrieval_queries.json")
    parser.add_argument("--per-query", action="store_true")
    args = parser.parse_args()
    corpus = corpus_from(read_committed())
    queries = json.loads(args.queries.read_text(encoding="utf-8"))["queries"]
    arms = {"interpreter": {}, "full text": {}, "full text, all programs": {}}
    short = {s.id: document(s, programs=False) for s in corpus.schools}
    long = {s.id: document(s, programs=True) for s in corpus.schools}

    scored = []
    with create_engine(get_settings().database_url).connect() as connection:
        for query in queries:
            relevant = {s.id for s in passing(corpus, query) if is_relevant(s, query["relevant_if"])}
            if not relevant:
                print(f"skipped {query['id']}: no school in this dataset satisfies its label")
                continue
            scored.append(query)
            for name, found in (
                ("interpreter", interpreter_arm(corpus, query)),
                ("full text", full_text_arm(connection, corpus, query, short)),
                ("full text, all programs", full_text_arm(connection, corpus, query, long)),
            ):
                arms[name][query["id"]] = len(relevant.intersection(found)) / min(TOP, len(relevant))
            if args.per_query:
                row = "  ".join(f"{arms[name][query['id']]:.1f}" for name in arms)
                print(f"{row}  {len(relevant):4d} relevant  {query['id']}: {query['query']}")

    print(f"\n{args.queries.name}, {corpus.version}, {len(scored)} queries, RP@{TOP} with 95% bootstrap intervals")
    for name, results in arms.items():
        low, high = interval(list(results.values()))
        print(f"  {name:24} {statistics.fmean(results.values()):.2f}  ({low:.2f} to {high:.2f})")
    best = max(("full text", "full text, all programs"), key=lambda name: statistics.fmean(arms[name].values()))
    gaps = [arms["interpreter"][q["id"]] - arms[best][q["id"]] for q in scored]
    low, high = interval(gaps)
    print(f"  interpreter minus {best}: {statistics.fmean(gaps):+.2f}  ({low:+.2f} to {high:+.2f})")

    by_category = defaultdict(list)
    for query in scored:
        by_category[query["category"]].append(query["id"])
    print("\n  " + "category".ljust(20) + "n".rjust(3) + "".join(name.rjust(26) for name in arms))
    for category, ids in by_category.items():
        means = "".join(f"{statistics.fmean(arms[name][i] for i in ids):.2f}".rjust(26) for name in arms)
        print("  " + category.ljust(20) + str(len(ids)).rjust(3) + means)


if __name__ == "__main__":
    main()
