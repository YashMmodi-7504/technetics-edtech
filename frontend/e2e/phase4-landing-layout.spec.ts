/**
 * Regression: Communication Excellence landing page on every supported width (audit finding H-1).
 *
 * The intro card is `overflow-hidden`, so content that is too wide is cut off silently: the page never
 * scrolls sideways and a `scrollWidth <= clientWidth` check passes. These tests therefore measure the
 * rendered geometry of every text line, the progress panel and the call to action.
 *
 * Runs for a completed and an incomplete student at six widths. All API calls are served from fixtures.
 */
import { expect, test, type Response } from "@playwright/test";
import { SECTION_B, STUDENT_STATES } from "./fixtures/students";
import { micRequests, mockApi, watchMicrophone, type ApiMock } from "./support/api-mock";
import { focusIndicator, measureLanding } from "./support/layout";
import { VIEWPORTS } from "./support/viewports";

const LANDING = "/student/phase-4/communication";
const INTRODUCTION = `${LANDING}/introduction`;
const PROJECT_STORIES = `${LANDING}/project-stories`;
const INTERVIEW_QA = "/student/phase-4/interview";
/** A dev server compiles each route on first visit, so navigations get longer than `expect`'s default. */
const NAV = { timeout: 45_000 };

for (const makeStudent of STUDENT_STATES) {
  const student = makeStudent();
  for (const vp of VIEWPORTS) {
    test.describe(`Communication Excellence landing · ${student.label} student · ${vp.name} (${vp.width}×${vp.height})`, () => {
      test.use({ viewport: { width: vp.width, height: vp.height } });

      let api: ApiMock;
      let landingResponse: Response | null;

      test.beforeEach(async ({ page }) => {
        api = await mockApi(page, { kind: "signed-in", student: makeStudent() });
        await watchMicrophone(page);
        landingResponse = await page.goto(LANDING);
        await expect(page.getByRole("heading", { level: 2, name: "Why communication matters" })).toBeVisible(NAV);
        await expect(page.getByRole("link", { name: student.cta.name })).toBeVisible();
      });

      test.afterEach(() => {
        expect(api.unexpected, "unexpected API calls (no fixture, or a write)").toEqual([]);
      });

      test("all content is visible, inside its container, and the layout fits the width", async ({ page }) => {
        const g = await page.evaluate(measureLanding);
        const at = `${student.label} student at ${vp.width}px`;

        await test.step("1. page heading and intro text are fully visible", () => {
          expect.soft(g.heading.text, at).toBe("Communication Excellence");
          expect.soft(g.heading.inViewport, `${at}: page heading is cut off`).toBe(true);
          expect.soft(g.introTextOutsideCard, `${at}: intro text outside the card`).toEqual([]);
          expect.soft(g.cardTextOutsideCard, `${at}: card text outside the card`).toEqual([]);
        });
        await test.step("2. progress panel content is fully visible", () => {
          expect.soft(g.panelTextOutsidePanel, `${at}: progress panel text outside the panel`).toEqual([]);
          expect.soft(g.panelInsideCard, `${at}: progress panel extends beyond the card`).toBe(true);
        });
        await test.step("3. call to action label is fully visible and inside its containers", () => {
          expect.soft(g.cta.text, at).toMatch(student.cta.name);
          expect.soft(g.cta.textOutsideButton, `${at}: CTA text lines outside the button`).toBe(0);
          expect.soft(g.cta.occludedLines, `${at}: CTA text lines covered or cut off`).toBe(0);
          expect.soft(g.cta.overflowsHorizontally, `${at}: CTA text overflows the button`).toBe(false);
          expect.soft(g.cta.insidePanel, `${at}: CTA (${g.cta.width}px) extends beyond the progress panel`).toBe(true);
          expect.soft(g.cta.insideCard, `${at}: CTA extends beyond the card`).toBe(true);
          expect.soft(g.cta.lines, `${at}: CTA label should wrap to at most 3 lines`).toBeLessThanOrEqual(3);
        });
        await test.step("4. nothing in the card clips its own content, horizontally or vertically", () => {
          expect.soft(g.selfClipped, `${at}: clipped elements`).toEqual([]);
          expect.soft(g.clippedInteractive, `${at}: interactive elements outside the card`).toEqual([]);
        });
        await test.step("5. step cards stay inside their list, and the list inside its section", () => {
          expect.soft(g.stepCardsOutsideList, `${at}: step cards outside the list`).toBe(0);
          expect.soft(g.stepListOutsideSection, `${at}: step list outside its section`).toBe(false);
        });
        await test.step("6. no horizontal page overflow", () => {
          expect.soft(g.pageOverflowX, `${at}: page scrolls sideways by ${g.pageOverflowX}px`).toBeLessThanOrEqual(0);
        });
        await test.step(`7. responsive grid renders ${vp.layout}`, () => {
          if (vp.layout === "single-column") {
            expect.soft(g.gridColumns, `${at}: expected one column`).toBe(1);
          } else {
            expect.soft(g.gridColumns, `${at}: expected two columns`).toBe(2);
            expect.soft(g.panelBesideIntro, `${at}: progress panel should sit beside the intro`).toBe(true);
            expect.soft(g.cta.lines, `${at}: CTA should be a single line on desktop`).toBe(1);
            expect.soft(g.cta.height, `${at}: CTA height (original 40/44px)`).toBeLessThanOrEqual(44);
          }
        });
        await test.step("8. destinations are unchanged; Interview Preparation is linked only in the preview", async () => {
          expect.soft(g.cta.href, at).toBe(student.cta.href);
          const sectionB = page.getByRole("navigation", { name: "Phase 4 sections" }).getByRole("link", { name: SECTION_B.tab });
          await expect.soft(sectionB, `${at}: Section B tab`).toHaveAttribute("href", SECTION_B.href);
          if (!SECTION_B.preview) {
            await expect.soft(page.locator('a[href*="interview-prep"]'), `${at}: Interview Preparation must not be linked`).toHaveCount(0);
          } else {
            await expect.soft(page.locator(`a[href="${INTERVIEW_QA}"]`), `${at}: the old Interview Q&A must not be linked in the preview`).toHaveCount(0);
          }
        });
      });

      test("call to action is keyboard reachable with a visible focus indicator and opens its page", async ({ page }) => {
        const at = `${student.label} student at ${vp.width}px`;
        await page.evaluate(() => {
          (document.activeElement as HTMLElement | null)?.blur();
          window.scrollTo(0, 0);
        });
        let focus = await page.evaluate(focusIndicator);
        for (let i = 0; i < 60 && !focus.onCta; i++) {
          await page.keyboard.press("Tab");
          focus = await page.evaluate(focusIndicator);
        }
        expect(focus.onCta, `${at}: CTA not reached by Tab`).toBe(true);
        expect.soft(focus.visible, `${at}: no visible focus indicator on the CTA`).toBe(true);
        expect.soft(focus.roomInCard, `${at}: focus ring has ${Math.round(focus.roomInCard)}px inside the card (needs 4)`).toBeGreaterThanOrEqual(4);

        await page.keyboard.press("Enter");
        await expect(page, at).toHaveURL(new RegExp(`${student.cta.href}$`), NAV);
        await expect(page.locator("h1").first(), at).toBeVisible(NAV);
      });

      test("step navigation (tabs, previous and next) still works", async ({ page }) => {
        const at = `${student.label} student at ${vp.width}px`;
        const stepNav = page.getByRole("navigation", { name: "Step navigation" });

        await page.getByRole("navigation", { name: "Communication Excellence steps" }).getByRole("link", { name: /A1 · Introduction/ }).click();
        await expect(page, at).toHaveURL(new RegExp(`${INTRODUCTION}$`), NAV);
        await expect(page.getByRole("heading", { level: 1, name: "My Introduction" }), at).toBeVisible(NAV);
        await expect(stepNav.getByRole("link").first(), `${at}: previous`).toHaveAttribute("href", LANDING);
        await expect(stepNav.getByRole("link").last(), `${at}: next`).toHaveAttribute("href", PROJECT_STORIES);

        await stepNav.getByRole("link").last().click();
        await expect(page, at).toHaveURL(new RegExp(`${PROJECT_STORIES}$`), NAV);
        await expect(stepNav.getByRole("link").first(), `${at}: previous`).toHaveAttribute("href", INTRODUCTION, NAV);

        await stepNav.getByRole("link").first().click();
        await expect(page, at).toHaveURL(new RegExp(`${INTRODUCTION}$`), NAV);
      });

      test("read-only and secure: no writes, no microphone, security headers unchanged", async ({ page }) => {
        const at = `${student.label} student at ${vp.width}px`;
        expect(api.writes, `${at}: write requests`).toEqual([]);
        expect(await micRequests(page), `${at}: getUserMedia calls`).toBe(0);
        const allowsMic = await page.evaluate(() => {
          const d = document as Document & { featurePolicy?: { allowsFeature(f: string): boolean } };
          return d.featurePolicy ? d.featurePolicy.allowsFeature("microphone") : null;
        });
        expect.soft(allowsMic, `${at}: microphone must be denied by Permissions-Policy`).not.toBe(true);
        const headers = landingResponse?.headers() ?? {};
        expect.soft(headers["permissions-policy"], at).toContain("microphone=()");
        expect.soft(headers["x-frame-options"], at).toBe("DENY");
        expect.soft(headers["x-content-type-options"], at).toBe("nosniff");
        expect.soft(headers["content-security-policy"], at).toContain("frame-ancestors 'none'");
      });
    });
  }
}
