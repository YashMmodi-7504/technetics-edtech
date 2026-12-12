# Technetics frontend

Next.js (App Router) + TypeScript + Tailwind CSS + shadcn/ui (Radix). Built against the frozen
MVP API contract in `../documentation/16-mvp-api-contract.md`.

```bash
cp .env.example .env.local   # API_ORIGIN=http://127.0.0.1:8000 (the FastAPI backend)
npm install
npm run dev                  # http://localhost:3000
npm run lint && npm run typecheck && npm test && npm run build
```

The browser only calls same-origin `/api/v1/...`; `next.config.ts` rewrites those requests to
`${API_ORIGIN}/api/v1/...`, so the API's httpOnly auth cookies stay first-party.

## Interview Preparation preview (Phase 4B, unreleased)

```bash
npm run dev:preview          # http://127.0.0.1:3001, this computer only
```

`npm run dev` listens on every network interface (LAN, Tailscale, WSL). The preview must not, so
`dev:preview` (`scripts/dev-preview.mjs`) sets `INTERVIEW_PREP_PREVIEW=1` and binds `next dev` to
`127.0.0.1` only. The release guard (`src/lib/interview-prep-guard.ts`) also stays closed unless the
running dev server is bound to `127.0.0.1`, so setting the variable by hand on `npm run dev` shows
nothing. Production builds ignore the variable. Open the preview at `http://127.0.0.1:3001` (not
`localhost`, which may resolve to IPv6 `::1`). `PREVIEW_PORT` changes the port.

## Browser regression tests (Playwright)

`npm test` (Vitest) runs `src/**/*.test.{ts,tsx}` in jsdom, which has no layout engine.
`npm run test:e2e` (Playwright) runs `e2e/**/*.spec.ts` in a real browser and measures rendered
layout. The two never pick up each other's files.

What the suite covers today:

- `e2e/phase4-landing-layout.spec.ts`: the Communication Excellence landing page
  (`/student/phase-4/communication`), regression for audit finding H-1 (call to action cut off on
  phones).
  - **States and widths:** a completed and an incomplete student, each at 375, 390, 414, 768, 1366
    and 1920 px.
  - **Layout:** text, the progress panel and the call to action stay inside their containers; no
    clipping and no sideways scroll; one column on phones and tablets, two from `lg`.
  - **Navigation:** the call-to-action destination, keyboard focus and Enter, and the step tabs and
    previous/next links.
  - **Read-only and secure:** no writes, no microphone request, and the security headers (including
    `Permissions-Policy: microphone=()`) still present.
- `e2e/auth-gate.spec.ts`: a signed-out visitor (the API's real 401) is sent to
  `/login?next=…`, never sees Phase 4 and triggers no token refresh.

No backend, database, account or credentials are needed. Every `/api/v1/*` request is answered
inside the browser from anonymised fixtures in `e2e/fixtures/`. Any other API call, and any write,
fails the test.

```bash
# Fastest and most reliable: the production build. Playwright starts `next start` on the given port.
npm run build
E2E_BASE_URL=http://localhost:3100 npm run test:e2e

# Or against an already-running dev server (default http://localhost:3000). It is slower, because
# each route compiles on its first visit.
npm run test:e2e

npx playwright test --headed -g "phone 375"   # run a subset with a visible browser
npx playwright show-trace test-results/<test>/trace.zip   # inspect a failure
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `E2E_BASE_URL` | `http://localhost:3000` | App URL. If nothing is listening there, `next start` is launched on its port. |
| `E2E_BROWSER` | `chrome` (installed Google Chrome) | Set to `chromium` to use Playwright's bundled Chromium (`npx playwright install chromium` first). |

Failure output (screenshot, trace) is written to `test-results/`, and in CI the HTML report goes to
`playwright-report/`. Both are git-ignored.

**Proving the suite catches H-1 (negative control).** Temporarily replace
`src/app/student/phase-4/communication/page.tsx` with its pre-fix version, without the
`WRAPPING_CTA` classes and `min-w-0`. Then run `npx playwright test -g "all content is visible"`.
The completed student must fail at 375, 390 and 414 px, with "intro text outside the card", and
everything else must pass. Restore the file afterwards.

**Recommended CI job** (not configured in this repository):

```bash
npm ci
npx playwright install --with-deps chromium
npm run build
E2E_BROWSER=chromium E2E_BASE_URL=http://localhost:3100 CI=1 npx playwright test
# Upload playwright-report/ and test-results/ as artifacts on failure.
```
