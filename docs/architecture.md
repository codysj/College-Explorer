# Architecture

```mermaid
flowchart LR
    subgraph device["Student's browser"]
        ui["Next.js pages"] <--> ws[("Workspace<br/>localStorage: answers,<br/>list, offers")]
    end
    ui -->|"POST /search<br/>GET /schools/..."| api["FastAPI"]
    ui -.->|"optional sync<br/>X-Sync-Code"| api
    api --> corpus["Corpus<br/>immutable in-process snapshot"]
    api -->|"synced lists,<br/>usage counts"| pg[("PostgreSQL")]
    pg -->|"once, at startup"| corpus
    etl["fetch_scorecard.py<br/>validate, diff"] --> files["data/seed<br/>(committed)"] -->|"seed_database.py<br/>one transaction"| pg
```

Two kinds of data, handled differently because they behave differently.

**School data** is public, identical for everyone, and changes a few times a year. It is fetched,
validated, diffed against the last release, reviewed as a commit, loaded into Postgres in one
transaction, and read into memory once when the API starts. Every search, ranking, profile, and
similar-school request is then a pure function of the snapshot and the request, which makes it
fast, easy to test, and impossible to serve half-updated.

**Student data** belongs to the student. It lives in one versioned document in the browser. The
parts needed to compute a price or a fit travel with each search and are neither stored nor
logged. Sync is optional and stores the document under a hash of a code only the student has.
Offers are compared entirely on the device. Shared links carry their data in the URL fragment,
which never reaches a server.

## Where things are

| Path | What it does |
| --- | --- |
| `apps/api/ingestion`, `apps/api/scripts` | Fetch, validate, diff, and load federal data |
| `apps/api/repositories` | All SQL |
| `apps/api/services/corpus.py` | The snapshot and everything that can be computed once |
| `apps/api/services/personal.py` | Price for this family, reach/target/likely, distance |
| `apps/api/services/ranking.py` | The six category scores, reasons, and tradeoffs |
| `apps/api/services/{search,interpret,similar,profiles}.py` | Filtering, reading typed phrases, similar schools, profiles |
| `apps/api/services/{workspaces,analytics}.py` | Sync and anonymous counting |
| `apps/api/schemas` | The contract. The frontend's types are generated from it. |
| `apps/web/app` | Pages. School pages are server-rendered and cached for an hour. |
| `apps/web/lib` | Client workspace, sync, share links, offer math, formatting |
| `apps/web/components/ui` | The design system described in [design.md](design.md) |

## Rules that hold it together

- The browser never talks to the database, and SQL never leaves `repositories/`.
- `apps/web/types/api.gen.ts` is generated from the OpenAPI schema; CI fails if either drifts.
- A ranking change bumps `RANKING_VERSION`, and a snapshot of sample students' results must be
  updated on purpose.
- Unknown is `null` from the federal file to the screen. It is never zero and never lowers a score.

Why each piece is the way it is: [decisions.md](decisions.md).
