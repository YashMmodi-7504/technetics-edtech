import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StudentDashboardPage from "@/app/student/dashboard/page";
import { useNavSections, useStudentPhases } from "@/components/layout/nav";
import { PhaseStepper } from "@/components/shared/phase-stepper";
import { AllPhasesOpenNotice } from "@/components/student/all-phases-open-notice";
import { JourneySummaryCard } from "@/components/student/journey";
import type { MeOut, PhaseProgress } from "@/lib/api/types";
import { canOpenPhase, isOpenedEarly } from "@/lib/phase-access";

/**
 * Temporary all-phase access (PHASE_ACCESS_POLICY=open on the server): every phase can be opened,
 * nothing is shown as locked, and nothing is shown as completed. Sequential mode keeps its locks.
 */

vi.mock("next/navigation", () => ({
  usePathname: () => "/student/dashboard",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

const ME = {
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
    admission_mode: "automatic",
    current_phase: 1,
    mentor: null,
  },
} as MeOut;

type Policy = "sequential" | "open";
const NAMES = ["Core Skills", "Process Management", "Digital Footprint", "Communication"];

/** A newly admitted student: Phase 1 in progress, Phases 2-4 locked in the sequence. */
function phases(policy: Policy, withAccess = true): PhaseProgress[] {
  return ([1, 2, 3, 4] as const).map(
    (n) =>
      ({
        phase_number: n,
        name: NAMES[n - 1],
        status: n === 1 ? "in_progress" : "locked",
        progress_pct: 0,
        unlocked_at: n === 1 ? "2026-12-01T10:00:00Z" : null,
        due_at: null,
        submitted_at: null,
        completed_at: null,
        requirements: [],
        allowed_actions: [],
        ...(withAccess ? { accessible: n === 1 || policy === "open", access_policy: policy } : {}),
      }) as PhaseProgress,
  );
}

function serve(policy: Policy) {
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith("/me")) return Promise.resolve(json(ME));
    if (url.endsWith("/student/phases")) return Promise.resolve(json(phases(policy)));
    if (url.endsWith("/student/dashboard"))
      // The dashboard API has no access fields: the page takes them from /student/phases.
      return Promise.resolve(
        json({ me: ME, phases: phases(policy, false), next_action: { label: "Continue Phase 1: Core Skills", href: "/student/phase-1" }, selected_role: null }),
      );
    return Promise.resolve(new Response("{}", { status: 404 }));
  });
}

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
}

/** The sidebar's phase items once the server's access decision has loaded (not the loading state). */
async function sidebarPhases() {
  const { result } = renderHook(() => ({ nav: useNavSections("student", ME), phases: useStudentPhases(true) }), { wrapper });
  await waitFor(() => expect(result.current.phases.isSuccess).toBe(true));
  const items = result.current.nav.find((s) => s.heading === "Phases")!.items.filter((i) => /^\d · /.test(i.label));
  expect(items).toHaveLength(4);
  return items;
}

describe("phase access helpers", () => {
  it("follow the server's decision and fall back to the sequential rule", () => {
    expect(canOpenPhase({ status: "locked", accessible: true })).toBe(true);
    expect(canOpenPhase({ status: "in_progress", accessible: false })).toBe(false);
    expect(canOpenPhase({ status: "locked" })).toBe(false);
    expect(canOpenPhase({ status: "in_progress" })).toBe(true);
    expect(canOpenPhase(undefined)).toBe(false);
    expect(isOpenedEarly({ status: "locked", accessible: true })).toBe(true);
    expect(isOpenedEarly({ status: "locked" })).toBe(false);
    expect(isOpenedEarly({ status: "completed", accessible: true })).toBe(false);
  });
});

describe("sidebar", () => {
  it("shows all four phases unlocked under the all-phase access policy, none completed", async () => {
    serve("open");
    const items = await sidebarPhases();
    expect(items.every((i) => !i.locked)).toBe(true);
    expect(items.map((i) => i.href)).toEqual(["/student/phase-1", "/student/phase-2", "/student/phase-3", "/student/phase-4"]);
    expect(items.some((i) => i.done)).toBe(false);
  });

  it("keeps Phases 2-4 locked with the prerequisite reason under the sequential policy", async () => {
    serve("sequential");
    const items = await sidebarPhases();
    expect(items.map((i) => i.locked)).toEqual([false, true, true, true]);
    expect(items[2].lockedReason).toBe("Unlocks when Phase 2 is completed");
  });
});

describe("dashboard", () => {
  it("lets every phase card be opened under the all-phase access policy", async () => {
    serve("open");
    render(<StudentDashboardPage />, { wrapper });
    for (const [n, name] of [[2, "Process Management"], [3, "Digital Footprint"], [4, "Communication"]] as const) {
      const card = await screen.findByRole("article", { name: `Phase ${n}: ${name}, Open` });
      expect(within(card).getByRole("link", { name: "Open phase" })).toHaveAttribute("href", `/student/phase-${n}`);
      expect(within(card).queryByText(/Unlocks when/)).not.toBeInTheDocument();
      expect(within(card).queryByRole("button", { name: /Locked/ })).not.toBeInTheDocument();
    }
    expect(screen.getByRole("article", { name: "Phase 1: Core Skills, In progress" })).toBeInTheDocument();
    expect(screen.queryByText("Completed")).not.toBeInTheDocument();
  });

  it("keeps the locked cards under the sequential policy", async () => {
    serve("sequential");
    render(<StudentDashboardPage />, { wrapper });
    const card = await screen.findByRole("article", { name: "Phase 3: Digital Footprint, Locked" });
    expect(within(card).getByRole("button", { name: /Locked/ })).toBeDisabled();
    expect(within(card).getByText("Unlocks when Phase 2 is completed.")).toBeInTheDocument();
    expect(within(card).queryByRole("link")).not.toBeInTheDocument();
  });
});

describe("stepper, journey summary and phase-page notice", () => {
  it("show phases opened early as open, with their real 0% progress", () => {
    render(<PhaseStepper phases={phases("open")} />);
    const steps = within(screen.getByRole("list", { name: "Programme phases" })).getAllByRole("listitem");
    expect(steps[2]).toHaveTextContent("Open · 0%");
    expect(steps[2]).not.toHaveTextContent("Locked");
    expect(steps[0]).toHaveTextContent("In progress · 0%");
  });

  it("keep locked phases locked in sequential mode", () => {
    render(<PhaseStepper phases={phases("sequential")} />);
    const steps = within(screen.getByRole("list", { name: "Programme phases" })).getAllByRole("listitem");
    expect(steps[2]).toHaveTextContent("Locked");
    expect(steps[2]).not.toHaveTextContent("%");
  });

  it("journey summary says Open now instead of waiting for the previous phase", () => {
    const { rerender } = render(<JourneySummaryCard phases={phases("open")} />);
    expect(screen.getAllByText("Open now")).toHaveLength(3);
    expect(screen.queryByText("Opens after the previous phase")).not.toBeInTheDocument();
    rerender(<JourneySummaryCard phases={phases("sequential")} />);
    expect(screen.getAllByText("Opens after the previous phase")).toHaveLength(3);
  });

  it("the phase-page notice appears only under the all-phase access policy", () => {
    const { rerender } = render(<AllPhasesOpenNotice policy="open" />);
    expect(screen.getByText(/All four phases are open/)).toBeInTheDocument();
    rerender(<AllPhasesOpenNotice policy="sequential" />);
    expect(screen.queryByText(/All four phases are open/)).not.toBeInTheDocument();
  });
});
