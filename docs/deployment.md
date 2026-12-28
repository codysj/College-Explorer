# Deployment

**Status:** the configuration below is committed and linted in CI, but no public deployment has
been made yet. It needs three accounts that only the owner can create.

| Piece | Where | Cost at small scale |
| --- | --- | --- |
| Web | Vercel Hobby | Free |
| API | AWS Lambda, container image, public function URL | Inside the always-free allowance; a few cents a month for the stored image |
| PostgreSQL 16 | Neon free plan | Free, sleeps when idle |

Put everything in AWS `us-east-1` so the API and database are neighbors.

## 1. Database

Create a Neon project (Postgres 16) and copy the direct connection string. Change its scheme to
`postgresql+psycopg://` and keep `sslmode=require`. Load it from your machine:

```powershell
$env:DATABASE_URL = "postgresql+psycopg://USER:PASSWORD@HOST/neondb?sslmode=require"
cd apps/api
alembic upgrade head
python scripts/seed_database.py
Remove-Item Env:DATABASE_URL
```

## 2. API

Needs the AWS CLI, the SAM CLI, Docker running, and credentials from IAM Identity Center or an
IAM user, never the root account.

```powershell
sam build --template-file infra/aws/template.yaml
sam deploy --guided --resolve-image-repos
```

| Parameter | Value |
| --- | --- |
| `DatabaseUrl` | From step 1 |
| `CorsOrigins` | The Vercel URL from step 3. Use a placeholder first, then redeploy. |
| `AnalyticsSecret` | Any random string of 32 or more characters |
| `AnalyticsApiToken` | A random token to open `/usage`, or empty to keep it closed |
| `BudgetEmail`, `MonthlyBudgetUsd` | Where the cost alert goes, and at what amount |
| `ReservedConcurrency` | `0` on new accounts: their 10-execution quota already caps the function |

The stack prints `ApiUrl`. Later deploys are `sam build ...` and `sam deploy`.

The image is the same one Docker Compose runs. The AWS Lambda Web Adapter inside it starts
uvicorn and waits for `/health`; outside Lambda it does nothing. Migrations do not run on start.

## 3. Web

Import the repository in Vercel with the root directory `apps/web`, set `NEXT_PUBLIC_API_BASE_URL`
to `ApiUrl` and `NEXT_PUBLIC_SITE_URL` to the production address, and deploy. Then put that address
into `CorsOrigins` and run `sam deploy` again. The API URL is compiled in, so changing it needs a
new web deploy.

## 4. Check

- `<ApiUrl>ready` reports the database and the data version.
- On a phone: search, open a school, answer the questions, save two schools, compare, share a link.
- Record the first request after 15 idle minutes (cold start) and a warm one in `performance.md`.

## Refreshing the data

```powershell
python apps/api/scripts/fetch_scorecard.py --check   # report only
python apps/api/scripts/fetch_scorecard.py           # write data/seed
python apps/api/scripts/seed_database.py             # load it, in one transaction
```

Review the printed diff and the change in `data/seed` like any other change. The API reads the
corpus at startup, so redeploy or restart it afterwards. The ranking snapshot test will fail if
the new data moves the sample students' results; look at why before updating it.

## Rules

- Secrets live in Lambda and Vercel settings, never in the repository.
- `CORS_ORIGINS` lists exact origins, never a wildcard.
- Do not state uptime, latency, or usage numbers for production until they are measured there.
