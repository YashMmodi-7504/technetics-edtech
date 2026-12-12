import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Phase3Overview, SubmissionState } from "@/lib/api/phase3";
import LinksPage from "./links/page";
import InstructionsPage from "./page";

vi.mock("next/navigation", () => ({
  usePathname: () => "/student/phase-3/links",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/student/gates", () => ({ AdmittedOnly: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(), dismiss: vi.fn() } }));

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function overview(state: SubmissionState, valid: number, eligible = false): Phase3Overview {
  return {
    access_policy: "open",
    phase: { status: eligible ? "in_progress" : "locked", completed_at: null, completed_by_validation: false, eligible_for_completion: eligible },
    editable: state !== "completed",
    steps: [
      {
        number: 6, key: "linkedin_sharing", title: "Share your projects on LinkedIn", summary: "Post about each project.",
        instructions: ["Include the GitHub repository link in every project post."],
        examples: ["Example only - opening line: a short hook."],
        templates: [{ title: "LinkedIn post template", text: "🔗 GitHub repository: <GitHub repository link>" }],
        completed: false, completed_at: null,
      },
    ],
    statuses: {
      instruction_steps_completed: 0,
      instruction_steps_total: 6,
      links: { sql: { valid: Math.min(valid, 10), total: 10 }, python: { valid: Math.max(0, Math.min(valid - 10, 10)), total: 10 }, power_bi: { valid: Math.max(0, valid - 20), total: 10 } },
      links_valid: valid,
      links_total: 30,
      all_links_valid: valid === 30,
      phase_complete: state === "completed",
    },
    submission: {
      state,
      message: {
        links_incomplete: `${valid} of 30 links are valid. Add the rest to submit.`,
        ready_not_eligible: "All 30 links are validated. Phase 3 can be submitted once it is unlocked in the phase sequence (it is open for testing, not yet unlocked).",
        ready: "All 30 links are validated. Submit Phase 3.",
        completed: "Phase 3 is complete.",
      }[state],
    },
    problems: [],
    validation_note: "Links are checked for format and structure only. The platform does not visit GitHub, so it cannot confirm that a repository exists or is public.",
  };
}

const emptyRepos = { categories: { sql: Array(10).fill(null), python: Array(10).fill(null), power_bi: Array(10).fill(null) } };

function route(ov: Phase3Overview, repos: unknown = emptyRepos) {
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/student/phase-3")) return json(200, ov);
    if (url.endsWith("/student/phase-3/repositories")) return json(200, repos);
    return json(404, { status: 404, code: "not_found", title: "Not found" });
  });
}

function renderPage(page: React.ReactElement) {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{page}</QueryClientProvider>);
}

describe("Phase 3 GitHub links", () => {
  it("explains that only the link format is checked and that nothing is uploaded", async () => {
    route(overview("links_incomplete", 0));
    renderPage(<LinksPage />);
    expect(await screen.findByText(/We collect only your GitHub repository links/)).toBeInTheDocument();
    expect(screen.getByText(/does not visit GitHub/)).toBeInTheDocument();
    expect(await screen.findAllByLabelText(/GitHub repository URL/)).toHaveLength(30);
    expect(screen.queryByLabelText(/linkedin/i)).not.toBeInTheDocument();
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });

  it("shows the server's error on the row that failed", async () => {
    route(overview("links_incomplete", 0));
    const user = userEvent.setup();
    renderPage(<LinksPage />);
    await user.type(await screen.findByLabelText("SQL project 1: title"), "Retail KPIs");
    await user.type(screen.getByLabelText("SQL project 1: GitHub repository URL"), "https://github.com/example-student");
    fetchMock.mockResolvedValueOnce(
      json(422, {
        status: 422, code: "github_profile_link", title: "Validation failed", detail: "Paste the repository link, not your profile link.",
        errors: [{ field: "url", code: "github_profile_link", message: "Paste the repository link, not your profile link." }],
      }),
    );
    await user.click(screen.getAllByRole("button", { name: "Save" })[0]);
    expect(await screen.findByText("Paste the repository link, not your profile link.")).toBeInTheDocument();
    const put = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === "PUT") as [string, RequestInit];
    expect(put[0]).toBe("/api/v1/student/phase-3/repositories/sql/1");
    expect(JSON.parse(String(put[1].body))).toEqual({ title: "Retail KPIs", url: "https://github.com/example-student" });
  });

  it("keeps Submit disabled while the links are incomplete", async () => {
    route(overview("links_incomplete", 12));
    renderPage(<LinksPage />);
    expect(await screen.findByText(/12 of 30 links are valid/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Submit Phase 3/ })).toBeDisabled();
  });

  it("separates access from completion: validated but not unlocked cannot be submitted", async () => {
    route(overview("ready_not_eligible", 30));
    renderPage(<LinksPage />);
    expect(await screen.findByText(/open for testing, not yet unlocked/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Submit Phase 3/ })).toBeDisabled();
    expect(screen.getByText("Not unlocked in the sequence yet")).toBeInTheDocument();
    expect(screen.getByText("All 30 links validated")).toBeInTheDocument();
  });

  it("offers Submit only when the phase is ready and eligible", async () => {
    route(overview("ready", 30, true));
    renderPage(<LinksPage />);
    await waitFor(() => expect(screen.getByRole("button", { name: /Submit Phase 3/ })).toBeEnabled());
  });
});

describe("Phase 3 instructions", () => {
  it("shows guidance, labelled examples, copyable templates and an optional checkbox", async () => {
    route(overview("links_incomplete", 0));
    renderPage(<InstructionsPage />);
    expect(await screen.findByText("Share your projects on LinkedIn")).toBeInTheDocument();
    expect(screen.getByText(/Example only/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Copy template/ })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "I have completed this step." })).toBeInTheDocument();
    expect(screen.getByText("Instruction steps (optional)")).toBeInTheDocument();
  });
});
