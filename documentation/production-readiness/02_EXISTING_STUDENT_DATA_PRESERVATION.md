# 02 · Existing Student Data Preservation

**Inspected:** 2026-12-13, 19:32–19:40 UTC.

**Method:** read-only SQL on the Neon staging database `technetics`, connected with verify-full TLS.
- Every statement ran inside `BEGIN READ ONLY`. A deliberate write probe was refused with `ReadOnlySQLTransactionError`, which proves the session could not change anything.
- A session-level `default_transaction_read_only` setting was also requested, but Neon did not apply it at connection start. Read-only was enforced per transaction instead.

**Privacy:** only counts, dates and true/false flags were read. No names, emails, phone numbers, hashes or tokens were selected or recorded.

## 1. Where the accounts are

| Item | Value | Status |
|---|---|---|
| Database holding live accounts | Neon **staging** branch, database `technetics` | VERIFIED (indirect, see doc 01) |
| Schema version | `alembic_version` = `0015_notification_dedupe` (current head) | VERIFIED |
| PostgreSQL | 16.16 | VERIFIED |
| Extensions | `citext` 1.6, `pg_trgm` 1.6, `pgcrypto` 1.3, `plpgsql` | VERIFIED |
| Tables / foreign keys / sequences | 55 tables (all owned by `technetics_migrator`) / 96 foreign keys / 1 sequence | VERIFIED |
| Database size | about 11 MB | VERIFIED |

## 2. Accounts and related records

| Measure | Count |
|---|---|
| Users (all roles) | 1 |
| Students | 1. Status `active`, created 2026-12-13, not deleted |
| Student whose email looks synthetic (reserved test domain or qa/test/demo marker) | 0. **The one account should be treated as a real student.** |
| Staff, mentor or admin accounts | 0 |
| Student has logged in | yes (1) |
| Email verified | no (0). The deployed code does not require verification to sign in. |
| Student profiles / profile completed | 1 / 1 |
| Enrolments | 1, status **`applied`**: waiting for admission under the deployed manual-admission code |
| `student_phase_progress` rows | 0 (not admitted, so no phase rows yet) |
| Consents | 3 |
| Auth sessions (total / currently valid) | 2 / 1 |
| Notifications | 2 |
| Audit log rows | 3 |
| Seed and configuration rows | `phase_requirements` 28, `phase_settings` 4, `research_sources` 4, `system_settings` 15 |
| All other tables (Phase 1–4 work, mentors, AI, jobs, emails, organisations, …) | 0 |

## 3. Dependencies that matter for any move

- **28 foreign-key relationships point at `users`.**
  - **Cascade on delete:** `auth_sessions`, `auth_tokens`, `mentor_profiles`, `notifications`, `student_profiles`.
  - **Set null:** `email_deliveries`.
  - **No action (blocking):** all others, including `audit_logs`, `consents`, `enrolments`, `student_phase_progress` and `phase_reviews`.
- So the database will not allow rows to be deleted or moved out of order. Any copy has to keep whole rows with the same UUIDs, all in one consistent snapshot.
- **`audit_logs` is append-only** (the app role cannot update or delete it). This history must be kept, not regenerated.
- **Passwords** are stored as hashes in `users`. If those rows are copied unchanged, students keep their passwords.
- **Sessions:** browser cookies belong to the Vercel domain because the API goes through the same-origin proxy. If the frontend domain stays the same and the session rows move with the data, sessions can continue. If the JWT signing keys change, the short-lived access tokens are re-issued on the next refresh. At worst, students sign in again.

## 4. Strategy: keep the existing data, never replace it with an empty database

The empty Neon production branch **must not** simply become the live database: the existing student would disappear. The options, in order of recommendation:

### Option A (recommended): create production from the current live data with a Neon branch

1. Announce a short maintenance window and freeze writes: Render maintenance mode, or scale the service to 0.
2. Create a new Neon branch **from the current staging branch at the freeze point**. Neon branching is an instant copy of every row, sequence, role and grant.
3. On the new branch, **rotate the passwords** of `technetics_app` and `technetics_migrator`. A branch copies the role passwords, so without rotation production and staging would share credentials.
4. Make it the protected production branch, point a new production Render service at it, and run the checks in doc 07.

**Advantages:**
- no export or import;
- UUIDs, foreign keys, sequences, the append-only audit history and password hashes all stay exactly as they are;
- reversible: the source branch is untouched.

**Costs:** owner approval for the Neon branch creation, the password rotation and the new Render service.

### Option B: migrate the empty production branch, then copy the data

1. Run migrations 0001–0015 and set up the roles on the production branch.
2. Then use `pg_dump --data-only` to copy the application tables from staging, with triggers handled, in foreign-key order, and with the sequence value set again afterwards.

This is more steps, more risk (append-only triggers, foreign-key order, sequences) and more approvals: a migration plus a data transfer. Use it only if the owner needs production to be the existing default branch.

### Option C (not recommended): ask students to register again

This loses history and consent records. It is acceptable only if the owner confirms that the one account is a test account. The evidence says it should be treated as real.

## 5. Account continuity after the cutover

| Area | Expected behaviour | How to check |
|---|---|---|
| Login | Same email and password | Signing in as a synthetic test account created on staging before the freeze works on production after the cutover. Never use the real student's account. |
| Session | May continue. Otherwise sign in once. | Watch for a 401 followed by a successful sign-in. |
| Admission | The existing student is `applied`. The release code admits automatically on profile completion, and the action is idempotent: the student presses **"Complete profile and unlock Phase 1"** once more, or an admin admits them. No data rewrite is needed. | Phase 1 opens for that student. |
| Email verification | Not required by the release code | No action |

## 6. Records to compare before and after the cutover

Row counts of `users`, `student_profiles`, `enrolments`, `consents`, `auth_sessions`, `notifications` and `audit_logs`, plus `alembic_version`, must match exactly between the frozen source and the new production database before traffic is switched.
