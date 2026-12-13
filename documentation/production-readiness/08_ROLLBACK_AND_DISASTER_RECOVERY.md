# 08 · Rollback and Disaster Recovery

**Nothing was executed.** These are procedures for the owner to approve.

## 1. Rollback points to record before any change

| Asset | What to record | Where |
|---|---|---|
| GitHub | `main` SHA. At the time of this audit: `000cbb6`, the merge of PR #4. | `git ls-remote origin main` |
| Vercel | Current production deployment ID | Vercel → Deployments |
| Render | Current live deploy ID for `technetics-edtech-api-staging` | Render → Events |
| Neon | Branch IDs, plus a timestamp just before the freeze (point-in-time restore target) | Neon console (keep private) |

## 2. Rollback by stage

| Failure during | Action | Data impact |
|---|---|---|
| Branch creation or role setup (doc 07, steps 1–5) | Lift the freeze on the old service; delete or abandon the new branch | None. The source was never changed. |
| Production Render setup (step 7) | Suspend the new service; users stay on the old path | None |
| Vercel switch (steps 8–10) | Vercel **Instant Rollback** to the recorded deployment, which restores the old `API_ORIGIN` | Writes made on production during the test window stay there. Use synthetic accounts only during testing. |
| After the cutover, with real writes on production | Prefer **fixing forward**. If a rollback is unavoidable: freeze production, then create a branch from production and point the old service to it. Do not go back to the stale staging data, because newer student data would be lost. | Keeps the newest data |
| Bad application release | Render: redeploy the previous deploy. Vercel: Instant Rollback. Database: no migration is involved in this release, so the schema is compatible both ways. | None |
| Bad migration (option B only) | Neon point-in-time restore of the production branch to the pre-migration timestamp | Changes after that timestamp are lost. That is why writes stay frozen during migrations. |

## 3. Disaster recovery

| Scenario | Recovery |
|---|---|
| Accidental data deletion | Neon point-in-time restore into a new branch, then compare and copy back the affected rows. **Check the plan's history-retention window**: free plans keep a short history. |
| Leaked application credential | Reset `technetics_app` in Neon, update Render, redeploy. Revoke sessions if needed. |
| Leaked JWT key | Add a new key, switch `JWT_ACTIVE_KID`, remove the leaked key. Every user signs in again. |
| Render outage | Vercel shows API errors and no data is lost. Optionally prepare a second region later. |
| Neon outage | Readiness returns 503 and Render health checks fail. Wait for Neon, or restore to a new branch. |

## 4. Recommended backups beyond Neon history

- A scheduled `pg_dump` of production, run as a **read-only role** (not the owner), stored encrypted outside Neon. Needs owner approval for the role and the storage location.
- A quarterly restore test into a scratch branch.
