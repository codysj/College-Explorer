# API contract

The exact schema is `apps/web/types/openapi.json`, generated from the code and checked in CI. This
page is what the schema does not say. After changing a route or schema:

```bash
python apps/api/scripts/export_openapi.py > apps/web/types/openapi.json
cd apps/web && npm run generate:api-types
```

| Endpoint | Purpose | Cached |
| --- | --- | --- |
| `POST /search` | Filter, personalize, rank, page | no |
| `POST /search/interpret` | Turn a phrase into filters | no |
| `GET /schools/suggest?q=&limit=` | Typeahead by name or nickname | 1 hour |
| `GET /schools/{id}` | Everything published about one school | 1 hour |
| `GET /schools/{id}/similar?variant=&limit=` | Comparable schools | 1 hour |
| `GET /schools` | Every id, slug, name, and state, for the sitemap | 1 hour |
| `GET /meta` | Majors, states, national medians, data vintage | 1 hour |
| `POST`, `GET`, `PUT`, `DELETE /workspace` | Sync a list between devices | no |
| `POST /analytics/events` | Count something that happened | no |
| `GET /analytics/summary?days=` | Usage totals, for the operator | no |
| `GET /health`, `GET /ready` | Process is up; database answers and which data release is served | no |

School ids are federal UNITIDs. Slugs are for readable URLs and are **not unique** (there are two
Westminster Colleges), so always look schools up by id. `null` means the school does not publish it. It is
never zero. Rates are fractions from 0 to 1, and money is whole dollars.

## Search

```json
POST /search
{
  "student": {"major": "nursing", "home_state": "OH", "home_zip3": "432", "income": "30-48k", "sat": 1080, "max_annual_cost": 18000},
  "filters": {"near": "Columbus, OH", "max_cost": 20000},
  "sort": "fit", "page": 1, "page_size": 20
}
```

One result, shortened:

```json
{
  "school_id": 204176, "name": "Mount Carmel College of Nursing",
  "cost": {"amount": 7184, "basis": "income", "income": "30-48k", "out_of_state_added": 0, "budget_difference": 10816},
  "chance": {"band": "likely", "explanation": "Admits 84% of applicants and does not look at test scores."},
  "distance_miles": 3,
  "major": {"slug": "nursing", "offered": true, "earnings": 77510, "earnings_national": 88910, "debt": 22082},
  "fit": {
    "score": 79, "coverage": 1.0,
    "categories": [{"category": "cost", "score": 96.0, "weight": 0.25}],
    "reasons": [{"category": "cost", "text": "About $7,200 a year for your family's income, $10,800 under budget."}],
    "tradeoffs": [{"category": "outcomes", "text": "Nursing graduates here earn about $77,500 four years out, $11,400 below the national median for the major."}]
  }
}
```

- **`student` is optional** and so is every field in it. Without it `fit` is null and `sort: "fit"`
  means largest first. A `major` slug that no longer exists is treated as unanswered.
- **Filters** combine with "and". Inside a list ("states") any value will do, except `focus`, where a
  school must match all of them. `max_cost` compares with this student's estimate, not a list price.
- **Missing data**: a school that does not publish something a filter needs is left out and counted in
  `excluded_for_missing_data`. `max_distance_miles` without `home_zip3` leaves out every school.
- **`near`** is a city with a college in it, `"Boston, MA"`, with `near_miles` around it (default 25).
  Without a state, the one with the most students is used. An unknown city is a 422.
- **Sorting** starts in the useful direction (cheapest, highest earning). `descending` overrides it.
  Schools without the value come last either way. With a major chosen, `earnings` is that major's.
- **`include_points`** adds a map point for every match, not only this page, and `home`, the middle of
  the student's ZIP area.

How scores work is in [scoring-methodology.md](scoring-methodology.md).

## Interpret

A POST, because students type scores and incomes here, and those never go in an address. `q` is 1 to
200 characters.

```json
{"q": "small liberal arts near boston with good vibes, 1200 sat"}
```

```json
{
  "filters": {"sizes": ["small"], "controls": ["private"], "near": "Boston, MA", "near_miles": 25},
  "sort": null,
  "profile": {"sat": 1200, "act": null, "income": null},
  "terms": [
    {"text": "small liberal arts", "label": "Small private colleges, the closest match to “liberal arts college”"},
    {"text": "near boston", "label": "Within 25 miles of Boston, MA"},
    {"text": "vibes", "label": "Not used: we did not understand this"},
    {"text": "1200 sat", "label": "Not used: grades and scores belong in your profile"}
  ]
}
```

`filters` can be sent to `/search` as it is (defaults are omitted above). `terms` follow the order of the
phrase. **A label starting with `Not used` means the words changed nothing**, and says why. That includes
anything after a "not": there is no filter against something, so "not in Texas" is never read as Texas.

`profile` is what the phrase says about the student: an exact score, or an income as a bracket. It has
the names and values of `student` in `/search`, and nothing here uses it, so offer to save it.

## Similar

`variant` is `overall`, `cheaper`, `easier_to_get_into`, or `higher_graduation`. The list can be
short or empty, since a poor match is not offered. Each result has up to three `reasons`.

## Sync

A list syncs without an account. The code is the only credential, so it travels in the `X-Sync-Code`
header and never in a URL. The server keeps only its SHA-256.

1. `POST /workspace` with `{"data": {...}, "base_version": 0}` returns `201` with `code`, `version`,
   and `updated_at`. The code is shown once and cannot be recovered.
2. `GET /workspace` returns `data` and `version`.
3. `PUT /workspace` sends `data` and the `base_version` it was edited from, and returns the new `version`.
   If another device saved first, the answer is `409`: fetch, merge, and try again.
4. `DELETE /workspace` removes the server copy.

Codes ignore case, spaces, and hyphens, and read O as 0 and I or L as 1. `data` is any JSON object up to
64 KB, stored without being read. A list nobody has saved for 12 months is deleted.

## Analytics

`{"event": "school_saved", "school_id": 204796}`. Event names are a fixed list and nothing a student
typed is accepted. Visitors are counted with a keyed hash of address and browser that changes daily, so
no address is stored and visits cannot be linked across days. `/analytics/summary` needs
`X-Analytics-Token` outside development, and refuses to run in production without one configured.

## Errors

Every error has one shape:

```json
{"error": {"code": "validation_error", "message": "student.sat: Input should be less than or equal to 1600"}}
```

| Status | Code | When |
| --- | --- | --- |
| 401 | `http_401` | Wrong or missing analytics token |
| 404 | `http_404` | No such school, or no list matches the code |
| 409 | `http_409` | Another device saved this list first |
| 413 | `http_413` | Body over 100 KB, or a synced list over 64 KB |
| 422 | `validation_error` | A field is wrong or unknown. The message starts with its name |
| 422 | `http_422` | `near` names a city with no college |
| 429 | `http_429` | More than 300 requests a minute to sync or analytics, or 30 a minute to start a list (`POST /workspace`). A classroom shares one address. See `Retry-After` |
| 500 | `internal_server_error` | A bug. Quote `X-Request-ID` |
| 503 | `http_503` | The database is unreachable (search and profiles keep working from memory), or the usage summary has no token configured |

Every response carries `X-Request-ID`. Logs hold the route, status, and time, never a body or a query.
