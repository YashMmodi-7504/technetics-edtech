#!/usr/bin/env node
/**
 * Local preview of Phase 4B · Interview Preparation (`npm run dev:preview`).
 *
 * Starts the Next.js development server with `INTERVIEW_PREP_PREVIEW=1`, bound to the loopback
 * address only, so the unreleased pages are reachable from this computer
 * (http://127.0.0.1:3001) and never from the LAN, Tailscale, WSL or any other network interface.
 *
 * - The host is fixed to 127.0.0.1. `next dev` without `-H` listens on every interface
 *   (0.0.0.0 and [::]), which is what normal development (`npm run dev`) still does.
 * - The release guard (`src/lib/interview-prep-guard.ts`) also refuses to open unless the
 *   running server reports that it is bound to 127.0.0.1, so setting the variable by hand on a
 *   server that listens on every interface does not expose the pages.
 * - Production builds ignore the variable entirely.
 *
 * Runs Next.js directly with Node (no shell, no extra dependencies), so it behaves the same in
 * PowerShell, cmd and Git Bash. Optional: PREVIEW_PORT (default 3001).
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const HOST = "127.0.0.1";
const port = process.env.PREVIEW_PORT ?? "3001";
if (!/^\d{2,5}$/.test(port)) {
  console.error(`dev-preview: PREVIEW_PORT must be a port number, got "${port}".`);
  process.exit(1);
}

const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");
const env = { ...process.env, INTERVIEW_PREP_PREVIEW: "1" };
// Never let an inherited value change the bind address or the mode.
delete env.HOSTNAME;
delete env.NODE_ENV;

console.log(`dev-preview: Interview Preparation preview on http://${HOST}:${port} (this computer only)`);
const child = spawn(process.execPath, [nextBin, "dev", "--hostname", HOST, "--port", port], { stdio: "inherit", env });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code, signal) => process.exit(signal ? 1 : (code ?? 0)));
