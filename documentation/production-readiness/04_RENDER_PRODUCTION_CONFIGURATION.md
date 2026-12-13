# 04 · Render Production Configuration (proposal)

**Source:** these settings match the earlier repository-verified `RENDER_CONFIGURATION_PLAN.md`, adjusted for production.

**Current state.** One service is known: `technetics-edtech-api-staging` (uvicorn). It runs in staging mode and connects to the Neon staging database (doc 01). Its dashboard settings, environment and Secret Files could **not** be inspected.

**Nothing on Render was changed.**

## 1. Proposed production web service

| Setting | Value | Notes |
|---|---|---|
| Name | `technetics-edtech-api-prod` | A new service. The staging service stays staging. |
| Region | **Singapore** | The same AWS region as the Neon database (`ap-southeast-1`), for the lowest database latency |
| Plan | Paid instance (no spin-down) | Free instances sleep; the first request after sleep took about 29 s in testing |
| Runtime | Python 3.12 | Set `PYTHON_VERSION=3.12.10` (any 3.12.x is allowed by `pyproject.toml`) and `UV_PYTHON_DOWNLOADS=never`; CI tests on 3.12 |
| Repository / branch | This repo, `main` | Turn **off** auto-deploy. Deploy approved commits manually. |
| Root directory | `backend` | |
| Build command | `pip install uv==0.13.9 && uv sync --locked --no-dev` | The lockfile is the source of truth; uv version as in CI |
| Start command | `.venv/bin/uvicorn app.main:create_app --factory --host 0.0.0.0 --port $PORT --timeout-keep-alive 65` | App factory, as in `backend/README.md`; keep-alive above the proxy's idle timeout |
| Health-check path | `/api/v1/health/ready` | Runs a real `SELECT 1` as the app role. It returns 503 if the database or TLS fails. `/api/v1/health/live` is for liveness only. |
| Pre-deploy command | **None** | Migrations are never run by the service (doc 07) |

## 2. Environment variables

**Not secrets** (safe configuration):

| Name | Production value | Why |
|---|---|---|
| `ENVIRONMENT` | `production` | Turns on secure cookies, HSTS and required JWT keys; disables `/api/v1/docs`; refuses `PHASE_ACCESS_POLICY=open` and `DEV_RELAXED_AUTH` |
| `PHASE_ACCESS_POLICY` | `sequential` (or leave unset; that is the default) | Production release rule (doc 06) |
| `ADMISSION_MODE` | `automatic` or `manual` | **Owner decision.** The release defaults to automatic. |
| `DEV_RELAXED_AUTH` | unset | Refused in production anyway |
| `DB_HOST` | The production branch's **direct** (non-pooler) endpoint host | Owner supplies it |
| `DB_PORT` | `5432` | |
| `DB_NAME` | `technetics` | |
| `DB_APP_USER` | `technetics_app` | **Must be the restricted app role. Never `technetics_migrator` or `neondb_owner`.** |
| `PGSSLMODE` | `verify-full` | Verifies both the certificate chain and the hostname |
| `PGSSLROOTCERT` | `/etc/secrets/neon-ca.pem` | asyncpg needs a file. It does not accept the `system` keyword. |
| `ALLOWED_ORIGINS` | `["https://technetics-edtech.vercel.app"]` (plus any custom domain) | Server-side origin check; JSON list; no trailing slash |
| `PUBLIC_APP_URL` | `https://technetics-edtech.vercel.app` | Used for links in emails |
| `JWT_ACTIVE_KID` | For example `prod-2026-12` | Not secret. Names the key in use. |
| Email settings | SMTP host, port, sender | Names as in `.env.example`. The host and sender are not secret. |

**Secrets** (entered by the owner in Render; never pasted into chat, tickets or reports):

| Name | Content | How to create it |
|---|---|---|
| `DB_APP_PASSWORD` | The `technetics_app` password **on the production branch** | Neon "reset password" for that role on that branch, pasted straight into Render |
| `JWT_SIGNING_KEYS` | JSON `{ "<kid>": "<key>" }`, each key ≥ 32 bytes | On the owner's machine, for example with Python `secrets.token_urlsafe(48)`; paste it, then clear the clipboard. **Never reuse the staging key.** |
| SMTP password / API key | Email provider credential | From the email provider |

**Secret File:** `neon-ca.pem`, mounted at `/etc/secrets/neon-ca.pem`. Contents: a PEM CA bundle that contains the root CA for Neon's certificate (ISRG Root X1 / X2). The Mozilla bundle from `certifi` is recommended (verified earlier to complete a verify-full handshake). It is public data, but keep it as a Secret File so the path stays fixed.

**Never set on the web service:**
- `DB_MIGRATOR_USER` / `DB_MIGRATOR_PASSWORD`;
- `DATABASE_URL` for the `neondb_owner` role.

## 3. JWT and key rotation

- To rotate keys, add the new key to `JWT_SIGNING_KEYS` and switch `JWT_ACTIVE_KID` to it. Keep the old key until the longest access-token lifetime has passed, then remove it.
- The app refuses to start in production without keys, and requires every key to be at least 32 bytes.

## 4. CORS and origin

- The browser never calls Render directly. The Vercel rewrite proxies `/api/v1/*`, so the API has **no CORS middleware** and needs none.
- `ALLOWED_ORIGINS` is used for the server-side origin and CSRF check. It must list the exact production frontend origin(s).

## 5. Worker service

The release enqueues emails, including password reset, as background jobs (`app.workers.runner`). Today no worker appears to be connected to the live database (doc 01).

| Setting | Value |
|---|---|
| Type | Render **Background Worker** `technetics-edtech-worker-prod`, same region |
| Start command | `.venv/bin/python -m app.workers.runner` (same root and build as the web service) |
| Environment | The same database, JWT and email variables as the web service, with `DB_APP_USER=technetics_app` |
| Secret File | The same `neon-ca.pem` |

## 6. Production-mode safeguards already in the code

The app refuses to start when `ENVIRONMENT=production` and any of these hold:
- `PHASE_ACCESS_POLICY=open`;
- `DEV_RELAXED_AUTH` is set;
- the JWT keys are missing or too short.

API docs are disabled in production. `openapi.json` is still served (see doc 09).
