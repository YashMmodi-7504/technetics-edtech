import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Phase1Step, ValidationReport } from "@/lib/api/phase1";
import { CopyPrompt, StepCard, ValidationReportView } from "./shared";

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(), dismiss: vi.fn() } }));

const PROMPT = "Analyse the attached job research document line by line.";

describe("CopyPrompt", () => {
  it("copies the exact prompt text to the clipboard", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    render(<CopyPrompt title="Master Prompt 2" text={PROMPT} />);
    expect(screen.getByText(PROMPT)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /copy prompt/i }));
    expect(writeText).toHaveBeenCalledWith(PROMPT);
    expect(await screen.findByRole("button", { name: /copied/i })).toBeInTheDocument();
  });

  it("tells the student which profile fields are missing", () => {
    render(<CopyPrompt title="Master Prompt 1" text="My name is [Name]." missing={["Branch", "College Name"]} />);
    expect(screen.getByText(/missing: Branch, College Name/)).toBeInTheDocument();
  });
});

const report: ValidationReport = {
  validator_version: "p1-pdf-1.0",
  decision: "rejected",
  page_count: 12,
  summary: { roles_expected: 2, roles_found: 1, roles_passed: 0, records_complete: 1, roles_with_analysis: 0 },
  roles: [
    {
      sequence: 1,
      title: "Test Role 1",
      found: true,
      page: 1,
      records_total: 2,
      records_complete: 1,
      passed: false,
      issues: ["Role 1 record 2 is missing: Key Skills."],
      skills: ["Skill A", "Skill B", "Skill C"],
      tools: ["Tool A", "Tool B", "Tool C", "Tool D", "Tool E"],
      records: [
        { record: 1, page: 1, company: "Test Company 1", job_title: "T", description_chars: 80, key_skills_present: true, missing: [], complete: true, duplicate: false },
        { record: 2, page: 2, company: "Test Company 2", job_title: "T", description_chars: 80, key_skills_present: false, missing: ["key_skills"], complete: false, duplicate: false },
      ],
    },
    { sequence: 2, title: null, found: false, page: null, records_total: 0, records_complete: 0, passed: false, issues: [], records: [] },
  ],
  errors: [],
  warnings: [],
};

describe("ValidationReportView", () => {
  it("shows what to fix, per role and per record", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ValidationReportView
          report={report}
          errors={[
            { code: "record_incomplete", message: "Role 1, record 2 (page 2) is missing: Key Skills." },
            { code: "role_missing", message: "Role 2 “Test Role 2” was not found." },
          ]}
          warnings={[{ code: "duplicate_across_roles", message: "A record also appears under role 1." }]}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByText("What to fix (2)")).toBeInTheDocument();
    expect(screen.getByText("Warnings (1)")).toBeInTheDocument();
    expect(screen.getByText("1 / 2", { selector: "dd" })).toBeInTheDocument();
    const row2 = screen.getByText("Heading not found").closest("tr");
    expect(row2).not.toBeNull();
    expect(within(row2 as HTMLElement).getByText("Not found")).toBeInTheDocument();
    expect(screen.getByText(/Listing 2 \(page 2, Test Company 2\): missing Key Skills/)).toBeInTheDocument();
    const row1 = screen.getByText("Test Role 1").closest("tr") as HTMLElement;
    expect(within(row1).getByText("3 / 5 · 5 / 5")).toBeInTheDocument();
    const analysis = screen.getByText("Skills & tools analysis").closest("div") as HTMLElement;
    expect(within(analysis).getByText("0 / 2")).toBeInTheDocument();
    expect(screen.getByText(/No AI is used/)).toBeInTheDocument();
  });
});

function step(overrides: Partial<Phase1Step>): Phase1Step {
  return {
    number: 2, key: "roles_discovered", title: "Discover your 20 eligible job roles", completion: "self",
    instructions: ["Copy Master Prompt 1."], completed: false, completed_at: null, prompt: null, ...overrides,
  };
}

function renderStep(s: Phase1Step) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ol>
        <StepCard step={s} current={false} editable />
      </ol>
    </QueryClientProvider>,
  );
}

describe("StepCard", () => {
  it("steps 2 and 9 are a single 'completed this step' checkbox", () => {
    renderStep(step({}));
    expect(screen.getByRole("checkbox", { name: "I have completed this step." })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("step 7 asks about research for all 20 roles", () => {
    renderStep(step({ number: 7, key: "all_roles_researched", title: "Repeat for all 20 roles" }));
    expect(screen.getByRole("checkbox", { name: "I have completed research for all 20 roles." })).toBeInTheDocument();
  });

  it("step 10 has no checkbox: it completes only when the PDF is validated and saved", () => {
    renderStep(step({ number: 10, key: "pdf_upload", title: "Upload one consolidated PDF", completion: "auto" }));
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByText(/when your PDF passes validation and its information is saved/)).toBeInTheDocument();
  });
});
