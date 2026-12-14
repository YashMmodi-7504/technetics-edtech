import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_TOOLS, IP_BASE, IP_STEPS, PREPARE_STEPS, buildMasterPrompt, jobErrors } from "@/components/phase4/interview-prep/content";
import { InterviewPrepIntegration } from "@/components/phase4/section-b";
import type { Phase1Overview, Phase1Role, RoleListing } from "@/lib/api/phase1";
import type { InterviewJob, Phase4Overview } from "@/lib/api/phase4";
import { INTERVIEW_PREP_RELEASED, interviewPrepOpen } from "@/lib/interview-prep-guard";
import { toast } from "@/lib/toast";
import ApplyPage from "./apply/page";
import JobPage from "./job/page";
import InterviewPrepLayout from "./layout";
import LlmPage from "./llm/page";
import LandingPage from "./page";
import PreparePage from "./prepare/page";
import PromptPage from "./prompt/page";

const nav = vi.hoisted(() => ({ pathname: "/student/phase-4/interview-prep" }));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  usePathname: () => nav.pathname,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/student/gates", () => ({ AdmittedOnly: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(), dismiss: vi.fn() } }));

const fetchMock = vi.fn();
const calls: { method: string; url: string; body?: unknown }[] = [];

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const JOB: InterviewJob = {
  role: "AI Engineer",
  company: "Example Analytics",
  description: "Build and evaluate machine learning models.",
  details: "Two interview rounds.",
  link: "https://careers.example.org/jobs/1",
  updated_at: "2026-12-13T10:00:00Z",
};

let job: InterviewJob | null = null;
let editable = true;
const overview = () => ({ access_policy: "sequential", editable, modules: [], interview_job: job }) as unknown as Phase4Overview;

function phase1(patch: Partial<Phase1Overview> = {}): Phase1Overview {
  return {
    statuses: { data_saved: true },
    roles: { count: 20, limit: 20, researched: 20, findings_complete: 20, listings: 3 },
    preferred_role: { id: "r1", title: "Data Analyst" },
    core_skills: ["SQL", "Python", "Power BI"],
    ...patch,
  } as unknown as Phase1Overview;
}

/** Synthetic Phase 1 roles and listings (shapes of the real read-only endpoints). */
const ROLES = [
  { id: "r1", sequence: 1, title: "Data Analyst", is_preferred: true, listings_count: 2 },
  { id: "r2", sequence: 2, title: "Python Developer", is_preferred: false, listings_count: 1 },
  { id: "r3", sequence: 3, title: "Cloud Engineer", is_preferred: false, listings_count: 0 },
] as unknown as Phase1Role[];
const LISTINGS: Record<string, RoleListing[]> = {
  r1: [
    { id: "l1", listing_no: 1, company_name: "Example Analytics", job_title: "Junior Data Analyst", job_description: "Analyse sales data.", key_skills: "SQL, Python, Power BI", page_number: 3 },
    { id: "l2", listing_no: 2, company_name: "Sample Retail", job_title: "Data Analyst", job_description: "", key_skills: "Excel; SQL", page_number: 3 },
  ],
  r2: [{ id: "l3", listing_no: 1, company_name: "Demo Software", job_title: "Python Developer", job_description: "Build APIs.", key_skills: "Python, Django", page_number: 4 }],
};

function serve(roles: Phase1Role[] = ROLES) {
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body });
    if (url.endsWith("/student/phase-4/interview-prep/job")) {
      if (method === "PUT") {
        const b = body as Omit<InterviewJob, "updated_at">;
        if (b.role.trim() === "Server Refuses") return json(422, { status: 422, code: "invalid_link", title: "Invalid", detail: "Enter a full link.", errors: [{ field: "link", message: "Enter a full link." }] });
        job = { ...b, role: b.role.trim(), updated_at: "2026-12-13T10:00:00Z" };
      } else if (method === "DELETE") job = null;
      return json(200, overview());
    }
    if (url.endsWith("/student/phase-4")) return json(200, overview());
    if (url.endsWith("/student/phase-1")) return json(200, phase1());
    if (url.endsWith("/student/phase-1/roles")) return json(200, { items: roles, limit: 20 });
    const m = /\/student\/phase-1\/roles\/([^/]+)\/listings$/.exec(url);
    if (m) return json(200, { role: { id: m[1], sequence: 1, title: "x" }, items: LISTINGS[m[1]] ?? [] });
    return json(404, { status: 404, code: "not_found", title: "Not found" });
  });
}

function renderPage(page: React.ReactElement) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <InterviewPrepIntegration open>{page}</InterviewPrepIntegration>
    </QueryClientProvider>,
  );
}

const writes = () => calls.filter((c) => c.method !== "GET");

beforeEach(() => {
  nav.pathname = IP_BASE;
  calls.length = 0;
  job = null;
  editable = true;
  fetchMock.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.stubGlobal("fetch", fetchMock);
  serve();
});
afterEach(() => {
  // Only Step 1 may write, and only to its own endpoint. Nothing goes outside the platform API.
  expect(writes().filter((c) => !c.url.endsWith("/student/phase-4/interview-prep/job"))).toEqual([]);
  expect(calls.filter((c) => !c.url.includes("/api/v1/"))).toEqual([]);
  vi.unstubAllGlobals();
});

describe("release guard (hidden until G7)", () => {
  it("is closed: the release switch is off", () => {
    expect(INTERVIEW_PREP_RELEASED).toBe(false);
  });

  it("opens only on the development server with the preview variable, bound to 127.0.0.1", () => {
    const LOOPBACK = "http://127.0.0.1:3001";
    expect(interviewPrepOpen({})).toBe(false);
    expect(interviewPrepOpen({ NODE_ENV: "development", __NEXT_PRIVATE_ORIGIN: LOOPBACK })).toBe(false);
    expect(interviewPrepOpen({ NODE_ENV: "development", INTERVIEW_PREP_PREVIEW: "1", __NEXT_PRIVATE_ORIGIN: LOOPBACK })).toBe(true);
    expect(interviewPrepOpen({ NODE_ENV: "development", INTERVIEW_PREP_PREVIEW: "1", __NEXT_PRIVATE_ORIGIN: "http://localhost:3001" })).toBe(false);
    expect(interviewPrepOpen({ NODE_ENV: "production", INTERVIEW_PREP_PREVIEW: "1", __NEXT_PRIVATE_ORIGIN: LOOPBACK })).toBe(false);
  });

  it("makes every route a 404 while closed", () => {
    expect(() => InterviewPrepLayout({ children: null } as never)).toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
  });

  it("outside Interview Preparation, only the guarded Section B switch and the Step 1 API client refer to it", () => {
    const src = join(process.cwd(), "src");
    const own = [join(src, "app", "student", "phase-4", "interview-prep"), join(src, "components", "phase4", "interview-prep"), join(src, "lib", "interview-prep-guard.ts")];
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (own.some((o) => path === o || path.startsWith(o + sep))) continue;
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && readFileSync(path, "utf8").includes("interview-prep")) offenders.push(relative(src, path));
      }
    };
    walk(src);
    expect(offenders.sort()).toEqual(
      [
        join("app", "student", "phase-4", "interview", "layout.tsx"),
        join("app", "student", "phase-4", "layout.tsx"),
        join("components", "phase4", "section-b.tsx"),
        join("components", "phase4", "shared.tsx"),
        join("lib", "api", "phase4.ts"),
      ].sort(),
    );
  });
});

describe("five steps and navigation", () => {
  it("has exactly five steps, in order, at their routes", () => {
    expect(IP_STEPS.map((s) => [s.number, s.title, s.href])).toEqual([
      [1, "Add Your Job Opportunity", `${IP_BASE}/job`],
      [2, "Open Your Preferred LLM", `${IP_BASE}/llm`],
      [3, "Generate Your 100 Interview Questions", `${IP_BASE}/prompt`],
      [4, "Prepare for Your Interview", `${IP_BASE}/prepare`],
      [5, "Explore Companies and Apply", `${IP_BASE}/apply`],
    ]);
  });

  it("overview: the five steps, step tabs and Start at Step 1 when no job is saved", async () => {
    renderPage(<LandingPage />);
    const list = await screen.findByRole("list", { name: "Interview Preparation steps overview" });
    expect(within(list).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(IP_STEPS.map((s) => s.href));
    const tabs = screen.getByRole("navigation", { name: "Interview Preparation steps" });
    expect(within(tabs).getAllByRole("link").map((a) => a.textContent)).toEqual(["Overview", "1 · Your job", "2 · Open an LLM", "3 · 100 questions", "4 · Prepare", "5 · Apply"]);
    expect(screen.getByRole("link", { name: /Start: Step 1 · Add Your Job Opportunity/ })).toHaveAttribute("href", `${IP_BASE}/job`);
    expect(screen.getByText(/No job saved yet/)).toBeInTheDocument();
  });

  it("overview with a saved job: summary, a Step 1 tick and Continue at Step 2", async () => {
    job = JOB;
    renderPage(<LandingPage />);
    expect(await screen.findByText("AI Engineer")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Continue: Step 2/ })).toHaveAttribute("href", `${IP_BASE}/llm`);
    const tabs = screen.getByRole("navigation", { name: "Interview Preparation steps" });
    expect(within(tabs).getAllByLabelText("saved")).toHaveLength(1);
  });

  it("previous and next walk the five steps; the ends lead back to the overview", async () => {
    const pages = [JobPage, LlmPage, PromptPage, PreparePage, ApplyPage];
    for (const [i, Page] of pages.entries()) {
      const { unmount } = renderPage(<Page />);
      const stepNav = await screen.findByRole("navigation", { name: "Step navigation" });
      const [prev, next] = within(stepNav).getAllByRole("link");
      expect(prev).toHaveAttribute("href", i === 0 ? IP_BASE : IP_STEPS[i - 1].href);
      expect(next).toHaveAttribute("href", i === pages.length - 1 ? IP_BASE : IP_STEPS[i + 1].href);
      expect(screen.getByText(`Step ${i + 1} of 5`)).toBeInTheDocument();
      unmount();
    }
  });
});

describe("step 1 · Add Your Job Opportunity", () => {
  it("validation: the role is required; other fields optional; links must be full web addresses", () => {
    const empty = { role: "", company: "", description: "", details: "", link: "" };
    expect(jobErrors(empty).role).toMatch(/Enter the job role/);
    expect(jobErrors({ ...empty, role: "AI Engineer" })).toEqual({});
    expect(jobErrors({ ...empty, role: "x".repeat(151) }).role).toMatch(/at most 150/);
    expect(jobErrors({ ...empty, role: "AI Engineer", company: "c".repeat(151) }).company).toMatch(/at most 150/);
    expect(jobErrors({ ...empty, role: "AI Engineer", description: "d".repeat(4001) }).description).toMatch(/at most 4,000/);
    expect(jobErrors({ ...empty, role: "AI Engineer", details: "d".repeat(1501) }).details).toMatch(/at most 1,500/);
    for (const bad of ["javascript:alert(1)", "careers.example.org", "https://example.org/a b", "ftp://example.org"]) {
      expect(jobErrors({ ...empty, role: "AI Engineer", link: bad }).link, bad).toMatch(/full link/);
    }
    expect(jobErrors({ ...empty, role: "AI Engineer", link: "https://careers.example.org/jobs/1" })).toEqual({});
  });

  it("saves with the role only; shows the saved confirmation; the role chips fill the field", async () => {
    renderPage(<JobPage />);
    const role = await screen.findByLabelText(/Role \/ designation/);
    fireEvent.click(screen.getByRole("button", { name: "Data Scientist" }));
    expect(role).toHaveValue("Data Scientist");
    fireEvent.click(screen.getByRole("button", { name: /Save Job Details/ }));
    expect(await screen.findByText(/Job details saved\. You can come back/)).toBeInTheDocument();
    expect(writes()).toEqual([
      { method: "PUT", url: expect.stringMatching(/\/api\/v1\/student\/phase-4\/interview-prep\/job$/), body: { role: "Data Scientist", company: "", description: "", details: "", link: "" } },
    ]);
    expect(toast.success).toHaveBeenCalledWith("Job details saved.");
  });

  it("an empty role is refused in the browser and nothing is sent", async () => {
    renderPage(<JobPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Save Job Details/ }));
    expect(await screen.findByText(/Enter the job role you are preparing for/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Role \/ designation/)).toHaveAttribute("aria-invalid", "true");
    expect(writes()).toEqual([]);
  });

  it("server field errors are shown next to the field", async () => {
    renderPage(<JobPage />);
    fireEvent.change(await screen.findByLabelText(/Role \/ designation/), { target: { value: "Server Refuses" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Job Details/ }));
    expect(await screen.findByText("Enter a full link.")).toBeInTheDocument();
  });

  it("a saved job shows all details with Edit Details and Clear Details; edit pre-fills the form", async () => {
    job = JOB;
    renderPage(<JobPage />);
    expect(await screen.findByText("AI Engineer")).toBeInTheDocument();
    expect(screen.getByText("Two interview rounds.")).toBeInTheDocument();
    // Exact match on the saved link (not a partial pattern): the anchor must point to exactly that address,
    // open in a new tab and not expose this page to the opened site.
    const applicationLink = screen.getByRole("link", { name: `${JOB.link} (opens in a new tab)` });
    expect(applicationLink).toHaveAttribute("href", JOB.link);
    expect(applicationLink).toHaveAttribute("target", "_blank");
    expect(applicationLink).toHaveAttribute("rel", "noopener noreferrer");
    fireEvent.click(screen.getByRole("button", { name: /Edit Details/ }));
    expect(screen.getByLabelText(/Role \/ designation/)).toHaveValue("AI Engineer");
    expect(screen.getByLabelText(/Company/)).toHaveValue("Example Analytics");
    fireEvent.change(screen.getByLabelText(/Company/), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Job Details/ }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0].body).toMatchObject({ role: "AI Engineer", company: "" });
  });

  it("Clear Details asks for confirmation, then removes the job", async () => {
    job = JOB;
    renderPage(<JobPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Clear Details/ }));
    const dialog = await screen.findByRole("alertdialog");
    expect(writes()).toEqual([]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Clear Details" }));
    await waitFor(() => expect(writes()).toEqual([{ method: "DELETE", url: expect.stringMatching(/interview-prep\/job$/), body: undefined }]));
    expect(await screen.findByRole("button", { name: /Save Job Details/ })).toBeInTheDocument();
  });

  it("after Phase 4 is complete the job is read-only", async () => {
    job = JOB;
    editable = false;
    renderPage(<JobPage />);
    expect(await screen.findByText("AI Engineer")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit Details|Clear Details|Save Job Details/ })).not.toBeInTheDocument();
  });
});

describe("step 2 · Open Your Preferred LLM", () => {
  it("four instructions; ChatGPT, Claude and Gemini open their official sites in a new tab", async () => {
    renderPage(<LlmPage />);
    const steps = await screen.findByRole("list", { name: "Steps to open your LLM" });
    expect(within(steps).getAllByRole("listitem")).toHaveLength(4);
    const options = screen.getByRole("list", { name: "LLM options" });
    const links = within(options).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(AI_TOOLS.map((t) => t.url));
    expect(AI_TOOLS.map((t) => t.name)).toEqual(["ChatGPT", "Claude", "Gemini"]);
    for (const a of links) {
      expect(a).toHaveAttribute("target", "_blank");
      expect(a).toHaveAttribute("rel", "noopener noreferrer");
    }
    expect(screen.getByText(/does not upload or send anything/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
  });
});

describe("step 3 · Master Prompt", () => {
  const empty = { role: "", company: "", description: "", details: "" };

  it("asks for exactly 100 distinct, numbered, categorised questions at three levels, with no answers", () => {
    const p = buildMasterPrompt({ ...empty, role: "Python Developer" });
    expect(p).toContain("Role / designation: Python Developer");
    expect(p).toMatch(/exactly 100 distinct interview questions/);
    expect(p).toMatch(/numbered 1 to 100/);
    expect(p).toMatch(/Do not repeat a question/);
    expect(p).toMatch(/beginner, intermediate and advanced/);
    expect(p).toMatch(/practical questions and scenario-based questions/);
    expect(p).toMatch(/clearly labelled categories/);
    expect(p).toMatch(/They do not need to be equal/);
    expect(p).toMatch(/Answers, sample answers or model answers/);
    expect(p).toMatch(/Hints, tips or explanations/);
    expect(p).toMatch(/Do not answer the questions/);
    expect(p).toMatch(/only source of truth\. Do not invent requirements/);
  });

  it("works with the role only: other details say Not provided", () => {
    const p = buildMasterPrompt({ ...empty, role: "AI Engineer" });
    expect(p).toContain("Company: Not provided");
    expect(p).toMatch(/Job description:\nNot provided/);
    expect(p).toMatch(/Additional details:\nNot provided/);
  });

  it("fills every placeholder from the saved job", () => {
    const p = buildMasterPrompt(JOB);
    expect(p).toContain("Company: Example Analytics");
    expect(p).toContain("Build and evaluate machine learning models.");
    expect(p).toContain("Two interview rounds.");
    expect(p).not.toContain("Not provided\nAdditional");
  });

  it("shows the prompt with the saved job and copies it to the clipboard only", async () => {
    job = JOB;
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderPage(<PromptPage />);
    const pre = await screen.findByLabelText("Master Prompt text");
    expect(pre.textContent).toContain("Role / designation: AI Engineer");
    fireEvent.click(screen.getByRole("button", { name: /Copy Master Prompt/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(buildMasterPrompt(JOB)));
    expect(await screen.findByRole("button", { name: /Copied/ })).toBeInTheDocument();
    expect(screen.getByText(/never receives your questions/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("without a saved job it points to Step 1 and still offers the prompt", async () => {
    renderPage(<PromptPage />);
    expect(await screen.findByText(/No job saved yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Copy Master Prompt/ })).toBeInTheDocument();
  });
});

describe("step 4 · Prepare for Your Interview", () => {
  it("nine instructions, understand not memorise, and no text boxes or tracking", async () => {
    renderPage(<PreparePage />);
    const list = await screen.findByRole("list", { name: "How to prepare for your interview" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(9);
    expect(PREPARE_STEPS).toHaveLength(9);
    expect(screen.getAllByText(/memorise/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });
});

describe("step 5 · Explore Companies and Apply (instructions only)", () => {
  it("shows the introduction, the seven numbered instructions and the closing message", async () => {
    renderPage(<ApplyPage />);
    expect(await screen.findByRole("heading", { name: "Explore Companies and Apply" })).toBeInTheDocument();
    expect(screen.getByText("Use the companies you researched during the Core Skills phase to explore real job opportunities and begin applying.")).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "How to explore companies and apply" });
    expect(within(list).getAllByRole("listitem").map((li) => li.querySelector(".font-semibold")?.textContent)).toEqual([
      "Revisit Your Research",
      "Visit Official Career Pages",
      "Explore Relevant Opportunities",
      "Compare Job Requirements",
      "Prepare Your Application",
      "Apply for Suitable Roles",
      "Prepare for the Selection Process",
    ]);
    expect(screen.getByText(/Your research is the starting point\. Take the next step/)).toBeInTheDocument();
  });

  it("has no company listings, filters, counts or job cards, and never loads Phase 1 roles or listings", async () => {
    renderPage(<ApplyPage />);
    await screen.findByRole("list", { name: "How to explore companies and apply" });
    expect(screen.queryByText("Your Core Skills companies")).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Core Skills companies" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    for (const name of ["Example Analytics", "Sample Retail", "Demo Software", "Data Analyst", "Test Role 1", "Test Company"]) {
      expect(screen.queryByText(new RegExp(name))).not.toBeInTheDocument();
    }
    expect(calls.filter((c) => c.url.includes("/student/phase-1"))).toEqual([]);
  });
});

describe("nothing else is kept", () => {
  it("no page writes to browser storage", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    job = JOB;
    for (const Page of [LandingPage, JobPage, LlmPage, PromptPage, PreparePage, ApplyPage]) {
      const { unmount } = renderPage(<Page />);
      await screen.findByRole("navigation", { name: "Interview Preparation steps" });
      unmount();
    }
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });
});
