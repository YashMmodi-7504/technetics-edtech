/**
 * Phase 4B · Interview Preparation (frontend, behind the release guard).
 *
 * Two modes, chosen by the environment:
 * - Guard closed (default; any production build): every Interview Preparation route is a 404 and no
 *   Phase 4 page links to it.
 * - Preview (`E2E_INTERVIEW_PREP_PREVIEW=1` and `E2E_BASE_URL=http://127.0.0.1:3001`, against the
 *   loopback-only preview server `npm run dev:preview`): every page at six widths (layout, overflow, contrast), keyboard
 *   focus, navigation to Phase 4A and Phase 1 through real routes, the full seven-step journey with its in-memory state
 *   (lost on reload), and no API writes.
 *
 * All API calls are answered from fixtures in the browser; nothing reaches the backend.
 */
import { expect, test, type Page } from "@playwright/test";
import type { Phase1Overview, Phase1Role, RoleListing } from "@/lib/api/phase1";
import { completedStudent, incompleteStudent, type StudentFixture } from "./fixtures/students";
import { micRequests, watchMicrophone } from "./support/api-mock";
import { scanContrast } from "./support/contrast";
import { VIEWPORTS } from "./support/viewports";

const BASE = "/student/phase-4/interview-prep";
/** The overview and the seven steps, in journey order (index = step number). */
const PAGES = [
  { path: BASE, h1: "Interview Preparation" },
  { path: `${BASE}/target`, h1: "Target job" },
  { path: `${BASE}/companies`, h1: "Explore companies" },
  { path: `${BASE}/ai-tool`, h1: "Choose an AI tool" },
  { path: `${BASE}/questions`, h1: "Generate exactly 100 questions" },
  { path: `${BASE}/prepare`, h1: "Prepare your own answers" },
  { path: `${BASE}/progress`, h1: "Track preparation progress" },
  { path: `${BASE}/apply`, h1: "Apply to companies" },
] as const;
/** Every page that renders, including the supporting Learning resources page. */
const ALL_PAGES = [...PAGES, { path: `${BASE}/resources`, h1: "Learning resources" }] as const;
/** Earlier route names (UX spec Rev 4), kept as redirects to the renamed steps. */
const OLD_ROUTES = [
  { path: `${BASE}/prompt`, to: `${BASE}/ai-tool` },
  { path: `${BASE}/answers`, to: `${BASE}/prepare` },
] as const;
const PREVIEW = process.env.E2E_INTERVIEW_PREP_PREVIEW === "1";
const NAV = { timeout: 45_000 };

/** Phase 1 overview fields the Interview Preparation pages read (synthetic values). */
const PHASE1 = {
  statuses: { data_saved: true },
  roles: { count: 20, limit: 20, researched: 20, findings_complete: 20, listings: 60 },
  preferred_role: { id: "00000000-0000-0000-0000-000000000001", title: "Data Analyst" },
  core_skills: ["SQL", "Python", "Power BI"],
} as unknown as Phase1Overview;

/** Synthetic Phase 1 roles and listings (shapes of the real read-only endpoints; no real employer). */
const ROLE_ID = "00000000-0000-0000-0000-000000000001";
const ROLES = [
  { id: ROLE_ID, sequence: 1, title: "Data Analyst", is_preferred: true, listings_count: 2 },
  { id: "00000000-0000-0000-0000-000000000002", sequence: 2, title: "Business Analyst", is_preferred: false, listings_count: 0 },
] as unknown as Phase1Role[];
const JD = "Analyse sales and operations data, build weekly dashboards, write SQL queries against the reporting database, explain trends to non-technical managers, and keep data definitions documented and consistent across teams. ".repeat(2).trim();
const LISTINGS = {
  role: { id: ROLE_ID, sequence: 1, title: "Data Analyst" },
  items: [
    { id: "l1", listing_no: 1, company_name: "Example Analytics", job_title: "Junior Data Analyst", job_description: JD, key_skills: "SQL, Python, Power BI", page_number: 1 },
    { id: "l2", listing_no: 2, company_name: "Sample Retail", job_title: "Data Analyst Trainee", job_description: "", key_skills: "Excel, SQL", page_number: 2 },
  ] as RoleListing[],
};

interface Mock {
  unexpected: string[];
}

async function mockApi(page: Page, student: StudentFixture, roles: Phase1Role[] = ROLES): Promise<Mock> {
  const mock: Mock = { unexpected: [] };
  await page.route(
    (url) => url.pathname.startsWith("/api/v1/"),
    async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname.slice("/api/v1/".length);
      const id = `${req.method()} /api/v1/${path}`;
      const body: Record<string, unknown> = {
        me: student.me,
        "notifications/unread-count": { unread_count: 0 },
        "student/phases": student.phases,
        "student/phase-4": student.overview,
        "student/phase-1": PHASE1,
        "student/phase-1/roles": { items: roles, limit: 20 },
        [`student/phase-1/roles/${ROLE_ID}/listings`]: LISTINGS,
      };
      if (req.method() !== "GET" || !(path in body)) {
        mock.unexpected.push(id);
        return route.fulfill({ status: 501, json: { code: "e2e_blocked", message: id } });
      }
      return route.fulfill({ status: 200, json: body[path] });
    },
  );
  return mock;
}

test.describe("release guard closed", () => {
  test.skip(PREVIEW, "runs only when the guard is closed (no preview)");

  for (const p of [...ALL_PAGES, ...OLD_ROUTES.map((r) => ({ path: r.path, h1: "Interview Preparation" }))]) {
    test(`${p.path} is a 404`, async ({ page }) => {
      const res = await page.goto(p.path);
      expect(res?.status()).toBe(404);
      await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
      await expect(page.getByText(p.h1, { exact: true })).toHaveCount(0);
    });
  }

  test("no Phase 4 page links to Interview Preparation", async ({ page }) => {
    const mock = await mockApi(page, completedStudent());
    for (const path of ["/student/phase-4", "/student/phase-4/communication", "/student/phase-4/communication/showcase", "/student/phase-4/interview"]) {
      await page.goto(path);
      await expect(page.locator("main h1, h1").first()).toBeVisible(NAV);
      await expect(page.locator(`a[href^="${BASE}"]`)).toHaveCount(0);
    }
    expect(mock.unexpected).toEqual([]);
  });

  test("Section B is still Interview Q&A: the tab, and its URL is served (not redirected)", async ({ page }) => {
    const mock = await mockApi(page, incompleteStudent());
    const res = await page.goto("/student/phase-4/interview");
    expect(res?.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe("/student/phase-4/interview");
    await expect(page.getByRole("heading", { level: 1, name: "Interview Q&A" })).toBeVisible(NAV);
    const tabs = page.getByRole("navigation", { name: "Phase 4 sections" });
    await expect(tabs.getByRole("link")).toHaveText(["Overview", "A · Communication Excellence", "B · Interview Q&A"]);
    expect(mock.unexpected).toEqual([]);
  });
});

/** Page-level geometry: sideways scrolling and text outside the viewport (bars that scroll themselves are allowed). */
async function measure(page: Page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const scrollsX = (el: Element | null): boolean => {
      for (let e = el; e; e = e.parentElement) if (["auto", "scroll"].includes(getComputedStyle(e).overflowX) && e !== document.documentElement && e !== document.body) return true;
      return false;
    };
    const outside: string[] = [];
    for (const el of Array.from(document.querySelectorAll("main *"))) {
      const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim());
      if (!own || scrollsX(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0) continue;
      if (r.left < -1 || r.right > vw + 1) outside.push(`${el.tagName.toLowerCase()} "${el.textContent!.trim().slice(0, 40)}" ${Math.round(r.left)}..${Math.round(r.right)} of ${vw}`);
    }
    return { pageScrollsSideways: document.documentElement.scrollWidth > vw + 1, outside };
  });
}

test.describe("student portal integration (guard open on the dev server only)", () => {
  test.skip(!PREVIEW, "set E2E_INTERVIEW_PREP_PREVIEW=1 and E2E_BASE_URL=http://127.0.0.1:3001, and run against `npm run dev:preview`");
  const TABS = ["Overview", "A · Communication Excellence", "B · Interview Preparation"];

  test("the B tab opens Interview Preparation, and every step is reachable from its step bar", async ({ page }) => {
    const mock = await mockApi(page, incompleteStudent());
    await page.goto("/student/phase-4");
    const tabs = page.getByRole("navigation", { name: "Phase 4 sections" });
    await expect(tabs.getByRole("link")).toHaveText(TABS, NAV);
    await tabs.getByRole("link", { name: "B · Interview Preparation" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Interview Preparation" })).toBeVisible(NAV);
    expect(new URL(page.url()).pathname).toBe(BASE);
    await expect(page.getByRole("navigation", { name: "Phase 4 sections" }).getByRole("link", { name: "B · Interview Preparation" })).toHaveAttribute("aria-current", "page");
    for (const p of PAGES.slice(1)) {
      const n = PAGES.indexOf(p);
      await page.getByRole("navigation", { name: "Interview Preparation steps" }).getByRole("link", { name: new RegExp(`^${n} · `) }).click();
      await expect(page.getByRole("heading", { level: 1, name: p.h1 })).toBeVisible(NAV);
      expect(new URL(page.url()).pathname).toBe(p.path);
      // The Phase 4 tab stays on Section B on every step, and the step bar and breadcrumb mark the current step.
      await expect(page.getByRole("navigation", { name: "Phase 4 sections" }).getByRole("link", { name: "B · Interview Preparation" })).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("navigation", { name: "Interview Preparation steps" }).getByRole("link", { name: new RegExp(`^${n} · `) })).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("navigation", { name: "Breadcrumb" }).locator('[aria-current="page"]')).toHaveText(p.h1);
    }
    await page.getByRole("navigation", { name: "Interview Preparation steps" }).getByRole("link", { name: "Overview" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Interview Preparation" })).toBeVisible(NAV);
    expect(mock.unexpected).toEqual([]);
  });

  test("the old Interview Q&A URL leads to Interview Preparation, and no page shows the old 0 of 12 model", async ({ page }) => {
    const mock = await mockApi(page, incompleteStudent());
    await page.goto("/student/phase-4/interview");
    await expect(page.getByRole("heading", { level: 1, name: "Interview Preparation" })).toBeVisible(NAV);
    expect(new URL(page.url()).pathname).toBe(BASE);
    for (const path of ["/student/phase-4", "/student/phase-4/communication", "/student/phase-4/communication/showcase", BASE]) {
      await page.goto(path);
      await expect(page.locator("main h1, h1").first()).toBeVisible(NAV);
      await expect(page.getByRole("navigation", { name: "Phase 4 sections" }).getByRole("link")).toHaveText(TABS);
      await expect(page.locator("main")).not.toContainText("Interview Q&A");
      await expect(page.locator("main")).not.toContainText(/of 12\b/);
      await expect(page.locator('main a[href="/student/phase-4/interview"]')).toHaveCount(0);
      await expect(page.getByRole("button", { name: /answer aloud|start timer/i })).toHaveCount(0);
    }
    expect(mock.unexpected).toEqual([]);
  });

  test("Phase 4A still works and leads on to Section B · Interview Preparation", async ({ page }) => {
    const mock = await mockApi(page, incompleteStudent());
    await page.goto("/student/phase-4/communication/showcase");
    const stepNav = page.getByRole("navigation", { name: "Step navigation" });
    await expect(stepNav).toContainText("Section B · Interview Preparation", NAV);
    await stepNav.getByRole("link").last().click();
    await expect(page.getByRole("heading", { level: 1, name: "Interview Preparation" })).toBeVisible(NAV);
    await page.goto("/student/phase-4/communication");
    await expect(page.getByRole("heading", { level: 2, name: "Why communication matters" })).toBeVisible(NAV);
    await expect(page.getByRole("list", { name: "Communication Excellence steps" }).getByRole("link")).toHaveCount(4);
    expect(mock.unexpected).toEqual([]);
  });

  for (const vp of VIEWPORTS.filter((v) => v.width <= 414)) {
    test(`Phase 4 overview, Section A and the B tab fit on a phone · ${vp.name}`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const mock = await mockApi(page, incompleteStudent());
      for (const path of ["/student/phase-4", "/student/phase-4/communication", BASE]) {
        await page.goto(path);
        await expect(page.locator("main h1, h1").first()).toBeVisible(NAV);
        await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"), null, { timeout: 10_000 }).catch(() => {});
        const g = await measure(page);
        const at = `${path} at ${vp.width}px`;
        expect.soft(g.pageScrollsSideways, `${at}: page scrolls sideways`).toBe(false);
        expect.soft(g.outside, `${at}: text outside the viewport`).toEqual([]);
        const low = (await page.evaluate(scanContrast)).filter((i) => !i.exempt && i.ratio < i.need).map((i) => `${i.ratio.toFixed(2)}:1 "${i.text}" at ${i.where}`);
        expect.soft(low, `${at}: contrast below WCAG AA`).toEqual([]);
        // The tab bar scrolls by itself; the B tab must be reachable and tappable.
        const b = page.getByRole("navigation", { name: "Phase 4 sections" }).getByRole("link", { name: "B · Interview Preparation" });
        await b.scrollIntoViewIfNeeded();
        await expect(b).toBeVisible();
      }
      expect(mock.unexpected).toEqual([]);
    });
  }
});

test.describe("preview (guard open on the dev server only)", () => {
  test.skip(!PREVIEW, "set E2E_INTERVIEW_PREP_PREVIEW=1 and E2E_BASE_URL=http://127.0.0.1:3001, and run against `npm run dev:preview`");

  for (const vp of VIEWPORTS) {
    for (const make of [incompleteStudent, completedStudent]) {
      test(`all pages fit and read well · ${make().label} student · ${vp.name}`, async ({ page }) => {
        test.setTimeout(240_000);
        await page.setViewportSize({ width: vp.width, height: vp.height });
        const mock = await mockApi(page, make());
        await watchMicrophone(page);
        for (const p of ALL_PAGES) {
          await page.goto(p.path);
          await expect(page.getByRole("heading", { level: 1, name: p.h1 })).toBeVisible(NAV);
          await expect(page.getByRole("note").filter({ hasText: "not yet available to students" })).toBeVisible();
          await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"), null, { timeout: 10_000 }).catch(() => {});
          const g = await page.evaluate(() => {
            const vw = document.documentElement.clientWidth;
            const scrollsX = (el: Element | null): boolean => {
              for (let e = el; e; e = e.parentElement) if (["auto", "scroll"].includes(getComputedStyle(e).overflowX) && e !== document.documentElement && e !== document.body) return true;
              return false;
            };
            const outside: string[] = [];
            for (const el of Array.from(document.querySelectorAll("main *"))) {
              const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim());
              if (!own || scrollsX(el)) continue;
              const r = el.getBoundingClientRect();
              if (r.width === 0) continue;
              if (r.left < -1 || r.right > vw + 1) outside.push(`${el.tagName.toLowerCase()} "${el.textContent!.trim().slice(0, 40)}" ${Math.round(r.left)}..${Math.round(r.right)} of ${vw}`);
            }
            return { pageScrollsSideways: document.documentElement.scrollWidth > vw + 1, outside };
          });
          const at = `${p.path} at ${vp.width}px`;
          expect.soft(g.pageScrollsSideways, `${at}: page scrolls sideways`).toBe(false);
          expect.soft(g.outside, `${at}: text outside the viewport`).toEqual([]);
          const items = await page.evaluate(scanContrast);
          const low = items.filter((i) => !i.exempt && i.ratio < i.need).map((i) => `${i.ratio.toFixed(2)}:1 < ${i.need}:1 "${i.text}" at ${i.where}`);
          expect.soft(items.length, `${at}: nothing was measured`).toBeGreaterThan(5);
          expect.soft(low, `${at}: contrast below WCAG AA`).toEqual([]);
        }
        expect(mock.unexpected, "unexpected API calls (writes or unknown reads)").toEqual([]);
        expect(await micRequests(page)).toBe(0);
      });
    }
  }

  test("keyboard: the start link is reachable by Tab and shows a focus outline", async ({ page }) => {
    await mockApi(page, incompleteStudent());
    await page.goto(BASE);
    const start = page.getByRole("link", { name: /^Start: 1 · Target job/ });
    await expect(start).toBeVisible(NAV);
    for (let i = 0; i < 60 && !(await start.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(start).toBeFocused();
    // Same rule as the 4A CTA test: an outline or a focus ring (box-shadow) must be drawn.
    const visible = await start.evaluate((el) => {
      const s = getComputedStyle(el);
      return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || (Boolean(s.boxShadow) && s.boxShadow !== "none");
    });
    expect(visible).toBe(true);
  });

  test("navigation: steps in order, back to Phase 4A, and to Phase 1 through real routes", async ({ page }) => {
    const mock = await mockApi(page, incompleteStudent());
    await page.goto(BASE);
    await page.getByRole("link", { name: /^Start: 1 · Target job/ }).click(NAV);
    await expect(page.getByRole("heading", { level: 1, name: "Target job" })).toBeVisible(NAV);
    for (const p of PAGES.slice(2)) {
      await page.getByRole("navigation", { name: "Step navigation" }).getByRole("link").last().click();
      await expect(page.getByRole("heading", { level: 1, name: p.h1 })).toBeVisible(NAV);
      expect(page.url()).toContain(p.path);
    }
    // Step 7 leads back to the overview; Previous walks the journey backwards.
    await page.getByRole("navigation", { name: "Step navigation" }).getByRole("link").first().click();
    await expect(page.getByRole("heading", { level: 1, name: PAGES[6].h1 })).toBeVisible(NAV);
    // Every step has ways out to the IP overview, Phase 4, Section A and Phase 1.
    const out = page.getByRole("navigation", { name: "More places to go" });
    await expect(out.getByRole("link")).toHaveText(["Interview Preparation overview", "Phase 4 overview", "Section A · Communication Excellence", "Phase 1 · Core Skills"]);
    await expect(out.getByRole("link", { name: "Phase 1 · Core Skills" })).toHaveAttribute("href", "/student/phase-1");
    await page.goto(BASE);
    await page.getByRole("link", { name: "Go to Section A · Communication Excellence" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Why communication matters" })).toBeVisible(NAV);
    expect(new URL(page.url()).pathname).toBe("/student/phase-4/communication");

    await page.goto(`${BASE}/companies`);
    const listings = page.getByRole("link", { name: /Review companies and job listings/ });
    await expect(listings).toHaveAttribute("href", "/student/phase-1/roles", NAV);
    await expect(page.getByRole("link", { name: "Preferred role and core skills" })).toHaveAttribute("href", "/student/phase-1/analysis");
    expect(mock.unexpected).toEqual([]);
  });

  test("step 1 and step 4 work on the device only: no request is sent while typing", async ({ page }) => {
    const mock = await mockApi(page, incompleteStudent());
    await page.goto(`${BASE}/target`);
    await page.getByRole("button", { name: "Data Scientist" }).click(NAV);
    await expect(page.getByLabel("Target job title (required)")).toHaveValue("Data Scientist");
    await expect(page.getByRole("button", { name: "Copy job details" })).toBeEnabled();
    await page.goto(`${BASE}/questions`);
    const box = page.getByLabel("Questions from your AI tool");
    await expect(box).toBeVisible(NAV);
    await page.waitForLoadState("networkidle");
    // Count only requests made while typing (the page's own reads on load are expected).
    const requests: string[] = [];
    page.on("request", (r) => requests.push(r.url()));
    await box.fill(Array.from({ length: 100 }, (_, i) => `${i + 1}. Question ${i + 1}?`).join("\n"));
    await expect(page.getByText(/About 100 questions detected, and no answers/)).toBeVisible();
    expect(requests.filter((u) => u.includes("/api/"))).toEqual([]);
    expect(mock.unexpected).toEqual([]);
  });

  test("the earlier route names redirect to the renamed steps", async ({ page }) => {
    const mock = await mockApi(page, incompleteStudent());
    for (const r of OLD_ROUTES) {
      await page.goto(r.path);
      await page.waitForURL(`**${r.to}`, NAV);
      await expect(page.getByRole("heading", { level: 1, name: PAGES.find((p) => p.path === r.to)!.h1 })).toBeVisible(NAV);
    }
    expect(mock.unexpected).toEqual([]);
  });

  test("full journey in one tab: target, Phase 1 listing, AI tool, 100 questions, 80 Prepared; all of it is gone after a reload", async ({ page }) => {
    test.setTimeout(300_000);
    const mock = await mockApi(page, incompleteStudent());
    await watchMicrophone(page);
    const steps = page.getByRole("navigation", { name: "Interview Preparation steps" });
    const sectionB = () => page.getByRole("navigation", { name: "Phase 4 sections" }).getByRole("link", { name: "B · Interview Preparation" });
    const go = async (n: number) => {
      await steps.getByRole("link", { name: new RegExp(`^(complete )?${n} · `) }).click();
      await expect(page.getByRole("heading", { level: 1, name: PAGES[n].h1 })).toBeVisible(NAV);
      await expect(sectionB()).toHaveAttribute("aria-current", "page");
    };

    // Step 1: a job title alone is enough to begin.
    await page.goto(BASE);
    await page.getByRole("link", { name: /^Start: 1 · Target job/ }).click(NAV);
    await expect(page.getByRole("heading", { level: 1, name: "Target job" })).toBeVisible(NAV);
    await page.getByLabel("Target job title (required)").fill("Data Analyst");
    await page.getByRole("button", { name: "Save target for this session" }).click();
    await expect(page.getByRole("link", { name: /Continue to Step 2 · Explore companies/ })).toBeVisible();
    await expect(steps.getByRole("link", { name: /^complete 1 · / })).toBeVisible();

    // Step 2: a real Phase 1 listing (no invented companies) can replace the target.
    await page.getByRole("link", { name: /Continue to Step 2 · Explore companies/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Explore companies" })).toBeVisible(NAV);
    await expect(page.getByText("Example Analytics").first()).toBeVisible(NAV);
    await page.getByRole("button", { name: /Use this job as my target/ }).first().click();
    await expect(page.getByText(/Target set: Junior Data Analyst at Example Analytics/)).toBeVisible();

    // Step 3: choose a tool; official links open in a new tab and nothing is sent to it.
    await go(3);
    const chatgpt = page.getByRole("link", { name: /ChatGPT.*official website/ });
    await expect(chatgpt).toHaveAttribute("href", "https://chatgpt.com/");
    await expect(chatgpt).toHaveAttribute("target", "_blank");
    await expect(chatgpt).toHaveAttribute("rel", /noopener/);
    await page.getByRole("radio", { name: /^ChatGPT/ }).check();
    await expect(page.getByText("You chose ChatGPT.")).toBeVisible();

    // Step 4: exactly 100 questions are accepted for this session.
    await go(4);
    await page.getByLabel("Questions from your AI tool").fill(Array.from({ length: 100 }, (_, i) => `${i + 1}. Practice question number ${i + 1}?`).join("\n"));
    await expect(page.getByText(/About 100 questions detected, and no answers/)).toBeVisible();
    await page.getByRole("button", { name: "Use these 100 questions in Step 6" }).click();
    await page.getByRole("link", { name: /Track them in Step 6/ }).click();

    // Step 6: the first Prepared asks for confirmation (the set is then locked); 80 meets the rule.
    await expect(page.getByRole("heading", { level: 1, name: "Track preparation progress" })).toBeVisible(NAV);
    await expect(page.getByText(/You marked 0 of 100 as prepared · 80 needed to complete Phase 4/)).toBeVisible();
    const prepared = (n: number) => page.getByRole("group", { name: `Status of question ${n}`, exact: true }).getByLabel("Prepared", { exact: true });
    const mark = async (n: number) => prepared(n).check();
    // The first Prepared only takes effect after the confirmation (the question set is locked from then on).
    await prepared(1).click();
    await page.getByRole("button", { name: "Mark as prepared" }).click();
    await expect(prepared(1)).toBeChecked();
    for (let n = 2; n <= 80; n++) {
      if ((n - 1) % 25 === 0) await page.getByRole("navigation", { name: "Question pages" }).getByRole("button", { name: `Page ${(n - 1) / 25 + 1}` }).click();
      await mark(n);
    }
    await expect(page.getByText(/You.ve reached the 80 needed for Phase 4/)).toBeVisible();
    await expect(page.getByRole("progressbar", { name: "Questions marked Prepared" })).toHaveAttribute("aria-valuenow", "80");
    await expect(steps.getByRole("link", { name: /^complete 6 · / })).toBeVisible();

    // The filled tracker (only rendered with questions) fits and meets WCAG AA on a phone and a laptop.
    for (const width of [375, 1366]) {
      await page.setViewportSize({ width, height: width < 500 ? 812 : 768 });
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"), null, { timeout: 10_000 }).catch(() => {});
      const g = await measure(page);
      expect.soft(g.pageScrollsSideways, `tracker at ${width}px: page scrolls sideways`).toBe(false);
      expect.soft(g.outside, `tracker at ${width}px: text outside the viewport`).toEqual([]);
      const low = (await page.evaluate(scanContrast)).filter((i) => !i.exempt && i.ratio < i.need).map((i) => `${i.ratio.toFixed(2)}:1 "${i.text}" at ${i.where}`);
      expect.soft(low, `tracker at ${width}px: contrast below WCAG AA`).toEqual([]);
    }

    // The overview reflects the same session.
    await steps.getByRole("link", { name: "Overview" }).click();
    await expect(page.getByText(/You.ve reached the 80 needed for Phase 4/)).toBeVisible(NAV);

    // Nothing was saved: a reload starts again from the beginning.
    await page.goto(`${BASE}/progress`);
    await expect(page.getByRole("heading", { level: 1, name: "Track preparation progress" })).toBeVisible(NAV);
    await expect(page.getByText("Use your 100 questions first")).toBeVisible();
    await page.reload();
    await expect(page.getByText("Use your 100 questions first")).toBeVisible(NAV);
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
    expect(mock.unexpected, "unexpected API calls (writes or unknown reads)").toEqual([]);
    expect(await micRequests(page)).toBe(0);
  });

  /** Shared by the DV-5 tests: a saved job title and 100 pasted questions, in this tab's session. */
  async function hundredQuestions(page: Page) {
    await page.goto(`${BASE}/target`);
    await page.getByLabel("Target job title (required)").fill("Data Analyst");
    await page.getByRole("button", { name: "Save target for this session" }).click();
    await page.getByRole("navigation", { name: "Interview Preparation steps" }).getByRole("link", { name: /^(complete )?4 · / }).click();
    await page.getByLabel("Questions from your AI tool").fill(Array.from({ length: 100 }, (_, i) => `${i + 1}. Practice question number ${i + 1}?`).join("\n"));
    await page.getByRole("button", { name: "Use these 100 questions in Step 6" }).click();
    await page.getByRole("link", { name: /Track them in Step 6/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Track preparation progress" })).toBeVisible(NAV);
  }

  async function fitsAndReads(page: Page, at: string) {
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"), null, { timeout: 10_000 }).catch(() => {});
    const g = await measure(page);
    expect.soft(g.pageScrollsSideways, `${at}: page scrolls sideways`).toBe(false);
    expect.soft(g.outside, `${at}: text outside the viewport`).toEqual([]);
    const low = (await page.evaluate(scanContrast)).filter((i) => !i.exempt && i.ratio < i.need).map((i) => `${i.ratio.toFixed(2)}:1 "${i.text}" at ${i.where}`);
    expect.soft(low, `${at}: contrast below WCAG AA`).toEqual([]);
  }

  test("DV-5 · Step 6 shows 10 questions per page on a phone and 25 on desktop, with Show all; keyboard works", async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 375, height: 812 });
    const mock = await mockApi(page, incompleteStudent());
    await hundredQuestions(page);
    const cards = page.getByRole("list", { name: "Questions" }).getByRole("listitem");
    const pager = page.getByRole("navigation", { name: "Question pages" });
    await expect(cards).toHaveCount(10);
    // Phones (UX-M4): Previous / Next and a list of the 10 pages instead of ten buttons.
    await expect(pager.getByLabel("Go to page").locator("option")).toHaveCount(10);
    await expect(pager).toContainText("Questions 1–10 of 100 · page 1 of 10");
    await fitsAndReads(page, "Step 6 at 375px");
    // Keyboard: Enter on Next page.
    await pager.getByRole("button", { name: "Next page" }).focus();
    await page.keyboard.press("Enter");
    await expect(cards.first()).toContainText("Q11");
    await expect(pager.getByLabel("Go to page")).toHaveValue("1");
    // Keyboard: choose a page from the list.
    await pager.getByLabel("Go to page").selectOption("2");
    await expect(cards.first()).toContainText("Q21");
    await pager.getByRole("button", { name: "Previous page" }).click();
    await expect(cards.first()).toContainText("Q11");
    await pager.getByRole("button", { name: "Show all 100" }).click();
    await expect(cards).toHaveCount(100);
    await expect(cards.nth(99)).toContainText("Q100");
    await fitsAndReads(page, "Step 6 showing all at 375px");
    await pager.getByRole("button", { name: "Show 10 per page" }).click();
    await expect(cards).toHaveCount(10);
    await expect(cards.first()).toContainText("Q11");
    // Desktop width: 25 per page, and the same questions stay in view.
    await page.setViewportSize({ width: 1366, height: 900 });
    await expect(cards).toHaveCount(25);
    await expect(cards.first()).toContainText("Q1");
    await expect(pager).toContainText("Questions 1–25 of 100 · page 1 of 4");
    await fitsAndReads(page, "Step 6 at 1366px");
    await pager.getByRole("button", { name: "Show all 100" }).click();
    await expect(cards).toHaveCount(100);
    expect(mock.unexpected).toEqual([]);
  });

  for (const vp of [{ width: 375, height: 812 }, { width: 1366, height: 900 }]) {
    test(`DV-7 · Step 1 can use a Phase 1 listing, and a job title alone still works · ${vp.width}px`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize(vp);
      const mock = await mockApi(page, incompleteStudent());
      await page.goto(`${BASE}/target`);
      const listingOption = page.getByRole("radio", { name: /^Use one of my Phase 1 job listings/ });
      await expect(listingOption).toBeVisible(NAV);
      await expect(page.getByRole("radio", { name: /^Paste a job description/ })).toBeChecked();
      await listingOption.check();
      // Only roles with listings are offered (Business Analyst has none).
      await expect(page.getByLabel("Role from your Phase 1 research").locator("option")).toHaveText(["Data Analyst (preferred role) · 2 listings"]);
      const listings = page.getByRole("group", { name: "Job listings for Data Analyst" });
      await expect(listings.getByRole("radio")).toHaveCount(2);
      await listings.getByRole("radio", { name: /Example Analytics · Junior Data Analyst/ }).check();
      await expect(page.getByRole("region", { name: "Job description from listing 1 (read-only)" })).toContainText("Analyse sales and operations data");
      await fitsAndReads(page, `Step 1 listing option at ${vp.width}px`);
      await page.getByRole("button", { name: /Use this listing/ }).click();
      await expect(page.getByLabel("Target job title (required)")).toHaveValue("Junior Data Analyst");
      await expect(page.getByLabel("Company (optional)")).toHaveValue("Example Analytics");
      await page.getByRole("button", { name: "Save target for this session" }).click();
      await expect(page.getByText("Taken from one of your Phase 1 job listings.")).toBeVisible();
      // Role only: edit, choose "job title only", clear the company.
      await page.getByRole("button", { name: "Edit" }).click();
      await page.getByRole("radio", { name: /^Start with the job title only/ }).check();
      await page.getByLabel("Target job title (required)").fill("Cloud Engineer");
      await page.getByLabel("Company (optional)").fill("");
      await page.getByRole("button", { name: "Save target for this session" }).click();
      await expect(page.getByText(/None: you are starting with the job title only/)).toBeVisible();
      await expect(page.getByText("Saved for this session.")).toBeVisible();
      expect(mock.unexpected).toEqual([]);
    });
  }

  test("UX-M1 · scroll cues show where tabs are hidden, and the current step stays in view when a step is shown again", async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const mock = await mockApi(page, incompleteStudent());
    await page.goto("/student/phase-4");
    const sections = page.getByRole("navigation", { name: "Phase 4 sections" });
    await expect(sections).toBeVisible(NAV);
    const sectionsBox = sections.locator("..");
    // Section B is off to the right on a phone: a right-hand cue is shown, and using it reveals the tab.
    await expect(sectionsBox.locator('[data-scroll-arrow="right"]')).toBeVisible();
    await sectionsBox.locator('[data-scroll-arrow="right"]').click();
    await sectionsBox.locator('[data-scroll-arrow="right"]').click().catch(() => {});
    await expect(sections.getByRole("link", { name: "B · Interview Preparation" })).toBeInViewport();
    await expect(sectionsBox.locator('[data-scroll-arrow="left"]')).toBeVisible();
    // Keyboard users never land on the arrows: Tab moves from tab to tab.
    await expect(sectionsBox.locator("[data-scroll-arrow]").first()).toHaveAttribute("tabindex", "-1");

    // Step bar: go to Step 6, away to Step 4, and back; the current step is in view each time.
    await hundredQuestions(page);
    const steps = page.getByRole("navigation", { name: "Interview Preparation steps" });
    await expect(steps.locator('[aria-current="page"]')).toBeInViewport();
    await steps.getByRole("link", { name: /^(complete )?4 · / }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Generate exactly 100 questions" })).toBeVisible(NAV);
    await steps.getByRole("link", { name: /^(complete )?6 · / }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Track preparation progress" })).toBeVisible(NAV);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(steps.locator('[aria-current="page"]')).toBeInViewport();
    expect(mock.unexpected).toEqual([]);
  });

  test("UX-M3 · Step 4: after pasting 100 questions the box stays short and the action is close to it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const mock = await mockApi(page, incompleteStudent());
    await page.goto(`${BASE}/questions`);
    const box = page.getByLabel("Questions from your AI tool");
    await expect(box).toBeVisible(NAV);
    await box.fill(Array.from({ length: 100 }, (_, i) => `${i + 1}. Practice question number ${i + 1}?`).join("\n"));
    await expect(page.getByText(/About 100 questions detected, and no answers/)).toBeVisible();
    const boxH = (await box.boundingBox())!.height;
    expect(boxH).toBeLessThanOrEqual(22 * 16 + 2);
    const boxBottom = (await box.boundingBox())!.y + boxH;
    const useTop = (await page.getByRole("button", { name: "Use these 100 questions in Step 6" }).boundingBox())!.y;
    // The action is within one phone screen of the bottom of the box (the target-job hint may sit between).
    expect(useTop - boxBottom).toBeLessThan(844);
    expect(useTop).toBeLessThan((await page.getByRole("table").boundingBox())!.y);
    expect(mock.unexpected).toEqual([]);
  });

  for (const width of [320, 375, 390, 820, 1440]) {
    test(`UX-M5 · the empty-state button fits inside its card · ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const mock = await mockApi(page, incompleteStudent());
      await page.goto(`${BASE}/progress`);
      const card = page.getByRole("status").filter({ hasText: "Use your 100 questions first" });
      await expect(card).toBeVisible(NAV);
      const link = card.getByRole("link", { name: /Go to Step 4/ });
      const c = (await card.boundingBox())!;
      const l = (await link.boundingBox())!;
      expect(l.x).toBeGreaterThanOrEqual(c.x);
      expect(l.x + l.width).toBeLessThanOrEqual(c.x + c.width + 0.5);
      // The text and the arrow are inside the button.
      const spill = await link.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return Array.from(el.querySelectorAll("*")).some((k) => {
          const b = k.getBoundingClientRect();
          return b.left < r.left - 0.5 || b.right > r.right + 0.5;
        }) || el.scrollWidth > el.clientWidth + 1;
      });
      expect(spill).toBe(false);
      expect(mock.unexpected).toEqual([]);
    });
  }

  test("UX-M6 · on a phone the preview notice is one short line, with the full notice one tap away", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const mock = await mockApi(page, incompleteStudent());
    await page.goto(`${BASE}/companies`);
    const note = page.getByRole("note").filter({ hasText: "not yet available to students" });
    await expect(note).toBeVisible(NAV);
    await expect(note.getByText("Preview: nothing on these pages is saved, and your work is lost when you refresh or close the page.")).toBeVisible();
    expect((await note.boundingBox())!.height).toBeLessThan(150);
    await note.getByText("More about this preview").click();
    await expect(note.getByText(/Nothing on these pages is saved or sent anywhere, and it does not change your Phase 4 progress/).last()).toBeVisible();
    // Step 2: the listings are reached before the guidance.
    const listings = page.getByRole("heading", { level: 2, name: "Companies and job opportunities" });
    const how = page.getByRole("heading", { level: 2, name: "How to explore" });
    expect((await listings.boundingBox())!.y).toBeLessThan((await how.boundingBox())!.y);
    // From 640 px the full notice is shown as before.
    await page.setViewportSize({ width: 820, height: 1180 });
    await expect(note.getByText(/Your work in Interview Preparation is kept in this browser tab only/).first()).toBeVisible();
    await expect(note.getByText("More about this preview")).toBeHidden();
    expect(mock.unexpected).toEqual([]);
  });

  test("UX-M7 · \"On this page\" appears beside the step at 1280 px and wider, stays in view, and is not shown below 1280 px", async ({ page }) => {
    test.setTimeout(120_000);
    const mock = await mockApi(page, incompleteStudent());
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE}/apply`);
    const onPage = page.getByRole("navigation", { name: "On this page" });
    await expect(onPage).toBeVisible(NAV);
    const main = page.getByRole("heading", { level: 2, name: "How to apply" });
    expect((await onPage.boundingBox())!.x).toBeGreaterThan((await main.boundingBox())!.x + 300);
    await onPage.getByRole("link", { name: "Before you apply" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Before you apply" })).toBeInViewport();
    // Sticky: still on screen after scrolling.
    await expect(onPage).toBeInViewport();
    // Keyboard: the links are reachable and show focus.
    await onPage.getByRole("link", { name: "About this step" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#about")).toBeInViewport();
    await page.setViewportSize({ width: 1279, height: 900 });
    await expect(onPage).toBeHidden();
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(onPage).toBeVisible();
    expect(mock.unexpected).toEqual([]);
  });

  test("DV-7 · Step 1 without Phase 1 listings explains why the listing option is not offered", async ({ page }) => {
    const mock = await mockApi(page, incompleteStudent(), ROLES.filter((r) => r.listings_count === 0));
    await page.goto(`${BASE}/target`);
    const group = page.getByRole("group", { name: "How will you add the job description?" });
    await expect(group).toContainText("You have no Phase 1 job listings yet", NAV);
    await expect(group.getByRole("radio")).toHaveCount(2);
    await expect(group.getByRole("link", { name: "Open Phase 1 · Core Skills" })).toHaveAttribute("href", "/student/phase-1");
    await page.getByLabel("Target job title (required)").fill("Data Analyst");
    await page.getByRole("button", { name: "Save target for this session" }).click();
    await expect(page.getByText(/None: you are starting with the job title only/)).toBeVisible();
    expect(mock.unexpected).toEqual([]);
  });
});
