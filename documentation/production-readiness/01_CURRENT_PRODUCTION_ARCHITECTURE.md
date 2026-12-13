# 01 · Current Production Architecture

**Inspected:** 2026-12-13, 19:00–19:40 UTC (2026-12-14, 00:30–01:10 IST)
**Method:**
- unauthenticated HTTPS GET requests to the public URLs;
- read-only SQL (inside `READ ONLY` transactions) against the Neon staging database, using credentials already held on the owner's workstation;
- the repository at `origin/main`.

**Not available:**
- Vercel, Render or Neon dashboards, APIs or CLIs;
- the GitHub CLI.

**Redaction:** this document is published in a public repository. Neon project, branch and endpoint identifiers are deliberately left out. The owner holds them.

## Status labels

| Label | Meaning |
|---|---|
| **VERIFIED** | Observed directly in this inspection |
| **VERIFIED (indirect)** | Shown by correlated evidence, not by reading the configuration |
| **NOT VERIFIED** | Needs dashboard or API access that was not available |
| **ASSUMPTION** | Not evidence. Stated only to explain the plan |

## Live request path

```
Browser
  → https://technetics-edtech.vercel.app            (Vercel, Next.js)
      /api/v1/*  rewritten server-side (API_ORIGIN) →
  → Render web service (uvicorn), public URL https://technetics-edtech-api-staging.onrender.com
      → Neon, staging branch, database "technetics", role technetics_app
```

## Findings

| # | Question | Answer | Status | Evidence |
|---|---|---|---|---|
| 1 | Vercel project and deployment serving the frontend | The domain `technetics-edtech.vercel.app` is served by Vercel (edge region `bom1`). The project name and deployment ID could not be read. The live build is the **current GitHub `main`** code (see the evidence below). | Domain VERIFIED; project and deployment ID **NOT VERIFIED** | `Server: Vercel`, `X-Vercel-Id: bom1::…` |
| 2 | API origin used by the frontend | `/api/v1/*` on the Vercel domain is proxied to a Render service | VERIFIED (indirect) | Responses through Vercel carry `Rndr-Id` and `X-Render-Origin-Server: uvicorn`. `/api/v1/health/ready` returns 200 through Vercel and directly from Render. |
| 3 | Render service receiving production requests | The service behind `technetics-edtech-api-staging.onrender.com`. Vercel's value of `API_ORIGIN` was not read. | VERIFIED (indirect) | Same responses and behaviour on both URLs. Both requests produced database activity on the same connection (see 4). |
| 4 | Neon project, branch, endpoint and database | Neon **staging** branch, database `technetics`, connected as `technetics_app` | VERIFIED (indirect) | Timing test. One `technetics_app` session has a steady 5-second background cycle (xx:x0.337, x5.337). Each of 3 calls to the **Vercel production URL** caused an extra activity on it 0.15–0.43 s later (3 of 3; 2 further trials with the direct Render URL behaved the same). It is the only application session on that database. |
| 5 | Staging or production? | **Staging database, with the backend in staging mode.** The production site runs entirely on staging infrastructure. | VERIFIED (database: indirect; mode: by behaviour) | `/api/v1/docs` returns 200. Docs are disabled only when `ENVIRONMENT=production`, and HSTS is sent, which happens only in staging or production, so the mode must be `staging`. |
| 6 | Do registration and login write to that database? | Yes. It holds 1 student account (registered 2026-12-13, logged in, profile completed) plus matching consents, sessions, notifications and audit rows. | VERIFIED (counts) | `02_EXISTING_STUDENT_DATA_PRESERVATION.md` |
| 7 | Do frontend and backend configuration agree? | Functionally yes: same code generation on both. The live backend serves 116 API paths, without the new Phase 4 `interview-prep/job` route, which matches `origin/main`. The frontend has the matching routes (new `/interview-prep/job` → 404). | VERIFIED (behaviour). Environment-variable values **NOT VERIFIED** | Public OpenAPI document; route probes |
| 8 | Separate worker or background service? | None appears to be connected. Only one application session exists, no job tables are queried, and `background_jobs` and `email_deliveries` both hold 0 rows. Emails such as password reset are therefore probably **not being sent**. | VERIFIED (indirect, database side). Render service list **NOT VERIFIED** | `pg_stat_activity`, row counts |

## Other observations

- **Region:** the database is in AWS `ap-southeast-1` (Singapore). The Render region was not visible.
- **TLS between Render and Neon is NOT VERIFIED.** Neon's proxy terminates TLS, so `pg_stat_ssl` shows `ssl=false` even for a session known to use verify-full. Whether Render sets `PGSSLMODE=verify-full` with a CA file can only be seen in the Render dashboard.
- **Backend response headers (live):**
  - `Strict-Transport-Security`;
  - `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`;
  - `X-Frame-Options: DENY`;
  - `X-Content-Type-Options: nosniff`;
  - `Referrer-Policy: no-referrer`;
  - `Cache-Control: no-store`.
- **Frontend headers (live):**
  - HSTS with preload;
  - CSP `frame-ancestors 'none'`;
  - `Permissions-Policy` with `microphone=()`. The newer, unreleased code changes this to `microphone=(self)` for browser voice recording.

## Summary

The live "production" site is a Vercel frontend plus a staging-mode Render backend plus the **Neon staging** database. At least one real-looking student account already lives in that staging database. Treating "production" as the empty Neon production branch would therefore lose that student's data. See document 02.
