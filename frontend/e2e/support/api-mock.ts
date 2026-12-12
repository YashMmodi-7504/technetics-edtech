import type { Page, Request } from "@playwright/test";
import type { StudentFixture } from "../fixtures/students";

/**
 * Answers every `/api/v1/*` request from a student fixture, inside the browser. Nothing reaches the
 * backend. Any request that is not an expected read is recorded and answered with 501, so tests can
 * fail on unexpected API calls and on any write attempt.
 */
export interface ApiMock {
  /** Requests that had no fixture (method + path). Must stay empty. */
  unexpected: string[];
  /** Non-GET requests (any write attempt). Must stay empty. */
  writes: string[];
  /** Every answered request, in order (method + path), for diagnostics. */
  served: string[];
}

export type Session = { kind: "signed-in"; student: StudentFixture } | { kind: "signed-out" };

const API = "/api/v1/";
/** The only API reads the Phase 4 landing, step and Section B pages make. */
const SIGNED_IN_READS = new Set(["me", "notifications/unread-count", "student/phases", "student/phase-4"]);

export async function mockApi(page: Page, session: Session): Promise<ApiMock> {
  const mock: ApiMock = { unexpected: [], writes: [], served: [] };
  const describe = (r: Request) => `${r.method()} ${new URL(r.url()).pathname}`;

  await page.route((url) => url.pathname.startsWith(API), async (route) => {
    const req = route.request();
    const id = describe(req);
    if (req.method() !== "GET") {
      mock.writes.push(id);
      mock.unexpected.push(id);
      return route.fulfill({ status: 501, json: { code: "e2e_write_blocked", message: `Unexpected write in a read-only test: ${id}` } });
    }
    const path = new URL(req.url()).pathname.slice(API.length);
    const body = respond(session, path);
    if (!body) {
      mock.unexpected.push(id);
      return route.fulfill({ status: 501, json: { code: "e2e_unexpected_call", message: `No fixture for ${id}` } });
    }
    mock.served.push(id);
    return route.fulfill({ status: body.status, json: body.json });
  });
  return mock;
}

function respond(session: Session, path: string): { status: number; json: unknown } | null {
  if (session.kind === "signed-out") {
    // The real API's response without a session cookie (problem+json; `unauthenticated`, not
    // `token_expired`, so the client makes no refresh attempt). The portal renders the page while
    // `/me` is loading, so the page's own reads can be sent too; the backend rejects them the same way.
    const unauthenticated = { type: "https://errors.technetics.invalid/unauthenticated", title: "Authentication required", status: 401, code: "unauthenticated", detail: "Please sign in." };
    if (SIGNED_IN_READS.has(path)) return { status: 401, json: unauthenticated };
    return null;
  }
  const s = session.student;
  switch (path) {
    case "me":
      return { status: 200, json: s.me };
    case "notifications/unread-count":
      return { status: 200, json: { unread_count: 0 } };
    case "student/phases":
      return { status: 200, json: s.phases };
    case "student/phase-4":
      return { status: 200, json: s.overview };
    default:
      return null;
  }
}

/** Counts microphone requests: wraps getUserMedia before any page script runs. Read with `micRequests`. */
export async function watchMicrophone(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __micRequests: number };
    w.__micRequests = 0;
    const md = navigator.mediaDevices;
    if (md?.getUserMedia) {
      const original = md.getUserMedia.bind(md);
      md.getUserMedia = (constraints?: MediaStreamConstraints) => {
        w.__micRequests += 1;
        return original(constraints);
      };
    }
  });
}

export const micRequests = (page: Page) => page.evaluate(() => (window as unknown as { __micRequests: number }).__micRequests);
