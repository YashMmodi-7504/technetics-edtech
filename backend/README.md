# Backend (FastAPI)

Python 3.12 · FastAPI · SQLAlchemy 2 (async, asyncpg) · Alembic · PostgreSQL 16.

## Prerequisites
- Local services running: `docker compose -f infrastructure/docker-compose.dev.yml --env-file .env up -d` (from the repository root).
- The repository-root `.env` (created from `.env.example`; never committed). The backend finds it by absolute path, so commands work from any directory.
- `uv`. On machines whose network inspects TLS (antivirus or proxy), add `--system-certs` to `uv sync` / `uv run`.

## Common commands (run in `backend/`)
| Task | Command |
|---|---|
| Install dependencies | `uv sync` |
| Run all tests (unit + PostgreSQL integration) | `uv run pytest` |
| Unit tests only (no database) | `uv run pytest tests/unit` |
| Lint / format / types / security | `uv run ruff check .` · `uv run ruff format --check .` · `uv run mypy` · `uv run bandit -c pyproject.toml -r app` |
| Migrate the **test** database | `uv run alembic -x db=test upgrade head` |
| Migrate the **development** database | `uv run alembic upgrade head` |
| Show the current revision | `uv run alembic current` (add `-x db=test` for the test DB) |
| Render migration SQL without connecting | `uv run alembic upgrade head --sql` |

## Running locally
Run **both** processes, each in its own terminal (in `backend/`). On Windows, prefix with `py -3.12 -m` (for example `py -3.12 -m uv run ...`).

| Process | Command |
|---|---|
| API (http://127.0.0.1:8000/api/v1, docs at `/api/v1/docs`) | `uv run uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000 --timeout-keep-alive 65` |
| Background worker | `uv run python -m app.workers.runner` |

Keep `--timeout-keep-alive 65`. The Next.js proxy reuses idle connections to the API for up to 5 s (Node's default keep-alive agent), and uvicorn's default is also 5 s. When both sides use the same idle limit, a request sent on a connection that has just expired is reset, and the student sees a 500 ("socket hang up"). The API must keep idle connections longer than the proxy does.

The API never sends email itself. It queues `send_email` jobs in `background_jobs`, and the worker delivers them (to Mailpit at http://localhost:8025 in local development). **Without the worker, no email is delivered** (guardian consent requests, password resets and notifications). Starting the worker delivers any jobs still queued.

Then start the frontend with `npm run dev` in `frontend/` (http://localhost:3000). It proxies `/api/v1/*` to the API.

`ADMISSION_MODE=automatic` (the default) opens Phase 1 as soon as a student completes their profile, with no staff decision and no mentor. Set `ADMISSION_MODE=manual` to have an admin admit each student instead.

### Phase access (`PHASE_ACCESS_POLICY`)
- `sequential` (the default): an admitted student can open a phase only once it is unlocked, that is, after the previous phase is completed.
- `open` (alias `all_open`): temporary all-phase access. An admitted student can open all four phases directly, in any order.

Access and completion stay separate. `open` never changes a phase's status, progress, review history or admission. Each phase still checks its own submissions and assessments, and a phase can be *completed* only after the previous one is completed. Work saved earlier counts once it is.

Fail-safe rules:
- A missing or unrecognised value means `sequential`, and a warning is logged.
- `open` is honoured only when `ENVIRONMENT` is set explicitly. An unset `ENVIRONMENT` keeps `sequential`.
- With `ENVIRONMENT=production`, `open` also needs `PHASE_ACCESS_ALLOW_OPEN_IN_PRODUCTION=true`. Without it, the API refuses to start, and Render keeps the previous version live. The acknowledgement on its own opens nothing.
- The policy in effect is logged at start-up as the event `phase_access_policy`, with `policy` and `environment` fields.

There is no expiry: `open` stays in effect until the setting is changed.

Students cannot change the policy: it is read only from the server's environment. To turn temporary access off, set `PHASE_ACCESS_POLICY=sequential` (or remove it), then let the API restart. You can also remove `PHASE_ACCESS_ALLOW_OPEN_IN_PRODUCTION`. The frontend needs no redeployment, because it follows the server's decision. No data needs repairing.

Authentication, student ownership, staff permissions and the submission and assessment rules apply in both modes.

Use a real-looking domain for local test accounts. The email validator rejects reserved domains such as `.test`, `.local` and `.invalid`.

## Database roles
- **`technetics_migrator`** owns the schema and is used **only** by Alembic.
- **`technetics_app`** is used by the API and worker at runtime. It has DML rights only, granted per table by the migrations. It has no UPDATE or DELETE on `audit_logs`, `phase_reviews` or `consents`, and cannot delete `users`.
- The PostgreSQL superuser is never used by the application.

## Migrations (Milestone 1)
Six hand-reviewed migrations (`alembic/versions/0001`–`0006`) create exactly the 20 approved tables (documentation/14-milestone-1-checklist.md §2).

The tests verify the following against real PostgreSQL:
- full downgrade to base and upgrade to head;
- a step-wise round trip of every migration;
- zero drift between the models and the migrations.

**Production policy:** migrations are expand/contract and are never downgraded in production. Take a backup (PITR) first, and fix forward.

## Database-enforced rules (tested in `tests/integration/test_schema_integrity.py`)
- Role-typed ownership: a student profile must belong to a student user, a mentor profile to a mentor user, and mentor assignments link a mentor profile to a student profile.
- One active mentor per student, one open enrolment per student, and one open guardian consent per student.
- Phase status changes only through the phase engine. A trigger rejects them unless the transaction set `app.phase_engine` via `enable_phase_engine()`, and the flag is transaction-scoped.
- `audit_logs`, `phase_reviews` and `consents` are append-only. The app role lacks the grants, and a trigger blocks even the table owner.
