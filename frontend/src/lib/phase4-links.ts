/**
 * Phase 4 module URLs from before the two-section structure (G3), and where each now lives.
 * Hard loads (bookmarks, typed URLs) are redirected by `redirects()` in next.config.ts, which
 * must list the same pairs (a unit test checks this). In-app navigation to a stored link, such
 * as a notification, is mapped here first, because a client-side navigation that follows a
 * redirect loses the `#section` part of the destination.
 */
export const LEGACY_PHASE4_LINKS: Readonly<Record<string, string>> = {
  "/student/phase-4/introduction": "/student/phase-4/communication/introduction",
  "/student/phase-4/project-stories": "/student/phase-4/communication/project-stories",
  "/student/phase-4/speaking": "/student/phase-4/communication/foundations#speaking",
  "/student/phase-4/professional": "/student/phase-4/communication/foundations#professional",
  "/student/phase-4/showcase": "/student/phase-4/communication/showcase",
};

/** The current URL for a stored in-app link (unchanged unless it is an old Phase 4 module URL). */
export function currentLink(path: string): string {
  return Object.hasOwn(LEGACY_PHASE4_LINKS, path) ? LEGACY_PHASE4_LINKS[path] : path;
}
