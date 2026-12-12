import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NotificationsPage from "@/app/student/notifications/page";
import StudentDashboardPage from "@/app/student/dashboard/page";
import {
  formatIST,
  notificationsPaused,
  pauseNotifications,
  relativeTime,
  resumeNotifications,
  safeLink,
  useUnreadCount,
  type AppNotification,
} from "@/lib/api/notifications";
import type { MeOut, PhaseProgress } from "@/lib/api/types";
import { NotificationBell, badgeText } from "./notification-bell";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/student/dashboard",
  useRouter: () => ({ replace: vi.fn(), push }),
  useSearchParams: () => new URLSearchParams(),
}));

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  push.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  document.cookie = "csrf_token=test-csrf";
  resumeNotifications();
});
afterEach(() => vi.unstubAllGlobals());

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
}

const note = (id: string, over: Partial<AppNotification> = {}): AppNotification => ({
  id,
  type: "phase_unlocked",
  title: `Notification ${id}`,
  body: `Body ${id}`,
  link_path: "/student/phase-2",
  phase: 2,
  created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
  read_at: null,
  read: false,
  ...over,
});

/** A tiny in-memory notifications API mirroring the backend contract. */
function serveNotifications(initial: AppNotification[]) {
  const store = initial.map((n) => ({ ...n }));
  const unread = () => store.filter((n) => !n.read).length;
  fetchMock.mockImplementation((input: string, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const path = url.pathname.replace("/api/v1", "");
    const method = init?.method ?? "GET";
    if (path === "/notifications/unread-count") return Promise.resolve(json({ unread_count: unread() }));
    if (path === "/notifications" && method === "GET") {
      const status = url.searchParams.get("status") ?? "all";
      const limit = Number(url.searchParams.get("limit") ?? 20);
      const before = url.searchParams.get("before");
      let rows = store.filter((n) => (status === "unread" ? !n.read : status === "read" ? n.read : true));
      if (before) rows = rows.slice(rows.findIndex((n) => n.id === before) + 1);
      const page = rows.slice(0, limit);
      return Promise.resolve(json({ items: page, unread_count: unread(), next_cursor: rows.length > limit ? page[page.length - 1].id : null }));
    }
    if (path === "/notifications/read-all" && method === "POST") {
      const updated = unread();
      store.forEach((n) => Object.assign(n, { read: true, read_at: new Date().toISOString() }));
      return Promise.resolve(json({ updated, unread_count: 0 }));
    }
    const m = path.match(/^\/notifications\/([^/]+)\/read$/);
    if (m && method === "POST") {
      const n = store.find((x) => x.id === m[1]);
      if (!n) return Promise.resolve(json({ detail: "Notification not found." }, 404));
      Object.assign(n, { read: true, read_at: new Date().toISOString() });
      return Promise.resolve(json({ notification: n, unread_count: unread() }));
    }
    return Promise.resolve(json({}, 404));
  });
  return store;
}

const calls = (pred: (url: string, init?: RequestInit) => boolean) =>
  fetchMock.mock.calls.filter(([u, i]) => pred(String(u), i as RequestInit | undefined));

describe("NotificationBell", () => {
  it("shows the unread count and the latest notifications, newest first", async () => {
    serveNotifications([note("a"), note("b", { read: true, read_at: "2026-11-27T10:00:00Z" }), note("c")]);
    render(<NotificationBell />, { wrapper });
    const bell = await screen.findByRole("button", { name: "Notifications, 2 unread" });
    expect(screen.getByTestId("notification-badge")).toHaveTextContent("2");
    fireEvent.click(bell);
    const list = await screen.findByRole("list", { name: "Recent notifications" });
    expect(within(list).getAllByRole("button").map((b) => b.textContent)).toEqual([
      expect.stringContaining("Notification a"),
      expect.stringContaining("Notification b"),
      expect.stringContaining("Notification c"),
    ]);
    expect(within(list).getAllByText("Unread")).toHaveLength(2);
    expect(screen.getByRole("link", { name: /View all notifications/ })).toHaveAttribute("href", "/student/notifications");
  });

  it("opening a notification marks it read and follows its link", async () => {
    serveNotifications([note("a")]);
    render(<NotificationBell />, { wrapper });
    fireEvent.click(await screen.findByRole("button", { name: "Notifications, 1 unread" }));
    fireEvent.click(await screen.findByRole("button", { name: /Notification a/ }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/student/phase-2"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Notifications" })).toBeInTheDocument());
    const [[, init]] = calls((u, i) => u.includes("/notifications/a/read") && i?.method === "POST");
    expect(new Headers(init?.headers).get("X-CSRF-Token")).toBe("test-csrf");
    expect(screen.queryByTestId("notification-badge")).not.toBeInTheDocument();
  });

  it("mark all as read clears the badge", async () => {
    serveNotifications([note("a"), note("b")]);
    render(<NotificationBell />, { wrapper });
    fireEvent.click(await screen.findByRole("button", { name: "Notifications, 2 unread" }));
    fireEvent.click(await screen.findByRole("button", { name: /Mark all as read/ }));
    await waitFor(() => expect(screen.queryByTestId("notification-badge")).not.toBeInTheDocument());
    expect(calls((u, i) => u.includes("/notifications/read-all") && i?.method === "POST")).toHaveLength(1);
  });

  it("shows an empty state and no badge when there are no notifications", async () => {
    serveNotifications([]);
    render(<NotificationBell />, { wrapper });
    fireEvent.click(await screen.findByRole("button", { name: "Notifications" }));
    expect(await screen.findByText("No notifications yet")).toBeInTheDocument();
    expect(screen.queryByTestId("notification-badge")).not.toBeInTheDocument();
  });

  it("caps the badge text", () => {
    expect(badgeText(7)).toBe("7");
    expect(badgeText(120)).toBe("99+");
  });
});

describe("Notifications page", () => {
  it("filters by read state, marks one as read and loads older pages", async () => {
    const many = Array.from({ length: 23 }, (_, i) => note(`n${i}`, { title: `Item ${i}`, read: i % 2 === 1, read_at: i % 2 ? "2026-11-27T10:00:00Z" : null }));
    serveNotifications(many);
    render(<NotificationsPage />, { wrapper });
    expect(await screen.findByRole("heading", { name: "Notifications" })).toBeInTheDocument();
    const all = await screen.findByRole("list", { name: "All notifications" });
    expect(within(all).getAllByRole("listitem")).toHaveLength(20);
    fireEvent.click(screen.getByRole("button", { name: "Load older notifications" }));
    await waitFor(() => expect(within(screen.getByRole("list", { name: "All notifications" })).getAllByRole("listitem")).toHaveLength(23));
    expect(calls((u) => u.includes("before=n19"))).toHaveLength(1);
    expect(screen.getByText("You have reached the oldest notification.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Unread/ }));
    const unread = await screen.findByRole("list", { name: "Unread notifications" });
    expect(within(unread).getAllByRole("listitem")).toHaveLength(12);
    fireEvent.click(within(unread).getByRole("button", { name: 'Mark "Item 0" as read' }));
    await waitFor(() => expect(screen.getByText("11 unread")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /^Read/ }));
    const read = await screen.findByRole("list", { name: "Read notifications" });
    expect(within(read).getByText("Item 0")).toBeInTheDocument();
  });

  it("mark all as read empties the unread filter", async () => {
    serveNotifications([note("a"), note("b")]);
    render(<NotificationsPage />, { wrapper });
    expect(await screen.findByText("2 unread")).toBeInTheDocument(); // button enabled once the count is known
    fireEvent.click(screen.getByRole("button", { name: /Mark all as read/ }));
    await waitFor(() => expect(screen.getByText("No unread notifications")).toBeInTheDocument());
    expect(calls((u, i) => u.includes("/notifications/read-all") && i?.method === "POST")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /^Unread/ }));
    expect(await screen.findByText("You're all caught up")).toBeInTheDocument();
  });

  it("shows the empty state for a new account", async () => {
    serveNotifications([]);
    render(<NotificationsPage />, { wrapper });
    expect(await screen.findByText("No notifications yet")).toBeInTheDocument();
  });
});

describe("helpers", () => {
  it("formats times in India Standard Time and relative labels", () => {
    expect(formatIST("2026-11-28T08:30:00Z")).toMatch(/28 Nov 2026, 2:00\s?pm/i);
    const now = Date.parse("2026-11-28T08:30:00Z");
    expect(relativeTime("2026-11-28T08:29:40Z", now)).toBe("Just now");
    expect(relativeTime("2026-11-28T08:20:00Z", now)).toBe("10 min ago");
    expect(relativeTime("2026-11-28T05:30:00Z", now)).toBe("3 h ago");
    expect(relativeTime("2026-11-27T08:00:00Z", now)).toBe("Yesterday");
  });

  it("only follows app-relative links", () => {
    expect(safeLink("/student/phase-1")).toBe("/student/phase-1");
    expect(safeLink("//evil.example")).toBeNull();
    expect(safeLink("https://evil.example")).toBeNull();
    expect(safeLink(null)).toBeNull();
    // Old Phase 4 module links (stored in earlier notifications) open the module's new place,
    // including the section anchor that a followed redirect would lose (G3).
    expect(safeLink("/student/phase-4/speaking")).toBe("/student/phase-4/communication/foundations#speaking");
    expect(safeLink("/student/phase-4/professional")).toBe("/student/phase-4/communication/foundations#professional");
    expect(safeLink("/student/phase-4/introduction")).toBe("/student/phase-4/communication/introduction");
    expect(safeLink("/student/phase-4/interview")).toBe("/student/phase-4/interview");
    expect(safeLink("/student/phase-4")).toBe("/student/phase-4");
  });
});

describe("Student dashboard", () => {
  const me = {
    id: "s1",
    email: "student@example.com",
    full_name: "Asha Test",
    role: "student",
    status: "active",
    student: {
      is_minor: false,
      guardian_consent_status: null,
      onboarding_completed: true,
      admission_status: "admitted",
      current_phase: 2,
      mentor: { id: "m1", full_name: "Mentor Person" },
    },
  } as unknown as MeOut;
  const phase = (n: 1 | 2 | 3 | 4, status: string): PhaseProgress =>
    ({
      phase_number: n,
      name: ["Core Skills", "Process Management", "Digital Footprint", "Communication"][n - 1],
      status,
      progress_pct: status === "completed" ? 100 : 0,
      unlocked_at: status === "locked" ? null : "2026-11-20T10:00:00Z",
      due_at: null,
      submitted_at: null,
      completed_at: status === "completed" ? "2026-11-22T10:00:00Z" : null,
      requirements: [],
      allowed_actions: [],
      accessible: status !== "locked",
    }) as PhaseProgress;

  it("has no mentor section and shows real notifications and the journey summary", async () => {
    const phases = [phase(1, "completed"), phase(2, "in_progress"), phase(3, "locked"), phase(4, "locked")];
    const store = serveNotifications([note("a", { title: "Phase 2 · Process Management is now open" })]);
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((input: string, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/me")) return Promise.resolve(json(me));
      if (url.endsWith("/student/phases")) return Promise.resolve(json(phases));
      if (url.endsWith("/student/dashboard"))
        return Promise.resolve(json({ me, phases, next_action: { label: "Continue Phase 2", href: "/student/phase-2" }, selected_role: null }));
      return base(input, init);
    });
    render(<StudentDashboardPage />, { wrapper });
    expect(await screen.findByRole("heading", { name: "Welcome back, Asha" })).toBeInTheDocument();
    const recent = await screen.findByRole("list", { name: "Latest notifications" });
    expect(within(recent).getByText("Phase 2 · Process Management is now open")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Journey summary" })).toBeInTheDocument();
    expect(screen.queryByText(/mentor/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Mentor Person")).not.toBeInTheDocument();
    expect(store).toHaveLength(1);
  });
});

describe("sign-out race (bell polling)", () => {
  const unreadCalls = () => calls((u) => u.includes("/notifications/unread-count")).length;

  it("pausing stops requests, clears the badge, and sign-in resumes polling", async () => {
    serveNotifications([note("a"), note("b")]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const w = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    render(<NotificationBell />, { wrapper: w });
    await screen.findByRole("button", { name: "Notifications, 2 unread" });
    const before = unreadCalls();

    pauseNotifications(client); // what sign-out does before revoking the session
    expect(notificationsPaused()).toBe(true);
    await waitFor(() => expect(screen.queryByTestId("notification-badge")).not.toBeInTheDocument());
    // A poll tick, a focus refetch or a global invalidation after sign-out sends nothing.
    await client.refetchQueries({ queryKey: ["notifications"] });
    await client.invalidateQueries({ queryKey: ["notifications"] });
    expect(unreadCalls()).toBe(before);
    const query = client.getQueryCache().find({ queryKey: ["notifications", "unread"] })!;
    const observer = query.observers[0];
    const interval = observer.options.refetchInterval as (q: typeof query) => number | false;
    expect(interval(query)).toBe(false);

    resumeNotifications(); // what a successful sign-in does
    expect(interval(query)).toBe(30_000);
    await client.refetchQueries({ queryKey: ["notifications"] });
    expect(unreadCalls()).toBe(before + 1);
    expect(await screen.findByRole("button", { name: "Notifications, 2 unread" })).toBeInTheDocument();
  });

  it("an expected 401 (session ended) shows no badge and no error", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(json({ code: "unauthenticated", detail: "Please sign in." }, 401)));
    const { result } = renderHook(() => useUnreadCount(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBe(0);
    expect(result.current.isError).toBe(false);
  });

  it("genuine server errors are not hidden", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(json({ code: "internal_error", detail: "Boom" }, 500)));
    const { result } = renderHook(() => useUnreadCount(), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect((result.current.error as { status?: number }).status).toBe(500);
  });
});
