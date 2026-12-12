import { afterEach, describe, expect, it, vi } from "vitest";

async function loadFields(nodeEnv: string) {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", nodeEnv);
  return import("./fields");
}

afterEach(() => vi.unstubAllEnvs());

describe("student auth field rules", () => {
  it("are strict outside the dev server", async () => {
    const f = await loadFields("production");
    expect(f.RELAXED_AUTH).toBe(false);
    expect(f.authEmailSchema.safeParse("random@test").success).toBe(false);
    expect(f.authEmailSchema.safeParse("student@example.com").success).toBe(true);
    expect(f.passwordSchema.safeParse("1").success).toBe(false);
    expect(f.looksLikeEmail("a@b")).toBe(false);
  }, 15_000); // cold re-import after vi.resetModules() can exceed 5 s when the full suite runs in parallel

  it("accept any something@something address and any non-empty password on the dev server", async () => {
    const f = await loadFields("development");
    expect(f.RELAXED_AUTH).toBe(true);
    expect(f.authEmailSchema.safeParse("random@test").success).toBe(true);
    expect(f.authEmailSchema.safeParse(" a@b ").success).toBe(true);
    expect(f.authEmailSchema.safeParse("no-at-sign").success).toBe(false);
    expect(f.passwordSchema.safeParse("1").success).toBe(true);
    expect(f.passwordSchema.safeParse("").success).toBe(false);
    expect(f.looksLikeEmail("a@b")).toBe(true);
  });
});
