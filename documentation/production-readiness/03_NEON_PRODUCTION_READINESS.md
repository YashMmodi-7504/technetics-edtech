# 03 · Neon Production Readiness

**Project:** named by the owner as `technetics-edtech-demo-pg16`. The ID is held by the owner and is not repeated in this public document.

## 1. What could and could not be inspected

| Item | Status |
|---|---|
| Neon API / CLI / console access on this workstation | **Not available.** The Neon CLI used in earlier audits is no longer installed or signed in. |
| Credentials for the **production** branch | **None held.** I did not try the staging credentials or any other credential against production, because that would be probing, not read-only inspection. |
| Credentials for the **staging** branch | An owner-role connection on the workstation. Used read-only (doc 02). |

**So the current state of the production branch is NOT VERIFIED today.**

The last verified facts come from the earlier read-only Neon API audit on 2026-12-13:
- the production branch is the project's **default** branch, state `ready`;
- it has the Neon `neondb` database only, with **no `technetics` database**;
- it has had **no migrations**;
- `technetics_app` and `technetics_migrator` were created on the staging copy after branching, so they **probably do not exist** on production.

These facts may have changed since then.

## 2. Verified state of the staging branch (for comparison)

| Item | Value |
|---|---|
| PostgreSQL | 16.16 |
| Databases | `neondb` (owner `neondb_owner`), `postgres` (Neon system), `technetics` (owner `technetics_migrator`) |
| Schemas in `technetics` | `public` only, owned by `technetics_migrator` |
| Migrations | 0001–0015 applied, head `0015_notification_dedupe` |

**Roles:**

| Role | Login | Super | Create DB | Create role | Bypass RLS | Notes |
|---|---|---|---|---|---|---|
| `neondb_owner` | yes | no | yes | yes | yes | Member of `neon_superuser`, and of both application roles (Neon's role management) |
| `technetics_migrator` | yes | no | no | no | no | Owns all 55 tables and the schema |
| `technetics_app` | yes | no | no | no | no | Privileges below |
| `neon_superuser`, `neon_service`, `cloud_admin`, `token_roles` | — | — | — | — | — | Neon platform roles |

**`technetics_app` privileges:**
- SELECT on 54 tables, INSERT on 50, UPDATE on 44, DELETE on 19, TRUNCATE on 0 (out of 55 tables);
- no CREATE on the database or schema;
- owns nothing.

## 3. Required production roles (none to be created without approval)

| Role | Purpose | Minimum privileges | Used by |
|---|---|---|---|
| `neondb_owner` (Neon default) | Administration only: role creation, password rotation | As provided by Neon | People only. **Never** an application. |
| `technetics_migrator` | Owns the schema; runs Alembic | LOGIN, NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS; owner of database `technetics` and schema `public` | The migration step only, from a controlled shell. Never the running service. |
| `technetics_app` | Runtime application identity | LOGIN, all NO* attributes; CONNECT on `technetics`; USAGE (not CREATE) on `public`; per-table grants exactly as the migrations define them (SELECT 54 / INSERT 50 / UPDATE 44 / DELETE 19 / TRUNCATE 0); no ownership | The Render web service and worker (`DB_APP_USER`) |

The migrations grant privileges to `technetics_app` by name (12 revisions), so that role must exist before the first migration runs.

## 4. Proposed production database setup

It depends on the option chosen in doc 02.

### Option A (recommended): branch from the frozen live data

1. Create the production branch from the frozen staging branch at a point in time. The database, schema, roles, grants, data and head 0015 come with it.
2. Immediately reset the passwords of `technetics_app` and `technetics_migrator` **on the new branch only**. Neon generates the password; the owner pastes it straight into Render as a secret.
3. Mark the branch protected (if the plan allows) and make it the default. Rename the old empty branch to something like `production-empty-archive` and keep it until the cutover is accepted.
4. Read-only checks:
   - `alembic_version` = `0015_notification_dedupe`;
   - 55 tables;
   - privilege counts identical to section 2;
   - row counts identical to the frozen source (doc 02, section 6).

### Option B: initialise the empty production branch

1. Create database `technetics` owned by `technetics_migrator`.
2. Create both roles with the attributes above.
3. Grant CONNECT, and grant USAGE on `public` to `technetics_app`.
4. Run `alembic upgrade` **one revision at a time**, 0001 → 0015, as `technetics_migrator` over verify-full TLS, checking after each step (the method already proven in the A-10 staging migration).
5. Then the data copy described in doc 02, option B.

**Both options need explicit owner approval. None of these steps was executed.**

## 5. Readiness verdict for Neon production

**NOT READY / NOT VERIFIED.** The production branch's current state can't be inspected without API access. The last known state is empty, and the decision between option A and option B is still open.
