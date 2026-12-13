# 06 · Staging vs Production Phase Access

**No phase-access code or configuration was changed.** This describes how the existing code works, read from the source.

## 1. How phase access works (server-side)

- **Setting:** `PHASE_ACCESS_POLICY`, either `sequential` (default) or `open`.
  - Defined in `backend/app/core/config.py`.
  - Enforced in `backend/app/services/phase_access.py`.
  - Applied by the Phase 2, 3 and 4 APIs and by the phases API.
- **`sequential`:** a phase is reachable only when its stored status is not `locked`.
- **`open`:** a phase is reachable once the student is **admitted**, meaning their phase rows exist. Authentication and profile completion are still required. `open` only *reads* status: it never changes progress or completion data, so switching back needs no data repair.
- **Production guard:** when `ENVIRONMENT=production`, the settings validator **refuses to start** if `PHASE_ACCESS_POLICY=open`. It also refuses `DEV_RELAXED_AUTH`.

**Admission:** `ADMISSION_MODE` (`automatic` by default in the release; `manual` in the currently deployed `main`) decides whether completing the profile admits the student and unlocks Phase 1.

## 2. Recommended configuration

| Setting | Staging (QA) | Production |
|---|---|---|
| `ENVIRONMENT` | `staging` | `production` |
| `PHASE_ACCESS_POLICY` | `open`: all four phases available to admitted students for testing | `sequential` (or unset) |
| `ADMISSION_MODE` | `automatic` | Owner decision: `automatic` (instant Phase 1) or `manual` (staff decide) |
| `DEV_RELAXED_AUTH` | unset | unset (refused anyway) |
| Database | Staging branch only | Production branch only |
| Vercel scope | Preview / staging | Production |

## 3. Why production can't accidentally inherit the testing setting

1. **Separate services.** Staging and production are different Render services with separate environment variable sets. Do not use a shared Render "environment group" for `PHASE_ACCESS_POLICY` or `ENVIRONMENT`.
2. **Fail closed.** If someone copies `PHASE_ACCESS_POLICY=open` into the production service, the app does not start with `ENVIRONMENT=production`. The deployment fails its health check and Render keeps the previous version live.
3. **Server-side only.** The frontend shows "All phases are open for testing" only when the API reports `access_policy: "open"`. A browser can't change it.
4. **Pre-cutover check:** on the production API, a signed-in synthetic student's phase list must report `access_policy: "sequential"`.

## 4. Important consequence

The owner currently wants "all four phases open". That is only possible while the live site runs on a **staging-mode** backend. Under a real production backend, phases become sequential. If students should keep all four phases open in production, that is a product decision that needs a **code change** and its own security review. It must not be done through configuration.
