# 05 · Vercel Production Configuration

**Nothing on Vercel was inspected through the dashboard or API, and nothing was changed.** Only public HTTPS responses were observed.

## 1. Current state

| Item | Value | Status |
|---|---|---|
| Production domain | `https://technetics-edtech.vercel.app` | VERIFIED |
| Project name, team, production deployment ID | Unknown | NOT VERIFIED |
| Code being served | The `origin/main` generation. The new Phase 4 routes return 404, and `Permissions-Policy` still has `microphone=()`. | VERIFIED (behaviour) |
| `API_ORIGIN` (production environment) | Points to the Render service `technetics-edtech-api-staging` | VERIFIED (indirect, doc 01). The value itself was not read. |
| Preview vs production environment separation | Unknown | NOT VERIFIED |
| Git integration and production branch | Unknown. Probably auto-deploys from `main`. | NOT VERIFIED. A push to `main` must be treated as a production deployment. |

## 2. Required frontend configuration

| Variable | Scope | Value | Notes |
|---|---|---|---|
| `API_ORIGIN` | **Production only** | The production Render service URL, for example `https://technetics-edtech-api-prod.onrender.com` | Server-side rewrite target. Not exposed to the browser. Must not point to staging. |
| `API_ORIGIN` | Preview and Development | The staging Render URL | Previews must never reach the production database |
| Any `NEXT_PUBLIC_*` | — | None needed for the API | The browser calls same-origin `/api/v1` |

**Build settings:**
- root directory `frontend`;
- framework Next.js;
- install `npm ci`;
- build `npm run build`;
- Node version as in `frontend/package.json` engines or the CI.

## 3. API proxy, authentication and origin

- `next.config.ts` rewrites `/api/v1/:path*` to `${API_ORIGIN}/api/v1/:path*`. All cookies (access, refresh, CSRF) are therefore first-party cookies on the Vercel domain.
- Changing `API_ORIGIN` from staging to production does **not** change the cookie domain.
- Sessions carry over only if the production database contains the same session rows, which is true under option A in doc 02. Otherwise students sign in again.
- `ALLOWED_ORIGINS` on the backend must contain `https://technetics-edtech.vercel.app` and any custom domain before switching.
- If a custom domain is added later, add it to `ALLOWED_ORIGINS` **before** pointing DNS at Vercel.

## 4. Deployment and rollback

| Step | Approach |
|---|---|
| Before the cutover | Record the current production deployment ID (Vercel → Deployments). That is the rollback target. |
| Deploy | Change the production-scope `API_ORIGIN`, then **redeploy** (rewrites are fixed at build time). Use "Promote to Production" on a preview build that has been checked, or deploy the approved `main` commit. |
| Verify | Same-origin `/api/v1/health/ready` returns 200. The `Rndr-Id` header comes from the new service. Sign in with a synthetic account. |
| Roll back | Vercel "Instant Rollback" to the recorded deployment. This restores the previous build and its `API_ORIGIN`. |

## 5. Owner actions

1. Confirm the Vercel project name and production branch.
2. Split `API_ORIGIN` by environment.
3. Record the current production deployment ID.
4. Decide whether `main` should keep auto-deploying, or move to promoted deployments.
