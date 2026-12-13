# 07 · Production Migration and Cutover Plan

**Status:** plan only. **Nothing here has been executed.** Every step needs the owner's explicit approval.

**Assumes option A** from doc 02 (branch production from the frozen live data). Option B differences are noted.

**Roles:**
- **Owner:** performs dashboard actions and handles every secret.
- **Engineer:** runs the read-only checks.

Secrets go straight from Neon or the owner's machine into Render and are never displayed elsewhere.

| # | Step | Preconditions | Exact action | Verification | Failure condition | Rollback / recovery |
|---|---|---|---|---|---|---|
| 0 | Approvals and records | Decisions in the master report made | Record: the current Vercel production deployment ID, the current Render deploy ID, the GitHub `main` SHA, and Neon branch IDs (privately) | Records saved | Any ID missing | Do not start |
| 1 | Production database initialisation | Step 0 | **A:** announce maintenance, then freeze writes (Render staging service → suspend, or Vercel maintenance page). Create the Neon branch `production` from the staging branch at the freeze moment. **B:** create database `technetics` on the production branch. | **A:** the branch exists; row counts match the frozen source (doc 02, section 6). **B:** the database exists, owned by the migrator. | Counts differ; branch creation fails | **A:** unfreeze staging (the source is untouched) and delete the new branch. **B:** drop the new empty database. |
| 2 | Production role setup | Step 1 | **A:** reset the passwords of `technetics_app` and `technetics_migrator` on the **production branch** (owner, Neon console); paste them directly into Render secrets / the migrator shell. **B:** create both roles with all NO* attributes, CONNECT, USAGE. | Read-only: role attributes; `technetics_app` has no CREATE and owns nothing | Extra privileges found | Revoke or re-create the role before continuing |
| 3 | Migration execution | Step 2. **A:** not needed (already at 0015). **B:** only | **B:** as `technetics_migrator` over verify-full, `alembic upgrade 0001_…`, then each revision in turn to `0015_notification_dedupe`, checking `alembic_version` after each | `alembic_version` = 0015; `alembic check` reports no drift | Any revision fails | Stop. Revisions run in transactions; restore the branch from Neon point-in-time history to the pre-step timestamp. |
| 4 | Schema verification | Step 1 or 3 | Read-only: 55 tables, 96 foreign keys, extensions `citext`, `pg_trgm`, `pgcrypto`; `technetics_app` SELECT 54 / INSERT 50 / UPDATE 44 / DELETE 19 / TRUNCATE 0; append-only tables not writable | All match | Any mismatch | Fix the grants in a separately approved change, or abandon the branch |
| 5 | Student data preservation | Step 4 | **A:** already present. **B:** data-only copy in foreign-key order, then set the sequence value. | Exact row-count match for `users`, `student_profiles`, `enrolments`, `consents`, `auth_sessions`, `notifications`, `audit_logs` | Any count differs | Discard the target and repeat from the frozen source |
| 6 | Account and authentication continuity | Step 5 | Prepare a **synthetic** account on staging before the freeze. Its password hash comes across with the data. | It can sign in on the production API (step 9) | Sign-in fails | Investigate before the cutover. Students are still on the old path. |
| 7 | Production Render setup | Steps 2 and 4 | Create `technetics-edtech-api-prod` and the worker with the settings in doc 04: `ENVIRONMENT=production`, `DB_APP_USER=technetics_app`, `PGSSLMODE=verify-full`, Secret File, new JWT key, auto-deploy off. Deploy the approved `main` commit. | Deploy logs clean; `/health/ready` 200; `/me` 401; `/docs` 404; the app started, so the production guard passed | Readiness 503; startup refused | Fix the configuration. The old service is still serving users. |
| 8 | Production Vercel setup | Step 7 | Set the production-scope `API_ORIGIN` to the production Render URL, and the preview-scope value to staging. Redeploy production. | Same-origin `/api/v1/health/ready` 200 from the new `Rndr-Id`; the preview still points to staging | Readiness fails through the proxy | Vercel Instant Rollback to the step 0 deployment |
| 9 | Integration testing | Step 8 | The synthetic account signs in through the production URL, opens the dashboard, Phase 1, and saves Phase 4 Step 1 | All pass; `access_policy` = `sequential` | Any failure | Roll back Vercel (step 8) |
| 10 | Smoke testing | Step 9 | Public pages, register (synthetic, then delete through the admin process if the policy allows), password reset email delivered by the worker, sign out | All pass; no 5xx in the logs | Any failure | Roll back Vercel; investigate |
| 11 | DNS / domain | Only if a custom domain is used | Add the domain in Vercel; add it to `ALLOWED_ORIGINS` first; then change DNS | TLS certificate issued; login works on the custom domain | Origin rejected | Remove the DNS record. `vercel.app` keeps working. |
| 12 | Final cutover | Steps 9 and 10 pass | Lift maintenance. Keep the staging service **suspended**, or point it to a fresh staging branch made from production with synthetic data only, so staging never again receives real students. | Real traffic reaches the production database (repeat the doc 01 correlation method on the production branch) | Writes reach staging | Re-freeze; correct `API_ORIGIN` |
| 13 | Rollback window | After step 12 | Keep the frozen source branch, the old Render service (suspended) and the old Vercel deployment for at least 14 days | — | — | See doc 08 |

**Data written after the cutover exists only in production.** Once real writes start, rolling back to the old path requires carrying that newer data back, so decide quickly (doc 08).
