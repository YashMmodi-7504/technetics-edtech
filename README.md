# Technetics IT Services — Career Development Platform

Proprietary software of Technetics IT Services. Public repository. All rights reserved. Copyright © Technetics IT Services.

A career-readiness platform that takes students through four gated phases:
**Career Discovery → Industry Simulation → Professional Portfolio → Communication Skills → Job Ready.**

## Status
In development. Phases 1–4 are implemented for local development. There is no production deployment
yet. Phase 4 Section B "Interview Preparation" stays behind a release guard
(`frontend/src/lib/interview-prep-guard.ts`) and is not available to students.

## Repository layout
```
frontend/        Next.js 16 (TypeScript, Tailwind CSS, shadcn/ui): student, mentor and admin portals
backend/         FastAPI (Python 3.12, SQLAlchemy, Alembic): API and background worker
database/        Local PostgreSQL initialisation (development roles and databases)
infrastructure/  Local development services (docker-compose: PostgreSQL 16 and Mailpit)
documentation/   Note on the internal design documentation (not included in this repository)
```

## Local setup
Requirements: Docker, Python 3.12 with [uv](https://docs.astral.sh/uv/), Node.js 24.

1. Copy `.env.example` to `.env` in the repository root and fill in **your own** local values.
   `.env` is git-ignored; never commit it.
2. Start the local services:
   `docker compose -f infrastructure/docker-compose.dev.yml --env-file .env up -d`
3. Backend (in `backend/`): `uv sync`, then `uv run alembic upgrade head`, then run the API and
   the worker as described in [backend/README.md](backend/README.md).
4. Frontend (in `frontend/`): copy `.env.example` to `.env.local` if you need to change
   `API_ORIGIN`, then `npm ci` and `npm run dev`. See [frontend/README.md](frontend/README.md).

## Tests
- Backend: `uv run pytest` (tests marked `db` need the local PostgreSQL test database, which they
  reset); `uv run pytest -m "not db"` runs without a database.
- Frontend: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`; browser tests with
  `npm run test:e2e` (see frontend/README.md).

## Licence
No licence has been granted. See the ownership statement above.
