/**
 * The layout tests sign in by answering `/api/v1/me` from a fixture. This spec checks that the
 * frontend's sign-in gate still works when the API says "not signed in" (the real 401 problem+json):
 * the visitor is sent to the sign-in page, Phase 4 content is never shown, nothing is written and no
 * token refresh is attempted. While `/me` is loading the portal renders the page, so the page may send
 * its own reads; the backend rejects them with the same 401 (backend enforcement is covered by the
 * backend test suite).
 */
import { expect, test } from "@playwright/test";
import { mockApi } from "./support/api-mock";

test("signed-out visitor is sent to sign in and never sees Phase 4", async ({ page }) => {
  const api = await mockApi(page, { kind: "signed-out" });
  await page.goto("/student/phase-4/communication");
  await expect(page).toHaveURL(/\/login\?next=%2Fstudent%2Fphase-4%2Fcommunication$/);
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Why communication matters" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Communication Excellence" })).toHaveCount(0);
  expect(api.served, "the sign-in gate must ask who the user is").toContain("GET /api/v1/me");
  expect(api.served.filter((r) => r.includes("/auth/")), "no refresh or sign-in call for a plain 401").toEqual([]);
  expect(api.writes).toEqual([]);
  expect(api.unexpected, "unexpected API calls").toEqual([]);
});
