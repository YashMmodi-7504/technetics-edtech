import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { PhaseProgress } from "@/lib/api/types";
import { JourneyHero, JourneySummaryCard, NextStepCard, PhaseCard, PreferredRoleCard } from "./journey";

const phase = (n: 1 | 2 | 3 | 4, status: PhaseProgress["status"], pct = 0): PhaseProgress =>
  ({
    phase_number: n,
    name: ["Core Skills", "Process Management", "Digital Footprint", "Communication"][n - 1],
    status,
    progress_pct: pct,
    unlocked_at: null,
    due_at: null,
    submitted_at: null,
    completed_at: null,
    requirements: [],
    allowed_actions: [],
  }) as PhaseProgress;

describe("PhaseCard", () => {
  it("shows a completed phase with its progress and a review link", () => {
    render(<PhaseCard phase={phase(1, "completed", 100)} accessible />);
    const card = screen.getByRole("article", { name: /Phase 1: Core Skills, Completed/ });
    expect(within(card).getByRole("progressbar", { name: "Phase 1 progress" })).toHaveAttribute("aria-valuenow", "100");
    expect(within(card).getByRole("link", { name: "Review phase" })).toHaveAttribute("href", "/student/phase-1");
  });

  it("offers Continue for the phase in progress", () => {
    render(<PhaseCard phase={phase(2, "in_progress", 38)} accessible />);
    expect(screen.getByText("38%")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Continue/ })).toHaveAttribute("href", "/student/phase-2");
  });

  it("never presents a locked phase as unlocked", () => {
    const { rerender } = render(<PhaseCard phase={phase(3, "locked")} accessible={false} />);
    expect(screen.getByText("Locked", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Locked/ })).toBeDisabled();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("Unlocks when Phase 2 is completed.")).toBeInTheDocument();
    // All-phase access policy (server says accessible): open, with no lock or prerequisite warning,
    // and still not presented as completed or in progress.
    rerender(<PhaseCard phase={phase(3, "locked")} accessible />);
    const card = screen.getByRole("article", { name: "Phase 3: Digital Footprint, Open" });
    expect(within(card).queryByText("Locked")).not.toBeInTheDocument();
    expect(within(card).queryByText(/Unlocks when/)).not.toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: /Locked/ })).not.toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "Open phase" })).toHaveAttribute("href", "/student/phase-3");
    expect(within(card).getByRole("progressbar", { name: "Phase 3 progress" })).toHaveAttribute("aria-valuenow", "0");
    expect(within(card).queryByText("Completed")).not.toBeInTheDocument();
    expect(within(card).queryByRole("link", { name: /Continue|Review phase/ })).not.toBeInTheDocument();
  });

  it("keeps the real status for phases the access policy does not open", () => {
    render(<PhaseCard phase={phase(1, "completed", 100)} accessible />);
    expect(screen.getByRole("article", { name: /Phase 1: Core Skills, Completed/ })).toBeInTheDocument();
  });
});

describe("NextStepCard and JourneyHero", () => {
  it("uses the server's next action route and the current phase's guidance", () => {
    render(<NextStepCard phase={phase(2, "in_progress")} label="Continue Phase 2: Process Management" href="/student/phases/2" jobReady={false} />);
    expect(screen.getByRole("heading", { name: "Continue Phase 2: Process Management" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Continue/ })).toHaveAttribute("href", "/student/phases/2");
    expect(screen.getByText(/all eight requirements are met/)).toBeInTheDocument();
  });

  it("derives overall progress only from the server's phase values", () => {
    render(
      <JourneyHero
        firstName="Asha"
        phases={[phase(1, "completed", 100), phase(2, "in_progress", 50), phase(3, "locked"), phase(4, "locked")]}
        jobReady={false}
      />,
    );
    expect(screen.getByRole("heading", { name: "Welcome back, Asha" })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Overall journey progress" })).toHaveAttribute("aria-valuenow", "38");
    expect(screen.getByText(/1 of 4 phases complete/)).toBeInTheDocument();
    expect(screen.getByText("Phase 2 of 4 · Process Management")).toBeInTheDocument();
  });
});

describe("JourneySummaryCard and PreferredRoleCard", () => {
  it("summarises each phase from the server data only, with no mentor section", () => {
    const done = { ...phase(1, "completed", 100), completed_at: "2026-11-20T10:00:00Z" };
    const open = {
      ...phase(2, "in_progress", 50),
      unlocked_at: "2026-11-21T10:00:00Z",
      requirements: [
        { code: "a", title: "A", met: true },
        { code: "b", title: "B", met: false },
      ],
    };
    render(<JourneySummaryCard phases={[done, open, phase(3, "locked"), phase(4, "locked")]} />);
    expect(screen.getByRole("heading", { name: "Journey summary" })).toBeInTheDocument();
    expect(screen.getByText(/^Completed 20 Nov 2026/)).toBeInTheDocument();
    expect(screen.getByText(/^Opened 21 Nov 2026/)).toBeInTheDocument();
    expect(screen.getByText("1/2 requirements met")).toBeInTheDocument();
    expect(screen.getAllByText("Opens after the previous phase")).toHaveLength(2);
    expect(screen.queryByText(/mentor/i)).not.toBeInTheDocument();
  });

  it("lists only the core skills the student actually chose", () => {
    render(<PreferredRoleCard role="Data Analyst" coreSkills={["SQL querying", "Data cleaning"]} action={null} />);
    expect(screen.getByText("Data Analyst")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["SQL querying", "Data cleaning"]);
  });

  it("explains how a preferred role is chosen when there is none yet", () => {
    render(<PreferredRoleCard role={null} coreSkills={[]} action={null} />);
    expect(screen.getByText(/choose your preferred role in Phase 1/)).toBeInTheDocument();
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
  });
});
