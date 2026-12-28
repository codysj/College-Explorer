# College Explorer

Helps US high-school students find, afford, and choose a four-year college, using federal data.

Why things are the way they are: docs/decisions.md (read before changing behavior)
Current work: tasks.md (always check before starting work)
Architecture: docs/architecture.md
Visual design: docs/design.md (read before touching UI)
API contract: docs/api-contract.md
Scoring methodology: docs/scoring-methodology.md
Data dictionary: docs/data-dictionary.md
History, including the original spec: docs/archive/

## Stack
- Frontend: Next.js App Router + TypeScript + Tailwind, own components in components/ui (apps/web)
- Backend: FastAPI + Pydantic + SQLAlchemy (apps/api)
- DB: PostgreSQL 16 (Docker for dev, Neon planned for prod). School data is read into memory at startup.
- Tests: pytest (backend), Playwright (frontend: `unit` project for pure functions, `chromium` for journeys)
  - No Vitest/RTL. The pure helpers run under Playwright's own runner; a second runner would be
    config and CI time for coverage that exists. Add it if component-level tests become the bottleneck.

## Commands
- Web: `cd apps/web && npm run dev | npm run lint | npm run typecheck | npm run build`
- Web tests: `cd apps/web && npm run test:unit` (no servers), `npm run test:e2e` (needs the API on :8000)
- API: `cd apps/api && python -m uvicorn main:app --reload`
- API tests: `python -m pytest apps/api/tests` from the repo root; set `TEST_DATABASE_URL` to include the Postgres ones
- DB: `docker compose up -d postgres`, then `cd apps/api && alembic upgrade head && python scripts/seed_database.py`
- Contract change: `python apps/api/scripts/export_openapi.py > apps/web/types/openapi.json`, then `npm run generate:api-types` in apps/web
- Refresh data: `python apps/api/scripts/fetch_scorecard.py --check` to review, without `--check` to write (needs `SCORECARD_API_KEY`)
- Search evaluation: `python apps/api/scripts/evaluate_retrieval.py`
- Load test: `python apps/api/scripts/load_test.py`
- Page speed: `cd apps/web && node scripts/page-speed.mjs` against a production build
- Deploy: docs/deployment.md

Uses npm (package-lock.json) and a plain venv + requirements.txt. There is no pnpm
lockfile, pyproject.toml, or uv.lock - do not use `pnpm` or `uv run`.
Use 127.0.0.1, not localhost, in database URLs: on Windows with Docker each localhost connection takes ~10 s.

## Hard rules
- Never replace deterministic ranking with LLM output
- Never invent performance numbers — mark as placeholder if not measured
- Never use string-concatenated SQL; parameterized only
- Missing data is never zero unless zero is semantically correct, and it never lowers a score
- All API responses are typed (Pydantic on backend, generated types on frontend)
- A student's income, scores, notes, offers, and sync code never go in a URL, a log, or an analytics event

## Conventions
- Repository pattern: SQL stays in repositories/, never in route handlers
- Every ranking change bumps `RANKING_VERSION`, updates docs/scoring-methodology.md, and updates the
  sample-student snapshot on purpose
- New endpoints update docs/api-contract.md in the same commit
- A decision worth arguing about gets an entry in docs/decisions.md

## Definition of done
Functional + Technical + Tested + UX-coherent + Documented.
Don't claim a milestone is done until all five gates pass.
