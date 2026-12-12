/**
 * Release guard for Phase 4B · Interview Preparation.
 *
 * Owner decision O-5: students first see Interview Preparation at the G7 switch-over. Until then every
 * route under /student/phase-4/interview-prep renders the standard 404 and nothing links to it
 * (UX specification Rev 2, §2).
 *
 * - `INTERVIEW_PREP_RELEASED` is the release switch. It stays `false` until G7 is explicitly approved.
 * - A local preview for engineers and reviewers is possible only on the development server
 *   (`next dev`) with `INTERVIEW_PREP_PREVIEW=1` in the server environment, AND only when that server
 *   is bound to the loopback address 127.0.0.1 (`npm run dev:preview`). A dev server that listens on
 *   every interface (`next dev` without `-H`, or `-H 0.0.0.0`) reports its origin as localhost, so the
 *   preview stays closed there and cannot be reached over the LAN or Tailscale by mistake.
 * - A production build (`next build` / `next start`) ignores the preview variable, so it can never
 *   expose the pages.
 *
 * Evaluated on the server only (the route's layout), never in the browser.
 */
export const INTERVIEW_PREP_RELEASED: boolean = false;

type GuardEnv = { NODE_ENV?: string; INTERVIEW_PREP_PREVIEW?: string; __NEXT_PRIVATE_ORIGIN?: string };

/**
 * The address the running Next.js server is bound to. Next.js sets `__NEXT_PRIVATE_ORIGIN` when it
 * starts listening: `http://127.0.0.1:<port>` for `--hostname 127.0.0.1`, and `http://localhost:<port>`
 * when it listens on every interface. Anything else, including a missing value, counts as not loopback,
 * so the check fails closed.
 */
export function boundToLoopbackOnly(origin: string | undefined): boolean {
  return typeof origin === "string" && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin);
}

export function interviewPrepOpen(env: GuardEnv = process.env): boolean {
  if (INTERVIEW_PREP_RELEASED) return true;
  return env.NODE_ENV === "development" && env.INTERVIEW_PREP_PREVIEW === "1" && boundToLoopbackOnly(env.__NEXT_PRIVATE_ORIGIN);
}
