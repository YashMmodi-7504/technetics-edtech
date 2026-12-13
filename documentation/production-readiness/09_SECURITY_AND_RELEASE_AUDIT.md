# 09 · Security and Release Audit

**Scope:**
- the release candidate in the working tree based on `6a363c7`, which is not yet on `main`;
- the live deployment, which is `main` code.

**Sources:**
- local checks run 2026-12-13/14;
- read-only live checks.

## 1. Checks performed

| Area | Result | Evidence |
|---|---|---|
| Secret exposure (release diff) | **Pass.** 0 hits across the 75 changed or new files: connection strings with passwords, Neon, GitHub, AWS, OpenAI, Render and Vercel tokens, private keys, JWTs | Pattern scan |
| Credential files | `.env.local` and `.neon` are git-ignored. `.env.local` contains a database **owner** credential for staging; keep it out of the repository and rotate it if it is ever shared. | `git check-ignore` |
| Authentication | Password hashing; login lockout after 5 failures for 15 minutes (configurable in `system_settings`); a generic error message, so it doesn't reveal whether an account exists; registration responses identical whether or not the email is in use | Code review, backend tests |
| Authorization and data isolation | Role routers (`student_only`, `mentor_only`, staff) plus CSRF on student routes. Data is keyed to the signed-in user, not to IDs in requests. Authorization-matrix and cross-student tests pass. | 524 backend tests passed (plus 2 re-run cleanly) |
| Database permissions (staging, live) | The app role has no CREATE, owns nothing, TRUNCATE 0, and cannot write the append-only tables. Migrator and owner credentials are kept separate. | Read-only SQL (doc 03) |
| Session handling | Cookies are `httponly`; `Secure` in staging and production; SameSite Lax (access) / Strict (refresh, CSRF); the refresh path is scoped | Code review |
| JWT | Keys are required outside local/test; at least 32 bytes each; `kid`-based rotation | Code review, tests |
| TLS to the database | The code supports verify-full through `PGSSLMODE` / `PGSSLROOTCERT`, proven earlier against Neon. **The live Render setting is NOT VERIFIED.** | Earlier report; doc 01 |
| CORS / origin | No CORS middleware (same-origin proxy design); a server-side origin check through `ALLOWED_ORIGINS` | Code review |
| Rate limiting | Per-account login lockout and per-student Phase 4 write limits. **No general per-IP rate limiter** in the app; it relies on the platform. | Code review |
| Errors and logging | Generic problem+json 500 responses; health endpoints reveal nothing; audit logs record field names only for Phase 4 job data | Code review, tests |
| File uploads | Phase 1 PDF only: size and page limits from settings, plus server-side PDF validation; no client-controlled status | Code review |
| Browser audio (Phase 4) | Stored in IndexedDB only; never uploaded (network-verified in QA) | Headed QA |
| Production safeguards | The production environment refuses `PHASE_ACCESS_POLICY=open` and `DEV_RELAXED_AUTH`, and requires JWT keys | Code and tests |
| Dependencies: frontend | `npm audit --omit=dev` found **0** vulnerabilities. Development tools have 5 (1 critical: `cross-spawn`, via the `shadcn` CLI); not shipped; Dependabot PRs open. | npm audit |
| Dependencies: backend | `uv lock --check` consistent; bandit 0 findings. **`pip-audit` NOT RUN:** this workstation's Python could not verify PyPI's TLS certificate, and verification was not disabled. | — |
| Static checks | ruff, ruff format, mypy (84 files), ESLint, TypeScript all clean; production build OK | Local |
| Tests | Backend 526 passed, 2 skipped. Frontend 299/299. Headed journey 13/13. | Local |
| Live headers | API: HSTS, strict CSP, DENY framing, nosniff, no-referrer, no-store. Frontend: HSTS with preload, `frame-ancestors 'none'`. | curl |

## 2. Findings

| ID | Severity | Finding | Recommendation |
|---|---|---|---|
| S1 | **High (data governance)** | Real student data is stored in the **staging** database, behind a **staging-mode** backend | Cut over per doc 07; afterwards keep real data out of staging |
| S2 | Medium | No background worker appears to be connected to the live database, so password-reset and other emails are probably not sent | Add a production worker (doc 04) |
| S3 | Medium | Live Swagger UI (`/api/v1/docs`) is public, because staging mode enables docs | Fixed for production by `ENVIRONMENT=production` |
| S4 | Low | `openapi.json` is served even in production mode, revealing the API's structure (no data) | Optional code change to disable it in production. Needs approval. |
| S5 | Low | No general per-IP rate limiting in the app | Consider platform or WAF limits on `/auth/*` |
| S6 | Info | Database TLS mode and the Secret File on the live Render service are unknown | Owner to confirm in the dashboard (doc 04) |
| S7 | Info | `.env.local` on the workstation holds a staging **owner** credential | Prefer a read-only role for inspections; rotate if exposed |

## 3. Checks not performed

| Check | Why not |
|---|---|
| Render, Vercel and Neon dashboard or API configuration review | No access on this workstation |
| Production branch inspection | No credentials or API access |
| Cross-origin rejection test against the live API | It would need a forged `Origin` header, which the audit rules forbid |
| Backend dependency vulnerability scan (`pip-audit`) | Local TLS interception; verification was not disabled |
| Live authenticated tests | No test accounts may be created in the live database |
