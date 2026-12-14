import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";

/** Security regression checks on the Next.js configuration and the client source (audit 2026-11-28). */

type HeaderRule = { source: string; headers: { key: string; value: string }[] };

async function rules(): Promise<HeaderRule[]> {
  return (await nextConfig.headers!()) as HeaderRule[];
}

function matches(source: string, path: string): boolean {
  // The rule uses one named parameter with a regex: "/:path(<regex>)".
  const m = source.match(/^\/:path\((.*)\)$/);
  return m ? new RegExp(`^/${m[1]}$`).test(path) : source === path;
}

describe("page security headers", () => {
  it("frame denial, nosniff, referrer and permissions policies apply to every page", async () => {
    const [rule] = await rules();
    const h = Object.fromEntries(rule.headers.map((x) => [x.key.toLowerCase(), x.value]));
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["content-security-policy"]).toContain("object-src 'none'");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("same-origin");
    expect(h["permissions-policy"]).toContain("camera=()");
    // Microphone is allowed for this site only (Phase 4A voice practice, recorded in the browser only).
    expect(h["permissions-policy"]).toContain("microphone=(self)");
    expect(h["permissions-policy"]).not.toContain("microphone=*");
    // Must not break local or private-network HTTP: no HSTS from the dev/app server.
    expect(h["strict-transport-security"]).toBeUndefined();
    expect(h["cross-origin-opener-policy"]).toBeUndefined(); // ignored with a console error on HTTP
    for (const page of ["/", "/login", "/student/dashboard", "/student/phase-2/evidence", "/guardian-consent/abc"]) {
      expect(matches(rule.source, page)).toBe(true);
    }
  });

  it("does not add page headers to proxied API responses (the API sets its own)", async () => {
    const [rule] = await rules();
    expect(matches(rule.source, "/api/v1/me")).toBe(false);
    expect(matches(rule.source, "/api/v1/notifications/unread-count")).toBe(false);
  });

  it("keeps private-network dev access exact (no wildcard hosts) and hides the framework banner", () => {
    // No private address is committed: extra dev hosts come only from NEXT_DEV_ALLOWED_ORIGINS.
    expect(nextConfig.allowedDevOrigins).toEqual([]);
    expect((nextConfig.allowedDevOrigins ?? []).some((host) => host.includes("*"))).toBe(false);
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});

describe("API proxy (rewrite) limits", () => {
  // F-19: the proxy must wait longer than the API's longest allowed request (Phase 1 PDF
  // validation: pdf_validation_timeout_seconds = 90 s), or a slow but valid upload returns a 500
  // to the browser while the API still saves and approves it.
  it("waits longer than the API's 90 s PDF validation budget, with a finite limit", () => {
    const t = nextConfig.experimental?.proxyTimeout;
    expect(typeof t).toBe("number");
    expect(t).toBeGreaterThan(90_000);
    expect(t).toBeLessThanOrEqual(300_000);
  });

  it("keeps the upload body limit and the single /api/v1 rewrite", async () => {
    expect(nextConfig.experimental?.proxyClientMaxBodySize).toBe("110mb");
    const rw = (await nextConfig.rewrites!()) as { source: string; destination: string }[];
    expect(rw).toHaveLength(1);
    expect(rw[0].source).toBe("/api/v1/:path*");
    expect(rw[0].destination).toMatch(/^http:\/\/127\.0\.0\.1:8000\/api\/v1\/:path\*$/);
  });
});

describe("client source", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) files.push(p);
    }
  };
  walk(join(__dirname, ".."));

  it("never reads server secrets or NEXT_PUBLIC_ variables in browser code", () => {
    const offenders = files.filter((f) => {
      const src = readFileSync(f, "utf8");
      return /NEXT_PUBLIC_/.test(src) || /process\.env\.(?!NODE_ENV\b)[A-Z_]+/.test(src);
    });
    expect(offenders).toEqual([]);
  });

  it("never stores data in browser storage or renders raw HTML", () => {
    const offenders = files.filter((f) => /localStorage|sessionStorage|dangerouslySetInnerHTML|\beval\(/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});
