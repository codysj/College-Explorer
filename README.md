# College Explorer

Find a college you can get into and afford. Answer a few questions and see all 1,573 public and
nonprofit four-year colleges in the US ranked for you, with what families like yours paid, an honest
read on your odds, and what graduates in your major earn.

Free. No ads, no account, and nothing you type is stored on a server unless you turn on sync.

[![CI](https://github.com/codysj/College-Explorer/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/codysj/College-Explorer/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

<img src="docs/media/explore.png" alt="Colleges ranked for a sample student, with price, odds, graduation rate, and pay for each" width="100%" />

## What a student can do

- **See their own price, not the sticker.** Federal data publishes what families in five income
  brackets really paid. The app uses the student's bracket and adds the out-of-state difference
  that most sites leave out: UC San Diego averages $12,470 a year after grants, but a student from
  another state should expect about $34,200 more.
- **Search the way they talk.** "Nursing in Ohio under 20k" and "small liberal arts near Boston"
  become filters they can see and remove. Words it can't use are named, not guessed at.
- **Know why.** Every college has a fit score from six categories the student can reweight, and
  each opens into the reasons and tradeoffs behind it.
- **Build a balanced list.** Reach, target, and likely, with deadlines, a checklist, calendar
  export, printing, and a link to share with a parent or counselor.
- **Compare award letters.** The part families find hardest. It separates grants from loans,
  projects four years, and flags the July 2026 caps on parent loans.

| | |
| --- | --- |
| <img src="docs/media/school.png" alt="A college profile showing price by family income" /> | <img src="docs/media/list.png" alt="A college list with a balance check and deadlines" /> |
| <img src="docs/media/compare.png" alt="Three colleges side by side" /> | <img src="docs/media/offers.png" alt="Three award letters compared over four years" /> |

## What is interesting underneath

The app is small on purpose. These are the decisions that took thought; the full list, with the
alternatives, is in [docs/decisions.md](docs/decisions.md).

**The data has a pipeline, not a dump.** One script pulls College Scorecard,
fills the four figures it lacks from other federal surveys, applies a written inclusion rule, checks
types and ranges, and prints a diff against the last release. The result is committed, so a data refresh is reviewed like code. The database load is one
transaction. School ids are federal ids, so a saved list survives a reload.

**Ranking is arithmetic anyone can check.** No model is involved. Each measure is a percentile
among real colleges instead of a hand-picked cutoff, a missing value never lowers a score, and every
constant is in [docs/scoring-methodology.md](docs/scoring-methodology.md). Changing the order for
any of nine sample students fails a test until someone updates it on purpose.

**A cache was the wrong fix.** The first version ranked colleges from Postgres and cached answers in
Redis. But two students almost never ask the same question, so a cache would rarely have the answer. The
1,573 colleges change once a year and fit in 115 MB, so the API now reads them once at startup and
computes every request from memory. On one laptop with a different student each time, ranking every
college went from 194 ms to 22 ms at the median and from 7 to 44 requests a second, with one fewer
service to run. When the same request repeats, the old cache is still faster;
[docs/performance.md](docs/performance.md) shows both.

**Sync without accounts.** Most users are minors, so there is no email or password to leak. A list
is stored under the hash of a random 128-bit code. Two devices editing at once are resolved by a
version check in one conditional `UPDATE` and a three-way merge in the browser, so notes written on
a phone and a laptop both survive.

**Privacy is in the design, not the policy.** Share links carry their data in the URL fragment,
which browsers never send. Award letters are compared on the device. Visitor counts use a keyed
hash that changes every day. The API logs the route, never what a
student sent. [The privacy page](apps/web/app/privacy/page.tsx) says what is kept, including the parts
that are not flattering.

**Typed end to end, tested against the real thing.** The frontend's types are generated from the
API's schema and CI fails if they drift. Browser tests run against the real API, database, and all
1,573 colleges, with no mocked responses, because the old mocks had drifted before.

**Search was measured, and the result is modest.** On 16 held-out queries the phrase interpreter
scored 0.54 against 0.38 for Postgres full-text search, but the interval on that difference
includes zero. It ships because its reading is visible and correctable, not because it won.
[Method and results](data/evaluation/README.md).

**A flaky test was a real bug.** About one slow first visit in 70 left the questions stuck on "Loading"
for good. It traced to how React retries a page whose code arrives late: it lost its place in the
server's HTML and rebuilt the document. With scripts delayed at random, failures went from 21 in 1,443
loads to none in 1,839. [The diagnosis](docs/decisions.md#d15-the-page-sits-in-a-keyed-fragment-and-address-changes-wait-a-tick)
is written up.

**Fast on a cheap phone.** On a simulated slow connection and processor, the main content of the four
pages measured appears within 2.5 seconds, and nothing jumps as they load. CI also runs automated
WCAG 2.2 AA checks on 15 pages and views, in light and dark.

```mermaid
flowchart LR
    subgraph device["Student's browser"]
        ui["Next.js"] <--> ws[("answers, list, offers")]
    end
    ui -->|"typed JSON"| api["FastAPI"]
    ui -.->|"optional sync"| api
    api --> corpus["in-memory snapshot<br/>of every college"]
    api -->|"synced lists, counts"| pg[("PostgreSQL")]
    pg -->|"at startup"| corpus
    etl["Scorecard + IPEDS<br/>fetch, validate, diff"] --> files["committed data"] --> pg
```

## Run it

With Docker, one command migrates, loads the data, and serves the app at http://localhost:3000:

```bash
cp .env.example .env
docker compose up --build
```

For development (Python 3.12, Node 22):

```bash
cp .env.example .env
docker compose up -d postgres
python3.12 -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cd apps/api && alembic upgrade head && python scripts/seed_database.py
uvicorn main:app --reload                                 # http://127.0.0.1:8000/docs
cd apps/web && npm ci && npm run dev                      # in a second terminal
```

Tests:

```bash
python -m pytest apps/api/tests            # set TEST_DATABASE_URL to include the Postgres ones
cd apps/web && npm run test:unit           # no servers needed
npm run test:e2e                           # needs the API running
```

## What it does not do

- **It has no public deployment yet.** Configuration for Vercel, AWS Lambda, and Neon is committed
  with a [runbook](docs/deployment.md), but it needs the owner's accounts.
- **It does not predict admission.** Federal data has test ranges and admit rates, not grades or
  essays, so it says reach, target, or likely and never a percentage.
- **It does not know deadlines.** No reliable public source exists, so students enter their own.
- **Prices are averages from past years** for students who received federal aid. Every profile links
  to the college's own calculator for a real estimate.
- **Weights are judgment.** The defaults are not fitted to student outcomes, which is why students
  can move them.

## About

College Explorer was first built by a three-person founding team and ran on AWS in 2024 and 2025,
where it served 7,600 unique users. This repository is a rebuilt continuation of that product. The
usage figure belongs to the earlier deployment, not to this code.

It is developed with AI coding agents under project rules kept in the repository
([CLAUDE.md](CLAUDE.md)): deterministic ranking only, no invented numbers, parameterized SQL only,
missing data never treated as zero.

Data is from the US Department of Education. College Explorer is not affiliated with it or with any
college, and is not admissions or financial advice. Released under the [MIT License](LICENSE).
