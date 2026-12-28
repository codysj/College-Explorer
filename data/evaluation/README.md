# Does the phrase interpreter find the right schools?

`/search/interpret` turns "nursing in Ohio under 20k" into filters with fixed rules (decision D6).
This folder checks it against the obvious alternative, Postgres full-text search over a text
description of each school. Results are in [results.md](results.md).

```bash
python apps/api/scripts/evaluate_retrieval.py --per-query
python apps/api/scripts/evaluate_retrieval.py --queries data/evaluation/holdout_queries.json
```

The full-text arms need `DATABASE_URL` and a running Postgres. School data comes from `data/seed`.

| File | What it is |
| --- | --- |
| `retrieval_queries.json` | 33 development queries. Rules and synonyms were tuned on these. |
| `holdout_queries.json` | 16 queries nothing was tuned on. |

## How a result is judged

Each query has a predicate, such as "in Texas, and engineering is one of its three largest
fields". A school is relevant when it satisfies the predicate. **RP@10** is the share of relevant
schools in the first ten results, out of as many as could be there, so a query with four relevant
schools can still score 1.0. Intervals come from resampling the queries 10,000 times.

## Read the numbers with these in mind

- **The labels favor a parser.** A predicate over structured fields is what the interpreter
  produces, so on "private universities in Illinois" it is close to being graded on its own output.
  Full-text search can only approximate that. A gap here is not evidence that students are happier.
- **The labels also penalize it in one place.** They come from the previous version of the app, and
  define "biology programs" as schools where biology is among the three largest fields. The
  interpreter returns every school that offers the major, largest school first, because that is
  what the filter means to a student. Those queries score low by design, and the rule was not
  changed to win them.
- **The sets are small and one person wrote them.** The intervals are wide, and shared blind spots are likely.
- **The held-out set is not perfectly blind.** Nothing was tuned on it and it was scored once, but
  its text was visible to the author while the new rules were being written.

## Labels were rewritten for the national dataset

Version 1 of both files covered 92 schools with different field names. Version 2 keeps every query
and translates each predicate field by field: region names became the states they stood for, size
codes became the enrollment counts that defined them, and "major in the top three" became a federal
subject area in the top three. Three hand-listed groups (HBCUs, Bay Area, one athletic conference)
were completed, since the old lists named only schools in the old dataset. The Bay Area label is a
map box, drawn separately from the interpreter's radius. Scores cannot be compared with version 1.
