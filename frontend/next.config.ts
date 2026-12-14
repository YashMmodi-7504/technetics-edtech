import type { NextConfig } from "next";

/**
 * The browser always calls same-origin `/api/v1/...` (doc 16 §0). Next.js
 * proxies those requests to the FastAPI backend so the API's httpOnly
 * cookies stay first-party. `API_ORIGIN` is read when the server starts
 * (and when `next build` writes the routes manifest).
 */
const API_ORIGIN = (process.env.API_ORIGIN || "http://127.0.0.1:8000").replace(/\/+$/, "");

/**
 * Optional private-network access to the dev server (for example a LAN or VPN address), set per
 * machine as `NEXT_DEV_ALLOWED_ORIGINS="host-a,host-b"`. Next.js matches only the hostname here
 * (no scheme or port); localhost stays allowed by default. Exact hosts only: wildcard entries are
 * dropped. Only `next dev` uses this setting.
 */
const DEV_ALLOWED_ORIGINS = (process.env.NEXT_DEV_ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((host) => host.trim())
  .filter((host) => host.length > 0 && !host.includes("*"));

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  allowedDevOrigins: DEV_ALLOWED_ORIGINS,
  experimental: {
    // The `/api/v1` rewrite clones each request body in memory, truncated at 10 MB by default,
    // which broke uploads the API allows (Phase 1 PDFs up to 20 MB; Phase 2 evidence up to
    // 50 MB per file and 100 MB per batch of up to 10 files). 110 MB covers the largest allowed
    // batch plus multipart overhead; the API still enforces every per-file, per-type and
    // per-batch limit. Next.js 16 key (formerly `middlewareClientMaxBodySize`).
    proxyClientMaxBodySize: "110mb",
    // The rewrite proxy destroys a request to the API after this many milliseconds of socket
    // inactivity (Next.js default 30 s). Phase 1 PDF validation can take 35-50 s on a slow or
    // throttled machine (the API's own validation limit is 90 s), so the old default made the
    // browser show "socket hang up" while the API still saved and approved the submission.
    // 120 s sits above the API's limit, so the browser always receives the API's real answer.
    // Schema-validated in Next.js 16.4.6 (config-schema: `proxyTimeout: number >= 0`).
    proxyTimeout: 120_000,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    // Pages only: `/api/*` responses come from the API, which sets its own stricter headers.
    // The CSP restricts framing, <base>, form targets and plugins without restricting scripts, so
    // Next.js keeps working; a script-src policy needs nonces (see the security report).
    // HSTS and Cross-Origin-Opener-Policy are deliberately not set here: browsers only honour them
    // on HTTPS (COOP on plain-HTTP private-network origins is ignored with a console error), so
    // they belong on the HTTPS edge in staging/production.
    return [
      {
        source: "/:path((?!api/).*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          // microphone=(self): Phase 4A voice practice records in the browser only (never uploaded). The
          // permission is site-wide because client-side navigation keeps the first page's policy.
          { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(), payment=(), usb=()" },
        ],
      },
    ];
  },
  async redirects() {
    // Phase 4 two-section structure (G3): the five old module URLs move into Section A,
    // "Communication Excellence". Bookmarks and notification links sent earlier still use them,
    // so they redirect before any page renders. 307 (temporary) keeps the old URLs reusable if
    // the structure is ever rolled back. /student/phase-4/interview is unchanged (Section B).
    const phase4 = "/student/phase-4";
    return [
      { source: `${phase4}/introduction`, destination: `${phase4}/communication/introduction`, permanent: false },
      { source: `${phase4}/project-stories`, destination: `${phase4}/communication/project-stories`, permanent: false },
      { source: `${phase4}/speaking`, destination: `${phase4}/communication/foundations#speaking`, permanent: false },
      { source: `${phase4}/professional`, destination: `${phase4}/communication/foundations#professional`, permanent: false },
      { source: `${phase4}/showcase`, destination: `${phase4}/communication/showcase`, permanent: false },
      // Interview Preparation moved from seven steps to five; earlier step URLs point to their new home.
      ...(
        [
          ["target", "job"],
          ["ai-tool", "llm"],
          ["questions", "prompt"],
          ["answers", "prepare"],
          ["progress", "prepare"],
          ["companies", "apply"],
        ] as const
      ).map(([from, to]) => ({ source: `${phase4}/interview-prep/${from}`, destination: `${phase4}/interview-prep/${to}`, permanent: false })),
      { source: `${phase4}/interview-prep/resources`, destination: `${phase4}/interview-prep`, permanent: false },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${API_ORIGIN}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
