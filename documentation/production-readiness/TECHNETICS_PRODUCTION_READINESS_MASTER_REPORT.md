# Technetics EdTech: Production Readiness Master Report

**Prepared:** 2026-12-14 (IST). Live inspection 2026-12-13, 19:00–19:40 UTC.
**Type:** investigation and documentation only. No migration, database change, hosting change, deployment or application-code change was made.
**Public-repository note:** infrastructure identifiers (Neon project, branch and endpoint IDs) and all student personal data are deliberately left out.

## Final readiness decision: **NOT READY**

A dedicated production environment does not exist yet. The live site runs on staging infrastructure that already holds a real student's account. The Neon production branch, and the Render and Vercel settings, could not be inspected from this workstation. Readiness can move to **READY WITH CONDITIONS** once the owner decisions in the last section are made and the access gaps are closed.

## Executive summary

- **The live site runs on staging.** `technetics-edtech.vercel.app` proxies its API to the Render service `technetics-edtech-api-staging`, which runs in **staging mode** and writes to the **Neon staging branch**, database `technetics`, as the restricted role `technetics_app`. This was shown by timing correlation and response headers (doc 01).
- **One real-looking student account already lives there.** That database (schema head 0015) holds **1 student account** that should be treated as real: it has logged in and completed the profile, and its enrolment is waiting at `applied`. It also holds related consents, sessions, notifications and audit rows. Synthetic accounts: 0 (doc 02).
- **The production branch can't replace it.** The production branch was empty at the last verified check (2026-12-13) and could not be re-verified today. Making it live as-is would lose that student.
- **Recommended path (doc 02, option A):** freeze writes, create production as a **Neon branch of the frozen live data**, rotate the role passwords on the new branch, and attach a new **production-mode** Render service plus worker. Then switch Vercel's production `API_ORIGIN`. This needs no migration and no export or import, and it keeps every account and password.
- **The release code itself is sound:** secrets scan clean, authorization tests pass, and there is a production fail-safe against the testing-only settings. The main operational gaps are a missing worker (emails probably not sent) and public API docs under staging mode (doc 09).

## Current architecture (verified facts versus assumptions)

| Fact | Status |
|---|---|
| Vercel serves the frontend; the build is the current `main` code | VERIFIED |
| The frontend's `/api/v1` goes to a Render service | VERIFIED (indirect: `Rndr-Id` header) |
| That Render service uses the Neon staging `technetics` database as `technetics_app` | VERIFIED (indirect: 3 of 3 timing correlations; only app session) |
| The backend runs with `ENVIRONMENT=staging` | VERIFIED (by behaviour: docs on plus HSTS on) |
| No worker connected | VERIFIED (indirect) |
| Vercel project, deployment IDs, environment scopes | NOT VERIFIED |
| Render settings, Secret Files, TLS mode, region | NOT VERIFIED |
| Current state of the Neon production branch | NOT VERIFIED (last known: empty) |

## Unverified items and access gaps

1. No Vercel, Render or Neon API, CLI or dashboard access on this workstation. The Neon CLI used in earlier audits is no longer installed or signed in.
2. No credentials for the Neon production branch. Other credentials were not tried there.
3. The cross-origin rejection test was not run: it would need a forged `Origin` header.
4. The backend dependency scan was not run: this workstation intercepts PyPI's TLS.

## Existing student-data risks

| Risk | Mitigation |
|---|---|
| The empty production branch replaces the live data | **Forbidden.** Use option A (branch from the frozen live data). |
| Writes during the copy are lost | Freeze writes during the branch creation |
| Shared credentials between staging and production after branching | Rotate both application-role passwords on the new branch |
| Staging keeps receiving real students after the cutover | Suspend the old service, or re-point it to a synthetic-only staging branch |
| The waiting student stays `applied` | The student presses "Complete profile" once more (idempotent automatic admission), or an admin admits them |

## Production architecture recommendation

- **Neon:** a production branch created from the frozen live data, protected and made default. The roles are `technetics_migrator` (owner, migrations only) and `technetics_app` (runtime, least privilege). `neondb_owner` is for people only.
- **Render:** `technetics-edtech-api-prod` (Singapore, paid instance, Python 3.12, root `backend`, health check `/api/v1/health/ready`, auto-deploy off), plus the worker `technetics-edtech-worker-prod`.
  - `ENVIRONMENT=production`;
  - `DB_APP_USER=technetics_app`;
  - `PGSSLMODE=verify-full` with the Secret File `/etc/secrets/neon-ca.pem`;
  - a new JWT key;
  - `ALLOWED_ORIGINS` set to the Vercel domain.
- **Vercel:** production-scope `API_ORIGIN` set to the production API; preview scope set to staging. Record the deployment ID for Instant Rollback.
- **Phase access:** staging `open`, production `sequential`. Production refuses `open` at startup (doc 06).

## Migration and cutover plan (summary of doc 07)

1. Record the rollback points.
2. Freeze writes, then branch production from the live data.
3. Rotate the role passwords.
4. Verify the schema and privileges, read-only.
5. Verify that the row counts match.
6. Check sign-in continuity with a synthetic account.
7. Create the production Render service and worker.
8. Switch Vercel's production `API_ORIGIN` and redeploy.
9. Integration tests.
10. Smoke tests.
11. DNS, if a custom domain is used.
12. Cut over and retire staging from real traffic.
13. Keep a 14-day rollback window.

## Security findings (doc 09)

| ID | Severity | Finding |
|---|---|---|
| S1 | High | Real student data on staging |
| S2 | Medium | No worker, so emails are probably not delivered |
| S3 | Medium | Public Swagger docs (staging mode) |
| S4 | Low | `openapi.json` is served even in production |
| S5 | Low | No per-IP rate limiting |
| S6 | Info | Live database TLS setting unknown |
| S7 | Info | A staging owner credential is on the workstation |

No critical code-level vulnerabilities were found. Production frontend dependencies have 0 known vulnerabilities.

## Rollback strategy (doc 08)

- **Before real writes reach production:** roll back Vercel instantly and suspend the new service. No data is lost.
- **After:** fix forward, or branch from production. Never go back to the stale staging data.
- **Data loss:** use Neon point-in-time restore. Confirm the history-retention window of the plan.

## Owner decisions and approvals still required

1. **Data-preservation option:** A (recommended), B, or C (only if the one account is confirmed as a test account).
2. **Approve the Neon actions:** creating the production branch from frozen live data, rotating the passwords on it, and setting it as protected and default. Or, under option B, approve migrations 0001–0015 plus role creation.
3. **Approve the Render setup:** new production web service and worker, plan and region, and the secret entry procedure (the owner pastes the secrets).
4. **Approve the Vercel change:** splitting `API_ORIGIN` by environment, redeploying production, and the `main` auto-deploy policy.
5. **Admission mode in production:** `automatic` or `manual`.
6. **Phase access in production:** accept `sequential`, or request a reviewed code change if every phase must stay open.
7. **Maintenance window** for the freeze and cutover.
8. **Access for verification:** read-only Neon, Render and Vercel API tokens provided in the environment (never pasted into chat), or the owner confirms the items in docs 03–05 from the dashboards.
9. **Optional hardening:** disable `openapi.json` in production (code change), and add platform rate limits on `/auth/*`.

## Documents

| Document | Covers |
|---|---|
| `01_CURRENT_PRODUCTION_ARCHITECTURE.md` | The live request path and what serves it |
| `02_EXISTING_STUDENT_DATA_PRESERVATION.md` | Where the accounts are, and how to keep them |
| `03_NEON_PRODUCTION_READINESS.md` | Production branch state, required roles, setup options |
| `04_RENDER_PRODUCTION_CONFIGURATION.md` | Proposed production web service and worker |
| `05_VERCEL_PRODUCTION_CONFIGURATION.md` | Frontend configuration, proxy, deployment and rollback |
| `06_STAGING_VS_PRODUCTION_PHASE_ACCESS.md` | Keeping phases open in staging but not production |
| `07_PRODUCTION_MIGRATION_AND_CUTOVER_PLAN.md` | Ordered cutover steps with checks and rollbacks |
| `08_ROLLBACK_AND_DISASTER_RECOVERY.md` | Rollback points, procedures, disaster recovery |
| `09_SECURITY_AND_RELEASE_AUDIT.md` | Checks performed, findings, checks not performed |
