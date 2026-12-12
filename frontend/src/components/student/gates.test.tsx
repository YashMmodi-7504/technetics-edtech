import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StudentDashboardPage from "@/app/student/dashboard/page";
import { useNavSections } from "@/components/layout/nav";
import type { AdmissionStatus, MeOut, PhaseProgress } from "@/lib/api/types";
import { AdmittedOnly, hasPassedAdmission } from "./gates";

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

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function me(status: AdmissionStatus): MeOut {
  return {
    id: "s1",
    email: "student@example.com",
    full_name: "Asha Test",
    role: "student",
    status: "active",
    student: {
      is_minor: false,
      guardian_consent_status: null,
      onboarding_completed: true,
      admission_status: status,
      current_phase: status === "completed" ? 4 : status === "admitted" ? 1 : null,
      mentor: null,
    },
  } as MeOut;
}

const phase = (n: 1 | 2 | 3 | 4, status: string): PhaseProgress =>
  ({
    phase_number: n,
    name: ["Core Skills", "Process Management", "Digital Footprint", "Communication"][n - 1],
    status,
    progress_pct: status === "completed" ? 100 : 0,
    unlocked_at: null,
    due_at: null,
    submitted_at: null,
    completed_at: status === "completed" ? "2026-11-22T10:00:00Z" : null,
    requirements: [],
    allowed_actions: [],
    accessible: status !== "locked",
    access_policy: "sequential",
  }) as PhaseProgress;
const ALL_DONE = ([1, 2, 3, 4] as const).map((n) => phase(n, "completed"));

/** Routes GET /me, /student/phases and /student/dashboard to the given student state. */
function serve(status: AdmissionStatus) {
  const phases = status === "completed" ? ALL_DONE : status === "admitted" ? [phase(1, "in_progress"), phase(2, "locked"), phase(3, "locked"), phase(4, "locked")] : [];
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith("/me")) return Promise.resolve(json(me(status)));
    if (url.endsWith("/student/phases")) return Promise.resolve(json(phases));
    if (url.endsWith("/student/dashboard"))
      return Promise.resolve(
        json({
          me: me(status),
          phases,
          next_action:
            status === "completed"
              ? { label: "Job Ready: all four phases are complete", href: "/student/progress" }
              : { label: "Continue Phase 1: Core Skills", href: "/student/phase-1" },
          selected_role: null,
        }),
      );
    return Promise.resolve(json({}, 404));
  });
}

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
}

describe("completed (Job Ready) enrolments", () => {
  it("count as having passed admission; other states do not", () => {
    expect(hasPassedAdmission(me("admitted"))).toBe(true);
    expect(hasPassedAdmission(me("completed"))).toBe(true);
    for (const s of ["applied", "on_hold", "rejected", "withdrawn", null] as AdmissionStatus[]) {
      expect(hasPassedAdmission(me(s))).toBe(false);
    }
  });

  it("can open phase content (no awaiting-admission message)", async () => {
    serve("completed");
    render(<AdmittedOnly>phase content</AdmittedOnly>, { wrapper });
    expect(await screen.findByText("phase content")).toBeInTheDocument();
    expect(screen.queryByText("Awaiting admission")).not.toBeInTheDocument();
  });

  it("shows the Job Ready banner and the completed next step on the dashboard", async () => {
    serve("completed");
    render(<StudentDashboardPage />, { wrapper });
    expect(await screen.findByText("Job Ready: all four phases are complete", { selector: "h2" })).toBeInTheDocument();
    expect(screen.getByText(/it is not a guarantee of employment/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View your journey" })).toHaveAttribute("href", "/student/progress");
    expect(screen.queryByText("Awaiting admission")).not.toBeInTheDocument();
  });

  it("keeps all four phases unlocked in the sidebar", async () => {
    serve("completed");
    const { result } = renderHook(() => useNavSections("student", me("completed")), { wrapper });
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith("/student/phases"))).toBe(true));
    await waitFor(() => {
      const items = result.current.find((s) => s.heading === "Phases")!.items.filter((i) => /^\d · /.test(i.label));
      expect(items).toHaveLength(4);
      expect(items.every((i) => !i.locked)).toBe(true);
    });
  });
});

describe("students who have not passed admission are unchanged", () => {
  it.each([
    ["applied", "Awaiting admission"],
    ["on_hold", "Your application is on hold"],
    ["rejected", "Application not accepted"],
  ] as const)("%s sees '%s' instead of phase content", async (status, title) => {
    serve(status);
    render(<AdmittedOnly>phase content</AdmittedOnly>, { wrapper });
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.queryByText("phase content")).not.toBeInTheDocument();
  });

  it("applied students see every phase locked until admission", () => {
    serve("applied");
    const { result } = renderHook(() => useNavSections("student", me("applied")), { wrapper });
    const items = result.current.find((s) => s.heading === "Phases")!.items.filter((i) => /^\d · /.test(i.label));
    expect(items.every((i) => i.locked && i.lockedReason === "Unlocks after admission")).toBe(true);
    expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith("/student/phases"))).toBe(false);
  });
});
