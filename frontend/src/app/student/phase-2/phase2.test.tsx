import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "@/lib/toast";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StateBadge, pctLabel } from "@/components/phase2/shared";
import Phase2OverviewPage from "./page";
import Phase2ProgressPage from "./progress/page";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/student/phase-2",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
// The admission gate is covered elsewhere; render its children directly here.
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(), dismiss: vi.fn() } }));
vi.mock("@/components/student/gates", () => ({ AdmittedOnly: ({ children }: { children: React.ReactNode }) => children }));

const fetchMock = vi.fn();
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("ResizeObserver", ResizeObserverStub); // jsdom lacks it; Radix dialogs may use it
});
afterEach(() => vi.unstubAllGlobals());

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const overview = (suggestions: unknown) => ({
  access_policy: "open",
  today: "2026-11-26",
  suggestions,
  active: null,
  archived_projects: 0,
  limits: { files_per_upload: 10, upload_total_mb: 100, tasks_per_cadence: 50, file_types: [] },
  completion: completion([0, 0, 0, 0, 0, 0, 0, 0]),
});

const CRITERIA: [string, string, number, string][] = [
  ["p2_active_project", "Active simulation project", 1, "Set up your industry simulation project."],
  ["p2_milestones", "Milestones in your active project", 3, "Add milestones."],
  ["p2_active_tasks", "Active tasks in your active project", 5, "Add tasks."],
  ["p2_daily_completion", "Daily task completed", 1, "Tick a daily task."],
  ["p2_weekly_completion", "Weekly task completed", 1, "Tick a weekly task."],
  ["p2_quarterly_completion", "Quarterly task completed", 1, "Tick a quarterly task."],
  ["p2_completed_periods", "Completed task periods (distinct)", 3, "Complete tasks in different periods."],
  ["p2_evidence_on_completed_task", "Evidence linked to a completed task", 1, "Link evidence to a completed task."],
];

function completion(current: number[], state?: string) {
  const criteria = CRITERIA.map(([code, title, target, hint], i) => ({
    code,
    title,
    target,
    current: current[i],
    met: current[i] >= target,
    hint: current[i] >= target ? null : hint,
  }));
  const met = criteria.filter((c) => c.met).length;
  const s = state ?? (met === criteria.length ? "ready" : "incomplete");
  return {
    status: s === "completed" ? "completed" : "in_progress",
    state: s,
    message: s === "completed" ? "Phase 2 is complete. Phase 3 is unlocked." : s === "ready" ? "All completion criteria are met." : `${met} of 8 completion criteria are met.`,
    met,
    total: criteria.length,
    criteria,
    completed_at: s === "completed" ? "2026-11-26T10:00:00Z" : null,
  };
}

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Phase2OverviewPage />
    </QueryClientProvider>,
  );
}

describe("Phase 2 overview", () => {
  it("offers Phase 1 suggestions without imposing them, and labels the example as an example", async () => {
    fetchMock.mockResolvedValue(
      json(200, overview({ preferred_role: { id: "r1", title: "Data Analyst" }, core_skills: ["SQL", "Python"], tools: [] })),
    );
    renderPage();
    expect(await screen.findByText("Data Analyst")).toBeInTheDocument();
    expect(screen.getByText("SQL · Python")).toBeInTheDocument();
    expect(screen.getByText(/only suggestions/)).toBeInTheDocument();
    expect(screen.getByText(/Example only/)).toBeInTheDocument();
    expect(screen.getByText(/All four phases are open/)).toBeInTheDocument();
    expect(screen.queryByText(/for testing/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /set up my project/i })).toHaveAttribute("href", "/student/phase-2/project");
  });

  it("works without a Phase 1 preferred role", async () => {
    fetchMock.mockResolvedValue(json(200, overview({ preferred_role: null, core_skills: [], tools: [] })));
    renderPage();
    expect(await screen.findByText(/enter the role you are preparing for yourself/)).toBeInTheDocument();
  });

  it("shows a locked panel when the server says Phase 2 is not accessible", async () => {
    fetchMock.mockResolvedValue(
      json(403, { status: 403, code: "phase_not_accessible", title: "Phase not accessible", detail: "Phase 2 is not open yet." }),
    );
    renderPage();
    expect(await screen.findByText("Phase 2 is locked")).toBeInTheDocument();
  });
});

describe("Phase 2 progress labels", () => {
  it("never invents a percentage when nothing was expected", () => {
    expect(pctLabel(0, 0, null)).toBe("Nothing expected");
    expect(pctLabel(3, 4, 75)).toBe("3 of 4 (75%)");
  });

  it("names late and missed states", () => {
    const { rerender } = render(<StateBadge state="done_late" />);
    expect(screen.getByText("Ticked late")).toBeInTheDocument();
    rerender(<StateBadge state="missed" />);
    expect(screen.getByText("Missed")).toBeInTheDocument();
  });
});

describe("Phase 2 completion (Progress page)", () => {
  const none = { preferred_role: null, core_skills: [], tools: [] };
  function renderProgress() {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Phase2ProgressPage />
      </QueryClientProvider>,
    );
  }

  it("shows every criterion with its target, actual count, status and what is missing", async () => {
    fetchMock.mockResolvedValue(json(200, { ...overview(none), completion: completion([1, 2, 5, 1, 0, 1, 2, 0]) }));
    renderProgress();
    const table = await screen.findByRole("table", { name: "Phase 2 completion criteria" });
    expect(within(table).getAllByRole("row")).toHaveLength(9);
    const milestones = screen.getByTestId("criterion-p2_milestones");
    expect(within(milestones).getByText("3")).toBeInTheDocument();
    expect(within(milestones).getByText("2")).toBeInTheDocument();
    expect(within(milestones).getByText("Not met")).toBeInTheDocument();
    expect(within(milestones).getByText("Add milestones.")).toBeInTheDocument();
    expect(within(screen.getByTestId("criterion-p2_active_tasks")).getByText("Met")).toBeInTheDocument();
    expect(screen.getByText("4 of 8 completion criteria are met.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Submit Phase 2/ })).toBeDisabled();
  });

  it("submits when every criterion is met, then refreshes to the completed state with Phase 3 unlocked", async () => {
    const user = userEvent.setup();
    let done = false;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/student/phase-2/submit") && init?.method === "POST") {
        done = true;
        return Promise.resolve(json(200, { completion: completion([1, 3, 5, 1, 1, 1, 3, 1], "completed") }));
      }
      return Promise.resolve(
        json(200, { ...overview(none), completion: done ? completion([1, 3, 5, 1, 1, 1, 3, 1], "completed") : completion([1, 3, 5, 1, 1, 1, 3, 1]) }),
      );
    });
    renderProgress();
    await user.click(await screen.findByRole("button", { name: /Submit Phase 2/ }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Submit Phase 2" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Phase 2 is complete. Phase 3 is unlocked."));
    expect(await screen.findByRole("link", { name: /Go to Phase 3/ })).toHaveAttribute("href", "/student/phase-3");
    expect(screen.getByText("Phase 2 is complete. Phase 3 is unlocked.")).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([u, i]) => String(u).endsWith("/submit") && (i as RequestInit)?.method === "POST")).toHaveLength(1);
  });

  it("shows the server's reason when submission is refused", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      Promise.resolve(
        url.endsWith("/submit") && init?.method === "POST"
          ? json(409, { status: 409, code: "phase_not_unlocked", title: "Conflict", detail: "Phase 2 is not unlocked in the phase sequence yet." })
          : json(200, { ...overview(none), completion: completion([1, 3, 5, 1, 1, 1, 3, 1]) }),
      ),
    );
    renderProgress();
    await user.click(await screen.findByRole("button", { name: /Submit Phase 2/ }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Submit Phase 2" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("not unlocked")));
    expect(screen.queryByRole("link", { name: /Go to Phase 3/ })).not.toBeInTheDocument();
  });
});
