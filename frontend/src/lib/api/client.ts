/**
 * Same-origin API client for the frozen MVP contract (doc 16 §0).
 *
 * - Every request goes to `/api/v1/...` with `credentials: "include"`.
 * - POST/PUT/PATCH/DELETE send `X-CSRF-Token` from the readable `csrf_token` cookie.
 * - `401` with `code: "token_expired"` → `POST /auth/refresh` once, then retry once.
 *   If refresh or the retry fails, the unauthenticated handler runs (default: go to /login).
 * - `application/problem+json` errors become a typed {@link ApiError}.
 */

export const API_BASE = "/api/v1";
export const CSRF_COOKIE = "csrf_token";
export const CSRF_HEADER = "X-CSRF-Token";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface FieldError {
  field: string;
  message: string;
}

export interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  code?: string;
  detail?: string;
  request_id?: string;
  errors?: FieldError[];
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly title: string;
  readonly detail: string;
  readonly type: string | undefined;
  readonly requestId: string | undefined;
  readonly errors: FieldError[];

  constructor(status: number, problem: ProblemDetails) {
    const title = problem.title || defaultTitle(status);
    const detail = problem.detail || title;
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.code = problem.code || (status === 0 ? "network_error" : `http_${status}`);
    this.title = title;
    this.detail = detail;
    this.type = problem.type;
    this.requestId = problem.request_id;
    this.errors = Array.isArray(problem.errors) ? problem.errors : [];
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

function defaultTitle(status: number): string {
  if (status === 0) return "Could not reach the server";
  if (status === 401) return "You need to sign in";
  if (status === 403) return "You don't have access to this";
  if (status === 404) return "Not found";
  if (status === 409) return "This action isn't possible right now";
  if (status === 422) return "Please check the highlighted fields";
  if (status === 429) return "Too many attempts. Please wait and try again";
  if (status >= 500) return "Something went wrong on our side";
  return "Request failed";
}

/** Reads a cookie value in the browser; returns undefined on the server or when absent. */
export function readCookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return undefined;
}

export function csrfHeaders(): Record<string, string> {
  const token = readCookie(CSRF_COOKIE);
  return token ? { [CSRF_HEADER]: token } : {};
}

type UnauthenticatedHandler = () => void;

function defaultUnauthenticatedHandler() {
  if (typeof window === "undefined") return;
  const { pathname, search } = window.location;
  if (pathname.startsWith("/login")) return;
  const next = encodeURIComponent(pathname + search);
  // A full page load is intentional: it drops all in-memory state of the expired session.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(`/login?next=${next}`);
}

let unauthenticatedHandler: UnauthenticatedHandler = defaultUnauthenticatedHandler;

/** Override what happens after a failed refresh (used by tests). */
export function setUnauthenticatedHandler(handler: UnauthenticatedHandler | null) {
  unauthenticatedHandler = handler ?? defaultUnauthenticatedHandler;
}

export type QueryValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  method?: string;
  /** JSON-serialisable body, or a Blob/File/FormData sent as-is. */
  body?: unknown;
  query?: Record<string, QueryValue>;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Skip the refresh-once behaviour (used for the auth endpoints themselves). */
  skipRefresh?: boolean;
}

/** Resolves a contract path (`/me`) or an absolute/same-origin URL from the API. */
export function resolveUrl(path: string, query?: Record<string, QueryValue>): string {
  let url: string;
  if (/^https?:\/\//i.test(path) || path.startsWith(`${API_BASE}/`) || path === API_BASE) {
    url = path;
  } else {
    url = `${API_BASE}${path.startsWith("/") ? "" : "/"}${path}`;
  }
  if (query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === "") continue;
      params.append(key, String(value));
    }
    const qs = params.toString();
    if (qs) url += (url.includes("?") ? "&" : "?") + qs;
  }
  return url;
}

function isRawBody(body: unknown): body is BodyInit {
  return (
    (typeof Blob !== "undefined" && body instanceof Blob) ||
    (typeof FormData !== "undefined" && body instanceof FormData) ||
    (typeof ArrayBuffer !== "undefined" && body instanceof ArrayBuffer) ||
    typeof body === "string"
  );
}

async function send(path: string, options: RequestOptions): Promise<Response> {
  const method = (options.method || "GET").toUpperCase();
  const headers: Record<string, string> = { Accept: "application/json, application/problem+json" };
  let body: BodyInit | undefined;

  if (options.body !== undefined) {
    if (isRawBody(options.body)) {
      body = options.body;
    } else {
      body = JSON.stringify(options.body);
      headers["Content-Type"] = "application/json";
    }
  }
  Object.assign(headers, options.headers);
  // The CSRF token is read fresh on every attempt: a refresh may rotate it.
  if (MUTATING_METHODS.has(method)) Object.assign(headers, csrfHeaders());

  try {
    return await fetch(resolveUrl(path, options.query), {
      method,
      headers,
      body,
      credentials: "include",
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, { detail: "Could not reach the server. Check your connection and try again." });
  }
}

export async function parseProblem(response: Response): Promise<ApiError> {
  let problem: ProblemDetails = {};
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("json")) {
    try {
      const data = (await response.json()) as unknown;
      if (data && typeof data === "object") problem = data as ProblemDetails;
    } catch {
      // Malformed body: fall back to a generic message for the status.
    }
  }
  return new ApiError(response.status, problem);
}

async function parseBody<T>(response: Response): Promise<T> {
  if (response.status === 204 || response.status === 205) return undefined as T;
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("json")) {
    const text = await response.text();
    return (text === "" ? undefined : text) as T;
  }
  const text = await response.text();
  return (text === "" ? undefined : JSON.parse(text)) as T;
}

let refreshInFlight: Promise<boolean> | null = null;

/** Calls `POST /auth/refresh` once; concurrent callers share the same attempt. */
export function refreshSession(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = send("/auth/refresh", { method: "POST", skipRefresh: true })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await send(path, options);
  if (response.ok) return parseBody<T>(response);

  const error = await parseProblem(response);
  if (response.status !== 401 || error.code !== "token_expired" || options.skipRefresh) {
    throw error;
  }

  const refreshed = await refreshSession();
  if (!refreshed) {
    unauthenticatedHandler();
    throw error;
  }

  const retry = await send(path, options);
  if (retry.ok) return parseBody<T>(retry);
  const retryError = await parseProblem(retry);
  if (retry.status === 401) unauthenticatedHandler();
  throw retryError;
}

export const api = {
  get: <T>(path: string, query?: Record<string, QueryValue>, options?: Omit<RequestOptions, "method" | "query">) =>
    apiRequest<T>(path, { ...options, method: "GET", query }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "POST", body }),
  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "PUT", body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "PATCH", body }),
  delete: <T = void>(path: string, options?: Omit<RequestOptions, "method">) =>
    apiRequest<T>(path, { ...options, method: "DELETE" }),
};

/** User-facing message for any thrown value. */
export function errorMessage(error: unknown): string {
  if (isApiError(error)) return error.detail;
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong. Please try again.";
}
