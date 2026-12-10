# CSS ERP — As-Sunnah Foundation, Charity & Social Service Department

ERP for the Charity & Social Service Department of As-Sunnah Foundation: volunteers, beneficiaries, applications, distribution and construction projects, dawah, budgets, SOP documents and monitoring, with an offline-first mobile PWA for field volunteers. It is built with Claude Code under a written project constitution.

Repository: https://github.com/rajuofficialasf-hub/charity_ERP

## Where things are

| Path | What it is |
|---|---|
| `CLAUDE.md` | Instructions Claude Code loads in every session; it imports the constitution |
| `docs/MASTER_PROMPT.md` | The project constitution: rules, 49 approved decisions, roadmap, standards |
| `docs/source/ERP_BLUEPRINT_BN.md` | The business blueprint in Bengali, the top business authority. Diagrams are in `docs/source/images/` |
| `docs/PLAN.md` | The owner's step-by-step plan: 78 task prompts for Phase 0-6 (Bengali guidance, English prompts) |
| `docs/MODEL_GUIDE.md` | Which Claude model and effort level to use for each of the 78 tasks, why, and what to do when a usage limit runs out (Bengali) |
| `docs/ui/DESIGN_BRIEF.md` | The owner's design decisions from the 2026-10-10 interview: look, devices, digits, photos, notifications |
| `docs/ui/brand/colors.md` | The asf colour tokens with contrast checks in light and dark, the fonts, and the record of the earlier brand taken from the Foundation's website |
| `docs/STATUS.md` | Session hand-off: current phase, next task, open decisions, known issues |
| `docs/source/README.md` | Input files the owner still has to supply (mockups, SOP, samples, location data) |
| `.claude/commands/` | Project slash commands: `/css-start`, `/css-end`, `/css-fix`, `/css-change`, `/css-bug`, `/css-review`, `/css-docsync`, `/css-status`, `/css-gate`, `/css-uat` |

## Working with Claude Code

1. Open this folder in Claude Code (terminal: `claude`, or the Claude desktop app, Code tab).
2. Pick the model and effort level for the next task from `docs/MODEL_GUIDE.md`, then run `/css-start`. Claude reports where the project stands and waits.
3. Switch to plan mode (Shift+Tab), paste the next task prompt from `docs/PLAN.md` section 4, review the plan, approve.
4. When the task is done, run `/css-end`: tests, `docs/STATUS.md`, commit, report.

বাংলায় সংক্ষেপে: `docs/MODEL_GUIDE.md` থেকে টাস্কের মডেল বেছে ফোল্ডারে `claude` চালান, `/css-start` দিন, plan mode চালু করে `docs/PLAN.md` থেকে পরের টাস্কের প্রম্পট পেস্ট করুন, কাজ শেষে `/css-end` দিন।

## Application setup

Phase 1 has started: the repository holds the scaffold of task T1.1 (no business features yet).

### Prerequisites

- Node.js 24 LTS, 24.16.0 or later (`.nvmrc`; older 24.x releases abort test workers on Windows, D-164) and pnpm 12 (`corepack enable` or `npm install -g pnpm@12.10.1`)
- Docker Desktop with the engine running (Docker Compose v2.20 or newer)
- Git with LF line endings (`.gitattributes` enforces them)

### First run, one command (everything in Docker)

```bash
docker compose up
```

On a fresh clone this builds the small development image (`docker/app/Dockerfile.dev`), starts PostgreSQL 17, SeaweedFS (the local S3 stand-in) and Mailpit, installs the workspace into Docker volumes (`setup`), migrates and seeds the development database with the demo accounts (`migrate`; `docs/testing/DEMO_ACCOUNTS.md`, dummy OTP `123456`), then starts the API on http://127.0.0.1:4000 and the web app on http://127.0.0.1:3000 (`infra/docker-compose.app.yml`). Every port binds to 127.0.0.1 only. The `setup` and `migrate` steps are idempotent, so a repeated `docker compose up` changes nothing; when `migrate` fails, `api` and `web` stay down: read `docker compose logs migrate` first. Source changes on the host reach the containers (bind mount, polling), so editing works as usual; `docker compose down` stops everything and keeps the data volumes.

Checklist run on 2026-10-12 (Windows 11, Docker Desktop): `docker compose up` → `setup` and `migrate` completed → http://127.0.0.1:3000/login signs in with a demo account → `docker compose down`.

### First run, services in Docker and the apps on the host

```bash
pnpm install
docker compose up -d postgres seaweedfs seaweedfs-init mailpit
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
pnpm db:migrate && pnpm db:load-locations && pnpm db:seed --set all
pnpm dev
```

The web app runs at http://127.0.0.1:3000 (Vite, proxying `/api/v1` to the API) and the API at http://localhost:4000 (liveness: http://localhost:4000/api/v1/healthz, readiness: http://localhost:4000/api/v1/readyz; business routes under `/api/v1`). For Playwright, install the browser once: `pnpm --filter @css/web exec playwright install chromium`.

### Layout

| Path | Contents |
|---|---|
| `apps/api` | Express 5 REST API (`/api/v1`, `src/server.ts`) and the pg-boss worker (`src/worker.ts`), Prisma schema and migrations in `prisma/` |
| `apps/web` | Vite React single-page PWA (`src/`: React Router, TanStack Query, use-intl, Serwist service worker), the asf UI system in `src/ui/` (contract, tokens, the asf template on MUI core; pages import only `@/ui`), Playwright tests in `e2e/` |
| `packages/shared` | Pure TypeScript shared by API and PWA: zod schemas, permission names, i18n keys, business-rule functions |
| `packages/config` | Shared tsconfig, ESLint and Prettier configuration |
| `infra/` | Docker Compose file for development services |
| `scripts/` | Repository checks (`check-docs.mjs`) |

### Scripts (run from the root)

| Command | What it does |
|---|---|
| `pnpm dev` | Builds the shared packages, then runs web and API in watch mode |
| `pnpm build` | Builds every package and app |
| `pnpm test` | Unit, component, API and database integration tests (Vitest, all packages; the database tests need `docker compose up -d`) |
| `pnpm test:coverage` | The same with a coverage report |
| `pnpm e2e` | Builds the packages, the API and the PWA with the dev asf gallery (`/dev/asf`), then runs Playwright (mobile and desktop) against the API on a fresh `css_erp_test_e2e` database with the demo accounts (needs `docker compose up -d`) |
| `pnpm lint` | ESLint (including the hard-coded text rule), the Prettier check and `pnpm i18n:check` (`pnpm format` rewrites) |
| `pnpm i18n:check` | Message catalogue check (bn/en parity, ICU, parameters, digits, error codes) and no Bengali text in code |
| `pnpm typecheck` | TypeScript in every package |
| `pnpm docs:check` | Parses and validates permissions.yaml, openapi.yaml, workflow templates and JSON Schemas; Redocly lint |
| `pnpm db:migrate` | Applies the Prisma migrations to `DATABASE_URL` (`prisma migrate deploy`, non-destructive), then installs the pg-boss schema and queues (`jobs:install`) |
| `pnpm --filter @css/api dev:worker` | Runs the job worker in watch mode (the API enqueues, the worker consumes) |
| `pnpm --filter @css/api openapi:generate` | Writes the OpenAPI document generated from the code to `apps/api/openapi.generated.json` |
| `pnpm db:load-locations` | Loads `docs/source/data/bd-locations.csv` into the locations table (dev and test databases only) |
| `pnpm db:seed` | Development and test seed (`--set base`, `demo` or `all`, default all; idempotent); demo accounts in `docs/testing/DEMO_ACCOUNTS.md`; refuses non-dev databases and production |
| `pnpm db:seed --set org --file <path>` | The department's own officials from a staff list kept outside the repository (columns `job_id, name, mobile, email, designation, role, program, supervisor_job_id`), into the local `css_erp_dev` only, after `pnpm db:reset`; refuses a database with the demo set (and the demo set refuses one with the org set); writes each official's set-password link to a new file beside the list, to be handed over privately and deleted afterwards (D-189); with `--demo-password` the officials without a password of their own sign in with the demo password instead and no links file is written (D-190); `--volunteers <path>` also loads the department's volunteers from a list of names and mobiles kept outside the repository, as approved general volunteers with sample placeholders for what the list does not give (a fake-range NID, sample parents' names, a home address spread over the divisions, D-192), signing in by mobile (D-191) |
| `pnpm db:reset` | Drops and re-creates the dev database from the migrations; refuses anything but `css_erp_dev` / `css_erp_test` and production |
| `pnpm load:smoke`, `pnpm load:run`, `pnpm load:shared-address` | The k6 distribution-day scenarios of `tests/load/` against the load server (`pnpm --filter @css/api load:seed`, then `load:server`); k6 is installed with winget, never as a package; how to run and the results: `tests/load/README.md` and `docs/testing/LOAD_TEST.md` |
| `pnpm --filter @css/web measure:phone` | The production PWA on Chrome's 3G profile with the processor slowed four times: the first visit, the installed home, the photo's size; numbers in `apps/web/test-results/measure/` |
| `docker compose up -d` / `docker compose down` | Starts or stops the development services |

### Staging on a fresh machine

A trial of the whole deployment on a developer's machine, with Docker Desktop, `age` (`winget install FiloSottile.age` on Windows) and curl: build the four production images with one tag, then run the staging drill, which releases them on an empty copy, makes the first Main Admin and signs in, then backs up and restores, and removes everything at the end.

```sh
for t in api worker tools web; do docker build -f docker/app/Dockerfile --target $t --build-arg APP_VERSION=local -t css-erp-$t:local .; done
sh infra/scripts/staging-drill.sh local
```

On Windows run it from Git Bash with `MSYS_NO_PATHCONV=1` and `TMPDIR` set to a Windows folder. Ports 80, 443 and 18025 must be free, or set `DRILL_HTTP_PORT`, `DRILL_HTTPS_PORT` and `DRILL_MAILPIT_PORT`; `DRILL_KEEP=1` leaves the copy running. A copy that stays, and the server itself, follow `docs/ops/DEPLOYMENT.md`, "Deployment procedure"; the IT team's routines are in `docs/ops/RUNBOOK.md`.

### Development services

| Service | Address | Notes |
|---|---|---|
| PostgreSQL 17 | `127.0.0.1:5433` | Databases `css_erp_dev` and `css_erp_test`; user `css`, dev-only password in `infra/docker-compose.dev.yml` |
| SeaweedFS (S3 API) | http://127.0.0.1:8334 | Development and CI only; the seven buckets are created by the `seaweedfs-init` container; signed requests only, with the local key pair of `infra/seaweedfs/s3.json` (no console) |
| Mailpit | SMTP `127.0.0.1:1025`, inbox http://127.0.0.1:8025 | Catches every email sent in development |

All ports listen on 127.0.0.1 only. Overrides (ports, dev passwords) go in `infra/.env`, see `infra/.env.example`.

### Troubleshooting

- **`docker compose up` cannot connect**: start Docker Desktop and wait until it reports "Engine running".
- **Port already in use** (for example a PostgreSQL installed on Windows holds 5432, which is why the dev database uses 5433): set another port in `infra/.env` and the same port in `DATABASE_URL` of `apps/api/.env`.
- **`pnpm install` reports ignored build scripts**: only the packages listed under `allowBuilds` in `pnpm-workspace.yaml` may run install scripts; add a package there only after reviewing it.
- **Prisma client missing**: run `pnpm --filter @css/api db:generate`.
- **Bad Gateway on the login page, and the API log in Docker says `Cannot find module ...`**: a pull added a package; the containers keep their own Linux dependencies in a volume, so install them there and restart: `docker compose run --rm setup`, `docker compose run --rm migrate`, then `docker compose restart api web`.
- **`/api/v1/readyz` answers `warn` (the file store is down) after an update**: a new bucket was added to `infra/seaweedfs/bootstrap.sh`; run `docker compose run --rm seaweedfs-init` once (it only adds what is missing).
- **The API stops at start with `MINIO_ENDPOINT: renamed, set S3_ENDPOINT instead`** (or another `MINIO_*` name): the local S3 store is now SeaweedFS and its settings carry the S3 names. In `apps/api/.env` replace the five `MINIO_*` lines with the `S3_*` lines of `apps/api/.env.example` (`S3_ENDPOINT=http://127.0.0.1:8334`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`); the Docker setup reads the same file, so its api stops too until then. The files stored in the earlier MinIO volume are not carried over (development data; `pnpm db:seed` makes new ones), and `docker compose down --remove-orphans` once removes the old `minio` containers.
- **Playwright cannot find a browser**: run `pnpm --filter @css/web exec playwright install chromium`.
- **Export PDFs say they are unavailable** (the job fails at its first attempt and the export dialog says "এই সার্ভারে এখন PDF বানানো যাচ্ছে না। Excel বা CSV নামিয়ে নিন।"): the API prints PDFs through Chromium inside its sandbox and never without it. Install the browser once with `pnpm --filter @css/api exec playwright-core install chromium` (the same build the web tests use). Chromium refuses its sandbox to the root user, so in the Docker dev setup (which runs as root) PDFs stay unavailable while Excel and CSV work; run the API on the host, or run the API and the worker as a non-root user, to print them. On Linux hosts that close unprivileged user namespaces (Ubuntu 23.10 and later), allow them for the sandbox (`kernel.apparmor_restrict_unprivileged_userns=0`).
- **The web app cannot reach the API** (`ECONNREFUSED 127.0.0.1:4000` in the Vite log): start the API (`pnpm dev` starts both) or set `CSS_API_ORIGIN` in `apps/web/.env` to where it runs.
- **Line endings on Windows**: the repository keeps LF; if Git converted files, run `git config core.autocrlf false` and check out again.

Commit conventions and the working rules for changes are in `CONTRIBUTING.md`.
