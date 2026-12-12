import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api, apiRequest, resolveUrl, setUnauthenticatedHandler } from "./client";

type FetchArgs = [input: string, init: RequestInit];

function jsonResponse(status: number, body: unknown, contentType = "application/json") {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": contentType },
  });
}

function problem(status: number, code: string, extra: Record<string, unknown> = {}) {
  return jsonResponse(
    status,
    { type: "about:blank", title: "Problem", status, code, detail: `detail for ${code}`, request_id: "req-123", ...extra },
    "application/problem+json",
  );
}

function setCookie(value: string) {
  // jsdom supports document.cookie writes; expire previous values first.
  document.cookie = "csrf_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
  if (value) document.cookie = `csrf_token=${value}; path=/`;
}

function headersOf(init: RequestInit): Record<string, string> {
  return init.headers as Record<string, string>;
}

let fetchMock: ReturnType<typeof vi.fn>;
let onUnauthenticated: ReturnType<typeof vi.fn<() => void>>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  onUnauthenticated = vi.fn<() => void>();
  setUnauthenticatedHandler(onUnauthenticated);
  setCookie("csrf-abc");
});

afterEach(() => {
  vi.unstubAllGlobals();
  setUnauthenticatedHandler(null);
  setCookie("");
});

describe("resolveUrl", () => {
  it("prefixes contract paths with /api/v1 and drops empty query values", () => {
    expect(resolveUrl("/me")).toBe("/api/v1/me");
    expect(resolveUrl("/admin/students", { admission_status: "applied", q: "" })).toBe(
      "/api/v1/admin/students?admission_status=applied",
    );
  });

  it("keeps same-origin API URLs and absolute URLs unchanged", () => {
    expect(resolveUrl("/api/v1/files/1/content")).toBe("/api/v1/files/1/content");
    expect(resolveUrl("https://uploads.example.test/x")).toBe("https://uploads.example.test/x");
  });
});

describe("CSRF header", () => {
  it("sends X-CSRF-Token from the csrf_token cookie on POST, PUT, PATCH and DELETE", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })));
    await api.post("/auth/logout");
    await api.put("/admin/roles/r1/skills", { items: [] });
    await api.patch("/student/profile", { mobile: "1" });
    await api.delete("/me/sessions/s1");

    expect(fetchMock).toHaveBeenCalledTimes(4);
    for (const [, init] of fetchMock.mock.calls as FetchArgs[]) {
      expect(headersOf(init)["X-CSRF-Token"]).toBe("csrf-abc");
      expect(init.credentials).toBe("include");
    }
  });

  it("does not send the CSRF header on GET", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { id: "u1" }));
    await api.get("/me");
    const [url, init] = fetchMock.mock.calls[0] as FetchArgs;
    expect(url).toBe("/api/v1/me");
    expect(headersOf(init)["X-CSRF-Token"]).toBeUndefined();
    expect(init.credentials).toBe("include");
  });

  it("omits the header when no csrf cookie exists", async () => {
    setCookie("");
    fetchMock.mockResolvedValue(jsonResponse(201, { message: "ok" }));
    await api.post("/auth/register", { email: "a@b.c" });
    const [, init] = fetchMock.mock.calls[0] as FetchArgs;
    expect(headersOf(init)["X-CSRF-Token"]).toBeUndefined();
    expect(headersOf(init)["Content-Type"]).toBe("application/json");
  });

  it("re-reads the cookie for the retry after a refresh rotates it", async () => {
    fetchMock
      .mockImplementationOnce(() => Promise.resolve(problem(401, "token_expired")))
      .mockImplementationOnce(() => {
        setCookie("csrf-rotated");
        return Promise.resolve(new Response(null, { status: 204 }));
      })
      .mockImplementationOnce(() => Promise.resolve(jsonResponse(200, { ok: true })));

    await api.post("/student/onboarding/complete");
    const retry = fetchMock.mock.calls[2] as FetchArgs;
    expect(headersOf(retry[1])["X-CSRF-Token"]).toBe("csrf-rotated");
  });
});

describe("refresh-once on 401 token_expired", () => {
  it("refreshes once and retries the original request", async () => {
    fetchMock
      .mockResolvedValueOnce(problem(401, "token_expired"))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(jsonResponse(200, { id: "u1", role: "student" }));

    const me = await api.get<{ id: string }>("/me");

    expect(me).toEqual({ id: "u1", role: "student" });
    const urls = (fetchMock.mock.calls as FetchArgs[]).map(([u, init]) => `${init.method} ${u}`);
    expect(urls).toEqual(["GET /api/v1/me", "POST /api/v1/auth/refresh", "GET /api/v1/me"]);
    const refreshInit = (fetchMock.mock.calls[1] as FetchArgs)[1];
    expect(headersOf(refreshInit)["X-CSRF-Token"]).toBe("csrf-abc");
    expect(onUnauthenticated).not.toHaveBeenCalled();
  });

  it("redirects to login when the refresh fails, without retrying", async () => {
    fetchMock
      .mockResolvedValueOnce(problem(401, "token_expired"))
      .mockResolvedValueOnce(problem(401, "invalid_refresh_token"));

    await expect(api.get("/me")).rejects.toMatchObject({ status: 401, code: "token_expired" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  });

  it("redirects to login on a second 401 after a successful refresh and does not loop", async () => {
    fetchMock
      .mockResolvedValueOnce(problem(401, "token_expired"))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(problem(401, "token_expired"));

    await expect(api.get("/me")).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  });

  it("does not refresh for other 401 codes", async () => {
    fetchMock.mockResolvedValueOnce(problem(401, "invalid_credentials"));
    await expect(api.post("/auth/login", { email: "x", password: "y" })).rejects.toMatchObject({
      code: "invalid_credentials",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onUnauthenticated).not.toHaveBeenCalled();
  });

  it("shares one refresh between concurrent expired requests", async () => {
    let refreshCalls = 0;
    const seen = new Map<string, number>();
    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith("/auth/refresh")) {
        refreshCalls += 1;
        return new Promise((resolve) => setTimeout(() => resolve(new Response(null, { status: 204 })), 5));
      }
      const n = (seen.get(url) ?? 0) + 1;
      seen.set(url, n);
      return Promise.resolve(n === 1 ? problem(401, "token_expired") : jsonResponse(200, { url }));
    });

    const [a, b] = await Promise.all([api.get("/student/phases"), api.get("/student/dashboard")]);
    expect(a).toEqual({ url: "/api/v1/student/phases" });
    expect(b).toEqual({ url: "/api/v1/student/dashboard" });
    expect(refreshCalls).toBe(1);
  });

  it("skips refresh when asked (auth endpoints)", async () => {
    fetchMock.mockResolvedValueOnce(problem(401, "token_expired"));
    await expect(apiRequest("/auth/logout", { method: "POST", skipRefresh: true })).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("problem+json parsing", () => {
  it("maps problem fields onto a typed ApiError", async () => {
    fetchMock.mockResolvedValueOnce(
      problem(422, "validation_error", {
        title: "Validation failed",
        detail: "Some fields are invalid.",
        errors: [
          { field: "email", message: "Enter a valid email." },
          { field: "guardian.email", message: "Required for students under 18." },
        ],
      }),
    );

    const error = (await api.post("/auth/register", {}).catch((e: unknown) => e)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(422);
    expect(error.code).toBe("validation_error");
    expect(error.title).toBe("Validation failed");
    expect(error.detail).toBe("Some fields are invalid.");
    expect(error.message).toBe("Some fields are invalid.");
    expect(error.requestId).toBe("req-123");
    expect(error.errors).toEqual([
      { field: "email", message: "Enter a valid email." },
      { field: "guardian.email", message: "Required for students under 18." },
    ]);
  });

  it("surfaces the backend's age_ineligible detail", async () => {
    fetchMock.mockResolvedValueOnce(problem(422, "age_ineligible", { detail: "You must be at least 16 to register." }));
    await expect(api.post("/auth/register", {})).rejects.toMatchObject({
      code: "age_ineligible",
      detail: "You must be at least 16 to register.",
    });
  });

  it("falls back to a generic message for non-JSON errors", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<html>Bad gateway</html>", { status: 502, headers: { "content-type": "text/html" } }));
    const error = (await api.get("/me").catch((e: unknown) => e)) as ApiError;
    expect(error.status).toBe(502);
    expect(error.code).toBe("http_502");
    expect(error.detail).toBe("Something went wrong on our side");
    expect(error.errors).toEqual([]);
  });

  it("turns network failures into a status-0 ApiError", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(api.get("/me")).rejects.toMatchObject({ status: 0, code: "network_error" });
  });

  it("returns undefined for 204 and parses JSON bodies", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(api.delete("/me/sessions/1")).resolves.toBeUndefined();
    fetchMock.mockResolvedValueOnce(jsonResponse(202, { id: "run-1", status: "queued" }));
    await expect(api.post("/student/recommendations/runs")).resolves.toEqual({ id: "run-1", status: "queued" });
  });
});
