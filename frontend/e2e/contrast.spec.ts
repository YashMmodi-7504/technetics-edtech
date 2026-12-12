/**
 * WCAG AA contrast regression (audit finding M-1). Measures the rendered colours of every visible text
 * node, placeholder and form-control boundary, against the background actually behind it, on the
 * signed-in shell (sidebar, header, avatar), the Phase 4 pages (eyebrows, badges, step cards, helper
 * text, locked answers) and the public sign-in pages, at a phone and a laptop width.
 *
 * A failure lists each offending element: what it is, where it is, its colours and its ratio.
 * Token-level ratios are also covered by `src/test/contrast-tokens.test.ts` (Vitest).
 */
import { expect, test, type Page } from "@playwright/test";
import { completedStudent, incompleteStudent, type StudentFixture } from "./fixtures/students";
import { mockApi, type ApiMock } from "./support/api-mock";
import { scanContrast, type ContrastItem } from "./support/contrast";

const C = "/student/phase-4/communication";
const SIGNED_IN: { path: string; student: () => StudentFixture }[] = [
  { path: "/student/phase-4", student: completedStudent },
  { path: C, student: completedStudent },
  { path: C, student: incompleteStudent },
  { path: `${C}/introduction`, student: completedStudent },
  { path: `${C}/project-stories`, student: incompleteStudent },
  { path: `${C}/foundations`, student: completedStudent },
  { path: `${C}/showcase`, student: completedStudent },
  { path: "/student/phase-4/interview", student: completedStudent },
];
const SIGNED_OUT = ["/login", "/register", "/forgot-password"];
const WIDTHS = [
  { name: "phone", width: 375, height: 812 },
  { name: "laptop", width: 1366, height: 768 },
];

function report(items: ContrastItem[]) {
  return items.map((i) => `  ${i.ratio.toFixed(2)}:1 < ${i.need}:1  ${i.kind} "${i.text}"  ${i.fg} on ${i.bg}  at ${i.where}`).join("\n");
}

async function expectAccessibleContrast(page: Page, context: string) {
  // Wait for content and for entrance animations (fade-up) to finish before measuring.
  await expect(page.locator("main h1, h1").first()).toBeVisible({ timeout: 45_000 });
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"), null, { timeout: 10_000 }).catch(() => {});
  const items = await page.evaluate(scanContrast);
  const failures = items.filter((i) => !i.exempt && i.ratio < i.need);
  expect(items.length, `${context}: nothing was measured`).toBeGreaterThan(5);
  expect(failures, `${context}: ${failures.length} element(s) below WCAG AA contrast\n${report(failures)}`).toEqual([]);
  return items;
}

for (const vp of WIDTHS) {
  test.describe(`WCAG AA contrast · ${vp.name} ${vp.width}px`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });
    let api: ApiMock;
    test.afterEach(() => {
      expect(api.unexpected, "unexpected API calls").toEqual([]);
    });

    for (const { path, student } of SIGNED_IN) {
      const s = student();
      test(`${path} (${s.label} student)`, async ({ page }) => {
        api = await mockApi(page, { kind: "signed-in", student: s });
        await page.goto(path);
        const items = await expectAccessibleContrast(page, `${path}, ${s.label} student, ${vp.width}px`);
        if (vp.width >= 1024) {
          // The audit's examples must actually be on the page and measured (not silently skipped).
          const texts = items.map((i) => i.text);
          expect(texts, "sidebar section label").toContain("Phases");
          expect(texts, "avatar initials").toContain("AE");
        }
      });
    }

    if (vp.width < 1024) {
      test("mobile navigation sheet", async ({ page }) => {
        api = await mockApi(page, { kind: "signed-in", student: completedStudent() });
        await page.goto(C);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 45_000 });
        await page.getByRole("button", { name: "Open navigation" }).click();
        await expect(page.getByRole("dialog")).toBeVisible();
        const items = await expectAccessibleContrast(page, `navigation sheet, ${vp.width}px`);
        expect(items.map((i) => i.text), "sidebar section label in the sheet").toContain("Phases");
      });
    }

    for (const path of SIGNED_OUT) {
      test(`${path} (signed out)`, async ({ page }) => {
        api = await mockApi(page, { kind: "signed-out" });
        await page.goto(path);
        await expectAccessibleContrast(page, `${path}, ${vp.width}px`);
      });
    }
  });
}
