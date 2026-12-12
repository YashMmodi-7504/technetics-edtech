import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_TOOLS, IP_BASE, IP_RESOURCES, IP_STEPS, INTERVIEW_MASTER_PROMPT, LEARNING_RESOURCES, jobDetailsText, type CategoryKey, type StatusKey } from "@/components/phase4/interview-prep/content";
import { estimateQuestions, parseQuestionList } from "@/components/phase4/interview-prep/question-check";
import { EMPTY_SESSION, InterviewPrepSession, progressOf, sessionReducer, type SessionState, type TrackedQuestion } from "@/components/phase4/interview-prep/session";
import { MasterPromptSlot } from "@/components/phase4/interview-prep/ui";
import { targetErrors } from "@/components/phase4/interview-prep/validation";
import { InterviewPrepIntegration } from "@/components/phase4/section-b";
import type { Phase1Overview, Phase1Role, RoleListing } from "@/lib/api/phase1";
import type { Phase4Overview } from "@/lib/api/phase4";
import { INTERVIEW_PREP_RELEASED, interviewPrepOpen } from "@/lib/interview-prep-guard";
import AiToolPage from "./ai-tool/page";
import AnswersRedirect from "./answers/page";
import ApplyPage from "./apply/page";
import CompaniesPage from "./companies/page";
import InterviewPrepLayout from "./layout";
import LandingPage from "./page";
import PreparePage from "./prepare/page";
import ProgressPage from "./progress/page";
import PromptRedirect from "./prompt/page";
import QuestionsPage from "./questions/page";
import ResourcesPage from "./resources/page";
import TargetPage from "./target/page";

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
const calls: { method: string; url: string }[] = [];

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const PHASE4 = { access_policy: "sequential", editable: true, modules: [] } as unknown as Phase4Overview;

function phase1(patch: Partial<Phase1Overview> = {}): Phase1Overview {
  return {
    statuses: { data_saved: true },
    roles: { count: 20, limit: 20, researched: 20, findings_complete: 20, listings: 60 },
    preferred_role: { id: "r1", title: "Data Analyst" },
    core_skills: ["SQL", "Python", "Power BI"],
    ...patch,
  } as unknown as Phase1Overview;
}

/** Synthetic Phase 1 roles and listings (shapes of the real read-only endpoints). */
const JD_OK = "Analyse sales data with SQL and Python, build Power BI dashboards and present findings to stakeholders. ".repeat(3).trim();
const ROLES = [
  { id: "r1", sequence: 1, title: "Data Analyst", is_preferred: true, listings_count: 2 },
  { id: "r2", sequence: 2, title: "Python Developer", is_preferred: false, listings_count: 1 },
  { id: "r3", sequence: 3, title: "Cloud Engineer", is_preferred: false, listings_count: 0 },
] as unknown as Phase1Role[];
const LISTINGS: Record<string, RoleListing[]> = {
  r1: [
    { id: "l1", listing_no: 1, company_name: "Example Analytics", job_title: "Junior Data Analyst", job_description: JD_OK, key_skills: "SQL, Python, Power BI", page_number: 3 },
    { id: "l2", listing_no: 2, company_name: "Sample Retail", job_title: "Data Analyst", job_description: "Short JD.", key_skills: "Excel; SQL", page_number: 3 },
  ],
  r2: [{ id: "l3", listing_no: 1, company_name: "Demo Software", job_title: "Python Developer", job_description: JD_OK, key_skills: "Python, Django", page_number: 4 }],
};

function serve(p1: Phase1Overview | null = phase1(), roles: Phase1Role[] = ROLES) {
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ method: init?.method ?? "GET", url });
    if (url.endsWith("/student/phase-4")) return json(200, PHASE4);
    if (url.endsWith("/student/phase-1")) return p1 ? json(200, p1) : json(500, { status: 500, code: "server_error", title: "Error" });
    if (url.endsWith("/student/phase-1/roles")) return json(200, { items: roles, limit: 20 });
    const m = /\/student\/phase-1\/roles\/([^/]+)\/listings$/.exec(url);
    if (m) return json(200, { role: { id: m[1], sequence: 1, title: "x" }, items: LISTINGS[m[1]] ?? [] });
    return json(404, { status: 404, code: "not_found", title: "Not found" });
  });
}

/** Interview Preparation pages only render when the guard is open; they share the in-memory session. */
function renderPage(page: React.ReactElement, session?: SessionState) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <InterviewPrepIntegration open>
        <InterviewPrepSession initial={session}>{page}</InterviewPrepSession>
      </InterviewPrepIntegration>
    </QueryClientProvider>,
  );
}

const hundred = (make: (i: number) => string = (i) => `${i + 1}. Question number ${i + 1}?`) => Array.from({ length: 100 }, (_, i) => make(i)).join("\n");

function withQuestions(prepared = 0, inProgress = 0, category: (i: number) => CategoryKey | null = (i) => (["technical", "scenario", "project", "behavioural"] as const)[i % 4]): SessionState {
  const questions: TrackedQuestion[] = Array.from({ length: 100 }, (_, i) => ({
    number: i + 1,
    text: `Question number ${i + 1}?`,
    category: category(i),
    status: (i < prepared ? "prepared" : i < prepared + inProgress ? "in_progress" : "not_started") as StatusKey,
  }));
  return { ...EMPTY_SESSION, target: { title: "Data Analyst", company: "", jd: "", extra: "", fromListing: null }, questions };
}

const digestOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { digest?: string }).digest;
  }
  return undefined;
};

beforeEach(() => {
  nav.pathname = IP_BASE;
  calls.length = 0;
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  serve();
});
afterEach(() => {
  // Every page is read-only: no write may ever be sent, and nothing goes outside the platform API.
  expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
  expect(calls.filter((c) => !c.url.includes("/api/v1/"))).toEqual([]);
  vi.unstubAllGlobals();
});

describe("release guard (O-5: hidden until G7)", () => {
  it("is closed: the release switch is off", () => {
    expect(INTERVIEW_PREP_RELEASED).toBe(false);
  });

  const LOOPBACK = "http://127.0.0.1:3001";

  it("opens only on the development server with the preview variable, bound to 127.0.0.1", () => {
    expect(interviewPrepOpen({})).toBe(false);
    expect(interviewPrepOpen({ NODE_ENV: "test", __NEXT_PRIVATE_ORIGIN: LOOPBACK })).toBe(false);
    expect(interviewPrepOpen({ NODE_ENV: "development", __NEXT_PRIVATE_ORIGIN: LOOPBACK })).toBe(false);
    expect(interviewPrepOpen({ NODE_ENV: "development", INTERVIEW_PREP_PREVIEW: "true", __NEXT_PRIVATE_ORIGIN: LOOPBACK })).toBe(false);
    expect(interviewPrepOpen({ NODE_ENV: "development", INTERVIEW_PREP_PREVIEW: "1", __NEXT_PRIVATE_ORIGIN: LOOPBACK })).toBe(true);
  });

  it("stays closed with the preview variable when the server is not bound to 127.0.0.1 only", () => {
    const dev = { NODE_ENV: "development", INTERVIEW_PREP_PREVIEW: "1" };
    // `next dev` with no -H, or -H 0.0.0.0, listens on every interface and reports localhost.
    for (const origin of [undefined, "", "http://localhost:3001", "http://[::1]:3001", "http://192.0.2.41:3001", "http://100.64.0.6:3001", "http://0.0.0.0:3001", "https://127.0.0.1:3001", "http://127.0.0.1.evil:3001", "http://127.0.0.1:3001/x"]) {
      expect(interviewPrepOpen({ ...dev, __NEXT_PRIVATE_ORIGIN: origin }), String(origin)).toBe(false);
    }
  });

  it("never opens in a production build, even with the preview variable on 127.0.0.1", () => {
    expect(interviewPrepOpen({ NODE_ENV: "production", INTERVIEW_PREP_PREVIEW: "1", __NEXT_PRIVATE_ORIGIN: LOOPBACK })).toBe(false);
  });

  it("makes every route a 404 while closed", () => {
    expect(() => InterviewPrepLayout({ children: null } as never)).toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
  });

  // Outside Interview Preparation, only the guarded Section B switch may refer to it (tests aside): the
  // Phase 4 layout (reads the guard on the server), the Interview Q&A layout (redirects only when the guard
  // is open), section-b.tsx (carries the server's answer) and `useSectionB` in shared.tsx (links only when
  // the server says the guard is open).
  it("outside Interview Preparation, only the guarded Section B switch refers to it", () => {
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
      [join("app", "student", "phase-4", "interview", "layout.tsx"), join("app", "student", "phase-4", "layout.tsx"), join("components", "phase4", "section-b.tsx"), join("components", "phase4", "shared.tsx")].sort(),
    );
  });
});

describe("local question check (guidance only; nothing saved)", () => {
  it("counts numbered questions and ignores headings and blank lines", () => {
    const lines = ["Technical questions:", "", ...Array.from({ length: 100 }, (_, i) => `${i + 1}. Question number ${i + 1}?`), "## Behavioural"];
    expect(estimateQuestions(lines.join("\n"))).toEqual({ count: 100, answerLines: [] });
  });

  it("flags lines that look like answers or explanations", () => {
    const r = estimateQuestions("1. What is SQL?\nAnswer: a query language\n2. What is a join?\nExplanation - combines tables\nSample answer: …");
    expect(r.count).toBe(2);
    expect(r.answerLines).toEqual([2, 4, 5]);
  });

  it("does not treat a question that mentions 'answer' as an answer", () => {
    expect(estimateQuestions("How would you answer a client who is unhappy?").count).toBe(1);
  });
});

describe("Master Prompt (T-2 pending)", () => {
  it("has no approved prompt yet", () => {
    expect(INTERVIEW_MASTER_PROMPT).toBeNull();
  });

  it("shows an honest pending state with no Copy button", () => {
    renderPage(<MasterPromptSlot />);
    expect(screen.getByText(/being finalised by Technetics/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /copy/i })).not.toBeInTheDocument();
  });

  it("shows an approved prompt with a Copy button when one is supplied, without a redesign", () => {
    renderPage(<MasterPromptSlot prompt={{ version: "test", text: "TEST PROMPT TEXT" }} />);
    expect(screen.getByText("TEST PROMPT TEXT")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy prompt" })).toBeInTheDocument();
  });
});

describe("question list parser (in the browser; nothing saved)", () => {
  it("reads category headings and inline labels, and strips numbering", () => {
    const r = parseQuestionList(
      ["## Technical questions", "1. What is a JOIN?", "Q2) What is an index?", "", "Behavioural:", "- Tell me about a conflict.", "[Scenario] What would you do if a report is late?", "Project-related: What did you build?"].join("\n"),
    );
    expect(r.questions.map((q) => [q.text, q.category])).toEqual([
      ["What is a JOIN?", "technical"],
      ["What is an index?", "technical"],
      ["Tell me about a conflict.", "behavioural"],
      ["What would you do if a report is late?", "scenario"],
      ["What did you build?", "project"],
    ]);
  });

  it("leaves questions without a recognised heading uncategorised", () => {
    expect(parseQuestionList("Questions:\n1. What is SQL?").questions[0].category).toBeNull();
  });

  it("finds repeated questions, ignoring case and punctuation", () => {
    expect(parseQuestionList("1. What is SQL?\n2. Why Python?\n3. what is sql").duplicates).toEqual([[1, 3]]);
  });
});

describe("in-memory session rules", () => {
  it("accepts exactly 100 questions only, all Not Started", () => {
    const s1 = sessionReducer(EMPTY_SESSION, { type: "importQuestions", questions: Array.from({ length: 99 }, () => ({ text: "q", category: null })) });
    expect(s1.questions).toBeNull();
    const s2 = sessionReducer(EMPTY_SESSION, { type: "importQuestions", questions: Array.from({ length: 100 }, (_, i) => ({ text: `q${i}`, category: null })) });
    expect(s2.questions).toHaveLength(100);
    expect(s2.questions!.every((q) => q.status === "not_started")).toBe(true);
  });

  it("never replaces a set that has a Prepared question (D5)", () => {
    const s = withQuestions(1);
    const after = sessionReducer(s, { type: "importQuestions", questions: Array.from({ length: 100 }, (_, i) => ({ text: `new ${i}`, category: null })) });
    expect(after).toBe(s);
  });

  it("progress: 79 Prepared is not enough, 80 of 100 meets the rule; generating questions is not progress", () => {
    expect(progressOf(withQuestions(0).questions)).toMatchObject({ total: 100, prepared: 0, percent: 0, toTarget: 80, met: false });
    expect(progressOf(withQuestions(79, 5).questions)).toMatchObject({ prepared: 79, inProgress: 5, notStarted: 16, remaining: 21, toTarget: 1, met: false, percent: 79 });
    expect(progressOf(withQuestions(80).questions)).toMatchObject({ prepared: 80, toTarget: 0, met: true, percent: 80 });
    expect(progressOf(withQuestions(100).questions)).toMatchObject({ prepared: 100, remaining: 0, met: true });
  });

  it("progress by category, with an extra row only for uncategorised questions", () => {
    const p = progressOf(withQuestions(8, 0, (i) => (i < 10 ? null : "technical")).questions);
    expect(p.byCategory.map((c) => [c.title, c.total, c.prepared])).toEqual([
      ["Technical", 90, 0],
      ["Scenario-based", 0, 0],
      ["Project-related", 0, 0],
      ["Behavioural", 0, 0],
      ["Not categorised", 10, 8],
    ]);
  });
});

describe("step 1 validation (P-1: job title alone is enough)", () => {
  it("title is required; job description optional, 200 to 8,000 characters when given", () => {
    expect(targetErrors({ title: "Data Analyst", jd: "", extra: "" })).toEqual({ title: null, jd: null, extra: null });
    expect(targetErrors({ title: "D", jd: "", extra: "" }).title).toMatch(/at least 2 characters/);
    expect(targetErrors({ title: "Data Analyst", jd: "x".repeat(199), extra: "" }).jd).toMatch(/too short/);
    expect(targetErrors({ title: "Data Analyst", jd: "x".repeat(200), extra: "" }).jd).toBeNull();
    expect(targetErrors({ title: "Data Analyst", jd: "x".repeat(8000), extra: "" }).jd).toBeNull();
    expect(targetErrors({ title: "Data Analyst", jd: "x".repeat(8001), extra: "" }).jd).toMatch(/too long/);
    expect(targetErrors({ title: "Data Analyst", jd: "", extra: "x".repeat(1001) }).extra).toMatch(/up to 1,000/);
  });
});

const PAGES = [
  { Page: LandingPage, path: IP_BASE, h1: "Interview Preparation" },
  { Page: TargetPage, path: `${IP_BASE}/target`, h1: "Target job" },
  { Page: CompaniesPage, path: `${IP_BASE}/companies`, h1: "Explore companies" },
  { Page: AiToolPage, path: `${IP_BASE}/ai-tool`, h1: "Choose an AI tool" },
  { Page: QuestionsPage, path: `${IP_BASE}/questions`, h1: "Generate exactly 100 questions" },
  { Page: PreparePage, path: `${IP_BASE}/prepare`, h1: "Prepare your own answers" },
  { Page: ProgressPage, path: `${IP_BASE}/progress`, h1: "Track preparation progress" },
  { Page: ApplyPage, path: `${IP_BASE}/apply`, h1: "Apply to companies" },
  { Page: ResourcesPage, path: IP_RESOURCES, h1: "Learning resources" },
] as const;

describe("journey and navigation", () => {
  it("the seven steps are the approved ones, in order, at their routes", () => {
    expect(IP_STEPS.map((s) => [s.number, s.title, s.href])).toEqual([
      [1, "Target job", `${IP_BASE}/target`],
      [2, "Explore companies", `${IP_BASE}/companies`],
      [3, "Choose an AI tool", `${IP_BASE}/ai-tool`],
      [4, "Generate exactly 100 questions", `${IP_BASE}/questions`],
      [5, "Prepare your own answers", `${IP_BASE}/prepare`],
      [6, "Track preparation progress", `${IP_BASE}/progress`],
      [7, "Apply to companies", `${IP_BASE}/apply`],
    ]);
  });

  for (const { Page, path, h1 } of PAGES) {
    it(`${path}: renders with the Section B tab current, breadcrumbs, the step bar and ways back`, async () => {
      nav.pathname = path;
      renderPage(<Page />);
      expect(await screen.findByRole("heading", { level: 1, name: h1 })).toBeInTheDocument();
      const tabs = await screen.findByRole("navigation", { name: "Phase 4 sections" });
      expect(within(tabs).getByRole("link", { name: "B · Interview Preparation" })).toHaveAttribute("aria-current", "page");
      const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
      expect(within(crumbs).getByRole("link", { name: "Phase 4" })).toHaveAttribute("href", "/student/phase-4");
      expect(within(crumbs).getByText(path === IP_BASE ? "Interview Preparation" : h1)).toHaveAttribute("aria-current", "page");
      const steps = screen.getByRole("navigation", { name: "Interview Preparation steps" });
      expect(within(steps).getAllByRole("link")).toHaveLength(8);
      if (path !== IP_RESOURCES) expect(within(steps).getAllByRole("link").find((a) => a.getAttribute("aria-current") === "page")).toHaveAttribute("href", path);
      expect(screen.getByRole("note")).toHaveTextContent("lost when you refresh");
      if (path !== IP_BASE) {
        const more = screen.getByRole("navigation", { name: "More places to go" });
        expect(within(more).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([IP_BASE, "/student/phase-4", "/student/phase-4/communication", "/student/phase-1"]);
      }
      // No answer generation, suggestion or AI call anywhere.
      expect(screen.queryByRole("button", { name: /generate|write.*answer|suggest|ask ai/i })).not.toBeInTheDocument();
    });
  }

  it("previous and next walk the seven steps in order; the ends lead back to the overview", async () => {
    for (const [i, s] of IP_STEPS.entries()) {
      nav.pathname = s.href;
      const Page = PAGES[i + 1].Page;
      const { unmount } = renderPage(<Page />);
      const footer = await screen.findByRole("navigation", { name: "Step navigation" });
      const [prev, next] = within(footer).getAllByRole("link");
      expect(prev).toHaveAttribute("href", i === 0 ? IP_BASE : IP_STEPS[i - 1].href);
      expect(next).toHaveAttribute("href", i === IP_STEPS.length - 1 ? IP_BASE : IP_STEPS[i + 1].href);
      unmount();
    }
  });

  it("the earlier Step 3 and Step 5 routes redirect to the new ones", () => {
    expect(digestOf(() => PromptRedirect())).toMatch(/^NEXT_REDIRECT;replace;\/student\/phase-4\/interview-prep\/ai-tool;307;/);
    expect(digestOf(() => AnswersRedirect())).toMatch(/^NEXT_REDIRECT;replace;\/student\/phase-4\/interview-prep\/prepare;307;/);
  });

  it("overview: seven steps with real routes, the resources link, Section A link and Continue at the first step", async () => {
    renderPage(<LandingPage />);
    expect(await screen.findByRole("heading", { level: 2, name: "Prepare for real interviews" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Exactly 100 interview questions. Questions only." })).toBeInTheDocument();
    const journey = screen.getByRole("list", { name: "Interview Preparation steps" });
    expect(within(journey).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(IP_STEPS.map((s) => s.href));
    expect(screen.getByRole("link", { name: /Start: 1 · Target job/ })).toHaveAttribute("href", `${IP_BASE}/target`);
    expect(screen.getByRole("link", { name: /Learning resources/ })).toHaveAttribute("href", IP_RESOURCES);
    expect(screen.getByRole("link", { name: "Go to Section A · Communication Excellence" })).toHaveAttribute("href", "/student/phase-4/communication");
    const tabs = screen.getByRole("navigation", { name: "Phase 4 sections" });
    expect(within(tabs).getAllByRole("link").map((l) => l.textContent)).toEqual(["Overview", "A · Communication Excellence", "B · Interview Preparation"]);
  });

  it("overview with questions: the progress card, step badges and Continue to Step 6", async () => {
    renderPage(<LandingPage />, withQuestions(37, 12));
    expect(await screen.findByText(/You marked 37 of 100 as prepared · 80 needed to complete Phase 4/)).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Questions marked Prepared" })).toHaveAttribute("aria-valuenow", "37");
    expect(screen.getByRole("link", { name: /Continue: 6 · Track preparation progress/ })).toHaveAttribute("href", `${IP_BASE}/progress`);
    const journey = screen.getByRole("list", { name: "Interview Preparation steps" });
    expect(within(journey).getByRole("link", { name: /Target job/ })).toHaveTextContent("Complete");
    expect(within(journey).getByRole("link", { name: /Track preparation progress/ })).toHaveTextContent("In progress");
    expect(within(journey).getByRole("link", { name: /Track preparation progress/ })).toHaveTextContent("37 of 100 prepared");
  });
});

describe("step 1 · Target job", () => {
  it("a job title alone is enough: quick picks fill it, Save keeps it for this session", async () => {
    nav.pathname = `${IP_BASE}/target`;
    renderPage(<TargetPage />);
    const copy = await screen.findByRole("button", { name: "Copy job details" });
    expect(copy).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "AI Engineer" }));
    expect(screen.getByLabelText("Target job title (required)")).toHaveValue("AI Engineer");
    expect(screen.getByRole("button", { name: "AI Engineer" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/That is enough to begin/)).toBeInTheDocument();
    expect(copy).toBeEnabled();
    fireEvent.click(await screen.findByRole("button", { name: /My Phase 1 preferred role: Data Analyst/ }));
    expect(screen.getByLabelText("Target job title (required)")).toHaveValue("Data Analyst");
    for (const role of ["Python Developer", "Data Analyst", "AI Engineer", "Machine Learning Engineer", "Full Stack Developer", "Data Scientist"]) {
      expect(screen.getByRole("button", { name: role })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("button", { name: /Save target for this session/ }));
    expect(await screen.findByText(/None: you are starting with the job title only/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Continue to Step 2 · Explore companies/ })).toHaveAttribute("href", `${IP_BASE}/companies`);
    // The step bar marks Step 1 complete.
    expect(within(screen.getByRole("navigation", { name: "Interview Preparation steps" })).getByRole("link", { name: /1 · Target job/ })).toContainElement(screen.getAllByLabelText("complete")[0]);
  });

  it("job description: live counter, too-short warning blocks Save; edit and remove work", async () => {
    nav.pathname = `${IP_BASE}/target`;
    renderPage(<TargetPage />);
    fireEvent.change(await screen.findByLabelText("Target job title (required)"), { target: { value: "Data Analyst" } });
    const jd = screen.getByLabelText("Job description (optional, recommended)");
    fireEvent.change(jd, { target: { value: "Build dashboards." } });
    expect(screen.getByText(/^17 \/ 8,000 characters/)).toBeInTheDocument();
    expect(screen.getByText(/Job description is too short. Paste at least 200 characters/)).toBeInTheDocument();
    expect(jd).toHaveAttribute("aria-invalid", "true");
    fireEvent.click(screen.getByRole("button", { name: /Save target for this session/ }));
    expect(jd).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    fireEvent.change(jd, { target: { value: JD_OK } });
    expect(screen.queryByText(/too short/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Company (optional)"), { target: { value: "Example Analytics" } });
    fireEvent.change(screen.getByLabelText("Additional job information (optional)"), { target: { value: "Hybrid, Pune." } });
    fireEvent.click(screen.getByRole("button", { name: /Save target for this session/ }));
    expect(await screen.findByText("Example Analytics")).toBeInTheDocument();
    expect(screen.getByText("Hybrid, Pune.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByLabelText("Target job title (required)")).toHaveValue("Data Analyst");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: /Remove target/ }));
    expect(screen.getByLabelText("Target job title (required)")).toHaveValue("");
  });

  it("an empty title is refused with the approved message", async () => {
    nav.pathname = `${IP_BASE}/target`;
    renderPage(<TargetPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Save target for this session/ }));
    expect(screen.getByText("Enter the job title you are preparing for (at least 2 characters).")).toBeInTheDocument();
    expect(screen.getByLabelText("Target job title (required)")).toHaveFocus();
  });

  it("job details text: title alone, or with company, job description and additional information", () => {
    expect(jobDetailsText(" Data Analyst ", "", "")).toBe("Target job title: Data Analyst");
    expect(jobDetailsText("Data Analyst", "Acme", "Do analysis.", "Remote")).toBe("Target job title: Data Analyst\n\nCompany: Acme\n\nJob description:\nDo analysis.\n\nAdditional information:\nRemote");
  });
});

describe("step 2 · Explore companies (real Phase 1 data only)", () => {
  it("shows the preferred role's listings with company, skills and job description; links to the real Phase 1 routes; no external links", async () => {
    nav.pathname = `${IP_BASE}/companies`;
    renderPage(<CompaniesPage />);
    expect(await screen.findByRole("link", { name: /Review companies and job listings/ })).toHaveAttribute("href", "/student/phase-1/roles");
    expect(screen.getByRole("link", { name: "Preferred role and core skills" })).toHaveAttribute("href", "/student/phase-1/analysis");
    const list = await screen.findByRole("list", { name: "Job listings" });
    expect(within(list).getByText("Junior Data Analyst")).toBeInTheDocument();
    expect(within(list).getByText("Example Analytics")).toBeInTheDocument();
    expect(within(list).getByRole("list", { name: /Required skills for Junior Data Analyst/ })).toHaveTextContent("SQLPythonPower BI");
    expect(screen.getByLabelText("Role from your Phase 1 research")).toHaveValue("r1");
    // Roles without listings are not offered; the role list comes from GET /student/phase-1/roles.
    expect(within(screen.getByLabelText("Role from your Phase 1 research")).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Data Analyst (preferred role) · 2 listings",
      "Python Developer · 1 listing",
    ]);
    expect(screen.getByRole("link", { name: /See all roles and listings in Phase 1/ })).toHaveAttribute("href", "/student/phase-1/roles");
    expect(screen.getAllByRole("link").filter((l) => /^https?:/.test(l.getAttribute("href") ?? ""))).toEqual([]);
    expect(screen.queryByRole("button", { name: /apply/i })).not.toBeInTheDocument();
  });

  it("switching role loads that role's listings; a listing can become the target job", async () => {
    nav.pathname = `${IP_BASE}/companies`;
    renderPage(<CompaniesPage />);
    await screen.findByText("Junior Data Analyst");
    fireEvent.click(screen.getAllByRole("button", { name: /Use this job as my target/ })[0]);
    expect(await screen.findByText(/Target set:/)).toHaveTextContent("Target set: Junior Data Analyst at Example Analytics");
    expect(screen.getByRole("link", { name: "Review in Step 1" })).toHaveAttribute("href", `${IP_BASE}/target`);
    // A listing whose description is shorter than 200 characters is used by title and company only.
    expect(screen.getByText(/shorter than 200 characters, so the job title and company are used/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Role from your Phase 1 research"), { target: { value: "r2" } });
    expect(await screen.findByText("Demo Software")).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith("/student/phase-1/roles/r2/listings"))).toBe(true);
  });

  it("without listings, an empty state points to Phase 1", async () => {
    serve(phase1({ statuses: { data_saved: false } as Phase1Overview["statuses"], roles: { count: 0, limit: 20, researched: 0, findings_complete: 0, listings: 0 } }), []);
    nav.pathname = `${IP_BASE}/companies`;
    renderPage(<CompaniesPage />);
    expect(await screen.findByText("No job listings yet")).toBeInTheDocument();
    for (const link of screen.getAllByRole("link", { name: /Open Phase 1 · Core Skills/ })) expect(link).toHaveAttribute("href", "/student/phase-1");
  });

  it("if Phase 1 cannot be loaded, it still links to it", async () => {
    serve(null);
    nav.pathname = `${IP_BASE}/companies`;
    renderPage(<CompaniesPage />);
    expect(await screen.findByRole("link", { name: "Phase 1 · Extracted data" })).toHaveAttribute("href", "/student/phase-1/roles");
  });
});

describe("step 3 · Choose an AI tool", () => {
  it("four choices; official links open in a new tab; the choice is kept; the Master Prompt stays pending", async () => {
    nav.pathname = `${IP_BASE}/ai-tool`;
    renderPage(<AiToolPage />);
    const radios = await screen.findAllByRole("radio");
    expect(radios.map((r) => r.getAttribute("value"))).toEqual(["chatgpt", "gemini", "claude", "other"]);
    expect(radios.every((r) => !(r as HTMLInputElement).checked)).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /Claude/ }));
    expect(screen.getByText(/You chose/)).toHaveTextContent("You chose Claude.");
    const external = screen.getAllByRole("link").filter((l) => /^https?:/.test(l.getAttribute("href") ?? ""));
    expect(external.map((l) => l.getAttribute("href"))).toEqual(["https://chatgpt.com/", "https://gemini.google.com/", "https://claude.ai/"]);
    expect(AI_TOOLS.filter((t) => t.url).map((t) => t.url)).toEqual(external.map((l) => l.getAttribute("href")));
    for (const l of external) {
      expect(l).toHaveAttribute("target", "_blank");
      expect(l).toHaveAttribute("rel", "noopener noreferrer");
      expect(l).toHaveTextContent("opens in a new tab");
    }
    for (const t of ["Open the AI tool you chose, in a new tab.", "Give it your target job title.", "Paste your job description, if you have one.", "Add the company details, if they are relevant.", "Paste the approved Technetics Master Prompt.", "Ask for exactly 100 interview questions, questions only, with no answers."]) {
      expect(screen.getByText(t)).toBeInTheDocument();
    }
    expect(screen.getByText(/being finalised by Technetics/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /copy prompt/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Technetics does not send anything to AI tools for you/)).toBeInTheDocument();
    expect(screen.getByText("Add your target job first")).toBeInTheDocument();
  });

  it("with a target, offers the job details to copy", async () => {
    nav.pathname = `${IP_BASE}/ai-tool`;
    renderPage(<AiToolPage />, { ...EMPTY_SESSION, target: { title: "Data Analyst", company: "Example Analytics", jd: "", extra: "", fromListing: null } });
    expect(await screen.findByRole("button", { name: "Copy job details" })).toBeEnabled();
    expect(screen.getByText("Example Analytics")).toBeInTheDocument();
  });
});

describe("step 4 · Generate exactly 100 questions", () => {
  const box = () => screen.getByLabelText("Questions from your AI tool");
  const use = () => screen.getByRole("button", { name: /Use these 100 questions in Step 6/ });

  it("the rule, the four categories without counts, and the checklist", async () => {
    nav.pathname = `${IP_BASE}/questions`;
    renderPage(<QuestionsPage />);
    expect(await screen.findByText("Generate exactly 100 interview questions — questions only, no answers.")).toBeInTheDocument();
    for (const area of ["Technical", "Scenario-based", "Project-related", "Behavioural"]) expect(screen.getByText(area)).toBeInTheDocument();
    for (const item of ["Answers", "Explanations", "Sample responses", "Model answers"]) expect(screen.getByText(item)).toBeInTheDocument();
    expect(screen.getByText(/will be confirmed by Technetics/)).toBeInTheDocument();
    const checks = screen.getAllByRole("checkbox");
    expect(checks).toHaveLength(4);
    fireEvent.click(checks[0]);
    expect(screen.getByText(/1 of 4 checked/)).toBeInTheDocument();
  });

  it("validates exactly 100, answers and repeats in the browser; nothing is sent", async () => {
    nav.pathname = `${IP_BASE}/questions`;
    renderPage(<QuestionsPage />, { ...EMPTY_SESSION, target: { title: "Data Analyst", company: "", jd: "", extra: "", fromListing: null } });
    await screen.findByLabelText("Questions from your AI tool");
    const before = calls.length;
    expect(screen.getByText("Paste your list to check it.")).toBeInTheDocument();
    expect(use()).toBeDisabled();
    fireEvent.change(box(), { target: { value: "1. What is SQL?\n2. What is Python?" } });
    expect(screen.getByText(/We found 2 questions. You need exactly 100/)).toBeInTheDocument();
    expect(use()).toBeDisabled();
    fireEvent.change(box(), { target: { value: hundred().replace("2. Question number 2?", "2. Question number 2?\nAnswer: it depends") } });
    expect(screen.getByText(/Line 3 look like answers or explanations/)).toBeInTheDocument();
    expect(use()).toBeDisabled();
    fireEvent.change(box(), { target: { value: hundred((i) => `${i + 1}. ${i === 50 ? "Question number 1?" : `Question number ${i + 1}?`}`) } });
    expect(screen.getByText("Question 51 is the same as question 1.")).toBeInTheDocument();
    fireEvent.change(box(), { target: { value: hundred((i) => `${i + 1}. Question number ${i + 1}?`) + "\n101. One too many?" } });
    expect(screen.getByText(/We found 101 questions/)).toBeInTheDocument();
    fireEvent.change(box(), { target: { value: hundred() } });
    expect(screen.getByText(/About 100 questions detected, and no answers/)).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(11);
    fireEvent.click(screen.getByRole("button", { name: "Show all 100" }));
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(101);
    expect(use()).toBeEnabled();
    fireEvent.click(use());
    expect(await screen.findByText("100 questions ready")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Track them in Step 6/ })).toHaveAttribute("href", `${IP_BASE}/progress`);
    expect(calls.length).toBe(before);
  });

  it("without a target, the list can be checked but not used yet", async () => {
    nav.pathname = `${IP_BASE}/questions`;
    renderPage(<QuestionsPage />);
    fireEvent.change(await screen.findByLabelText("Questions from your AI tool"), { target: { value: hundred() } });
    expect(screen.getByText("Add your target job before using your questions")).toBeInTheDocument();
    expect(use()).toBeDisabled();
  });

  it("replacing asks for confirmation; once a question is Prepared the set is locked", async () => {
    nav.pathname = `${IP_BASE}/questions`;
    const { unmount } = renderPage(<QuestionsPage />, withQuestions(0, 3));
    fireEvent.click(await screen.findByRole("button", { name: "Replace with a new list" }));
    fireEvent.change(box(), { target: { value: hundred((i) => `${i + 1}. New question ${i + 1}?`) } });
    fireEvent.click(use());
    expect(await screen.findByRole("alertdialog", { name: "Replace all 100 questions?" })).toHaveTextContent('3 "In Progress" statuses');
    fireEvent.click(screen.getByRole("button", { name: "Replace questions" }));
    await waitFor(() => expect(screen.getByText("100 questions ready")).toBeInTheDocument());
    unmount();
    renderPage(<QuestionsPage />, withQuestions(1));
    expect(await screen.findByText(/this question set is locked and cannot be replaced/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Replace with a new list" })).not.toBeInTheDocument();
  });
});

describe("step 5 · Prepare your own answers", () => {
  it("the seven actions, the four categories with tips, Section A links and the resources page; no answer writing", async () => {
    nav.pathname = `${IP_BASE}/prepare`;
    renderPage(<PreparePage />, withQuestions(5, 2));
    expect(await screen.findByRole("heading", { name: "100 questions are only the beginning" })).toBeInTheDocument();
    for (const a of ["Research every question", "Understand the concept", "Prepare your answer yourself", "Connect it to your projects", "Practise explaining it", "Find your weak areas", "Revise before interviews"]) {
      expect(screen.getByText(a)).toBeInTheDocument();
    }
    expect(screen.getByText(/Do not ask an AI tool to write your answers/)).toBeInTheDocument();
    const plan = screen.getByRole("list", { name: "Preparation by category" });
    expect(within(plan).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Technical", "Scenario-based", "Project-related", "Behavioural"]);
    expect(within(plan).getByText("25 of your questions · 2 prepared · 0 in progress")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Your project stories/ })).toHaveAttribute("href", "/student/phase-4/communication/project-stories");
    expect(screen.getByRole("link", { name: /Learning resources/ })).toHaveAttribute("href", IP_RESOURCES);
    expect(screen.queryAllByRole("textbox")).toEqual([]);
  });

  it("resources: no video is invented while the approved links are pending (T-4)", async () => {
    expect(LEARNING_RESOURCES).toEqual([]);
    nav.pathname = IP_RESOURCES;
    renderPage(<ResourcesPage />);
    expect(await screen.findByText(/Technetics is curating interview videos/)).toBeInTheDocument();
    expect(screen.getAllByRole("link").filter((l) => /youtube|youtu\.be/.test(l.getAttribute("href") ?? ""))).toEqual([]);
    expect(screen.getByRole("link", { name: /Back to Step 5 · Prepare your own answers/ })).toHaveAttribute("href", `${IP_BASE}/prepare`);
  });
});

describe("step 6 · Track preparation progress", () => {
  it("without questions: a guided empty state, the approved statuses and the 80 of 100 rule", async () => {
    nav.pathname = `${IP_BASE}/progress`;
    renderPage(<ProgressPage />);
    expect(await screen.findByText("Use your 100 questions first")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Go to Step 4 · Generate exactly 100 questions/ })).toHaveAttribute("href", `${IP_BASE}/questions`);
    for (const label of ["Not Started", "In Progress", "Prepared"]) expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    expect(screen.getByText(/at least 80 of your 100/)).toBeInTheDocument();
    expect(screen.getByText(/Progress is not saved in this preview/)).toBeInTheDocument();
  });

  it("dashboard: totals, percentage, remaining and by category; 79 is not enough", async () => {
    nav.pathname = `${IP_BASE}/progress`;
    renderPage(<ProgressPage />, withQuestions(79, 6));
    expect(await screen.findByText(/You marked 79 of 100 as prepared · 80 needed to complete Phase 4/)).toBeInTheDocument();
    expect(screen.getByText("Total questions").nextSibling).toHaveTextContent("100");
    expect(screen.getByText("Not yet prepared").nextSibling).toHaveTextContent("21");
    expect(screen.getByText("More needed to reach 80").nextSibling).toHaveTextContent("1");
    expect(screen.getByRole("progressbar", { name: "Technical: prepared" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Prepared (79)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "In Progress (6)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Not Started (15)" })).toBeInTheDocument();
  });

  it("marking the 80th question Prepared meets the rule", async () => {
    nav.pathname = `${IP_BASE}/progress`;
    renderPage(<ProgressPage />, withQuestions(79));
    fireEvent.click(await screen.findByRole("button", { name: "Not Started (21)" }));
    const first = within(screen.getByRole("list", { name: "Questions" })).getAllByRole("listitem")[0];
    expect(first).toHaveTextContent("Q80");
    fireEvent.click(within(first).getByRole("radio", { name: "Prepared" }));
    expect(await screen.findByText("You've reached the 80 needed for Phase 4. All 100 stay available.")).toBeInTheDocument();
    expect(within(screen.getByRole("navigation", { name: "Interview Preparation steps" })).getByRole("link", { name: /6 · Progress/ })).toContainElement(screen.getAllByLabelText("complete").at(-1)!);
  });

  it("the first Prepared asks for confirmation (it locks the set); filters, search, category and pages work", async () => {
    nav.pathname = `${IP_BASE}/progress`;
    renderPage(<ProgressPage />, withQuestions(0));
    await screen.findByText(/You marked 0 of 100 as prepared/);
    const list = () => within(screen.getByRole("list", { name: "Questions" }));
    expect(list().getAllByRole("listitem")).toHaveLength(25);
    fireEvent.click(list().getAllByRole("radio", { name: "Prepared" })[0]);
    const dialog = await screen.findByRole("alertdialog", { name: "Mark your first question as prepared?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(screen.getByText(/You marked 0 of 100/)).toBeInTheDocument();
    fireEvent.click(list().getAllByRole("radio", { name: "Prepared" })[0]);
    fireEvent.click(await screen.findByRole("button", { name: "Mark as prepared" }));
    expect(await screen.findByText(/You marked 1 of 100/)).toBeInTheDocument();
    expect(screen.getByText(/this question set is locked/)).toBeInTheDocument();
    // A second Prepared does not ask again.
    fireEvent.click(list().getAllByRole("radio", { name: "Prepared" })[1]);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByText(/You marked 2 of 100/)).toBeInTheDocument();
    fireEvent.click(list().getAllByRole("radio", { name: "In Progress" })[2]);
    expect(screen.getByRole("button", { name: "In Progress (1)" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Prepared (2)" }));
    expect(screen.getByText("Showing 2 of 100")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Clear filters/ }));
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "behavioural" } });
    expect(screen.getByText("Showing 25 of 100")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search your questions"), { target: { value: "number 8?" } });
    expect(screen.getByText("Showing 1 of 100")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search your questions"), { target: { value: "nothing matches this" } });
    expect(screen.getByText("No questions match these filters.")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /Clear filters/ })[0]);
    const pages = screen.getByRole("navigation", { name: "Question pages" });
    fireEvent.click(within(pages).getByRole("button", { name: "Page 4" }));
    expect(list().getAllByRole("listitem")[0]).toHaveTextContent("Q76");
    fireEvent.change(screen.getByLabelText("Category of question 76"), { target: { value: "technical" } });
    expect(screen.getByLabelText("Category of question 76")).toHaveValue("technical");
  });
});

/** Stub the desktop media query (at least 1024 px); `resize` flips it and notifies listeners. */
function stubViewport(desktop: boolean) {
  const listeners = new Set<() => void>();
  const vp = { desktop };
  vi.stubGlobal("matchMedia", (media: string) => ({
    media,
    get matches() {
      return vp.desktop;
    },
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  }));
  return {
    resize(d: boolean) {
      vp.desktop = d;
      act(() => listeners.forEach((l) => l()));
    },
  };
}

describe("step 6 · pagination (DV-5, UX §3.3.2: 25 per page on desktop, 10 on mobile, Show all)", () => {
  const list = () => within(screen.getByRole("list", { name: "Questions" }));
  const pager = () => within(screen.getByRole("navigation", { name: "Question pages" }));
  const numbers = () => list().getAllByRole("listitem").map((li) => Number(/Q(\d+)/.exec(li.textContent ?? "")![1]));
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  /** Phones and tablets (10 per page): the pager below the list has Previous / Next and a page list (UX-M4). */
  const goToPage = (n: number) => fireEvent.change(pager().getByLabelText("Go to page"), { target: { value: String(n - 1) } });

  it("desktop: 25 per page with numbered pages; Show all lists all 100 in order and returns to the same page", async () => {
    stubViewport(true);
    nav.pathname = `${IP_BASE}/progress`;
    renderPage(<ProgressPage />, withQuestions(0));
    await screen.findByText(/You marked 0 of 100/);
    expect(numbers()).toEqual(range(1, 25));
    expect(pager().getAllByRole("button", { name: /^Page \d+$/ })).toHaveLength(4);
    expect(pager().getByText("Questions 1–25 of 100 · page 1 of 4")).toBeInTheDocument();
    fireEvent.click(pager().getByRole("button", { name: "Page 2" }));
    expect(numbers()).toEqual(range(26, 50));
    expect(pager().getByRole("button", { name: "Page 2" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(pager().getByRole("button", { name: "Show all 100" }));
    expect(numbers()).toEqual(range(1, 100));
    expect(pager().getByText("Showing all 100 questions")).toBeInTheDocument();
    expect(pager().queryByRole("button", { name: /^Page \d+$/ })).not.toBeInTheDocument();
    fireEvent.click(pager().getByRole("button", { name: "Show 25 per page" }));
    expect(numbers()).toEqual(range(26, 50));
  });

  it("mobile: 10 per page; a status changed while showing all is kept when going back to pages", async () => {
    stubViewport(false);
    nav.pathname = `${IP_BASE}/progress`;
    renderPage(<ProgressPage />, withQuestions(0));
    await screen.findByText(/You marked 0 of 100/);
    expect(numbers()).toEqual(range(1, 10));
    // Ten pages: a page list instead of ten buttons, plus Previous / Next.
    expect(pager().queryByRole("button", { name: /^Page \d+$/ })).not.toBeInTheDocument();
    expect(within(pager().getByLabelText("Go to page")).getAllByRole("option")).toHaveLength(10);
    expect(pager().getByRole("button", { name: /Previous page/ })).toBeDisabled();
    fireEvent.click(pager().getByRole("button", { name: /Next page/ }));
    expect(numbers()).toEqual(range(11, 20));
    goToPage(3);
    expect(numbers()).toEqual(range(21, 30));
    expect(pager().getByText("Questions 21–30 of 100 · page 3 of 10")).toBeInTheDocument();
    fireEvent.click(pager().getByRole("button", { name: "Show all 100" }));
    expect(numbers()).toEqual(range(1, 100));
    fireEvent.click(within(screen.getByRole("group", { name: "Status of question 95" })).getByRole("radio", { name: "In Progress" }));
    expect(screen.getByRole("button", { name: "In Progress (1)" })).toBeInTheDocument();
    fireEvent.click(pager().getByRole("button", { name: "Show 10 per page" }));
    expect(numbers()).toEqual(range(21, 30));
    goToPage(10);
    expect(numbers()).toEqual(range(91, 100));
    expect(pager().getByRole("button", { name: /Next page/ })).toBeDisabled();
    expect(within(screen.getByRole("group", { name: "Status of question 95" })).getByRole("radio", { name: "In Progress" })).toBeChecked();
  });

  it("switching between phone and desktop width keeps the same questions in view", async () => {
    const vp = stubViewport(false);
    nav.pathname = `${IP_BASE}/progress`;
    renderPage(<ProgressPage />, withQuestions(0));
    await screen.findByText(/You marked 0 of 100/);
    goToPage(3);
    vp.resize(true);
    expect(numbers()).toEqual(range(1, 25)); // contains Q21–Q30
    expect(pager().getByText("Questions 1–25 of 100 · page 1 of 4")).toBeInTheDocument();
    fireEvent.click(pager().getByRole("button", { name: "Page 3" }));
    vp.resize(false);
    expect(numbers()).toEqual(range(51, 60));
    expect(pager().getByText("Questions 51–60 of 100 · page 6 of 10")).toBeInTheDocument();
  });

  it("changing a filter goes back to the first page; fewer matches than a page hide the page controls", async () => {
    stubViewport(false);
    nav.pathname = `${IP_BASE}/progress`;
    renderPage(<ProgressPage />, withQuestions(0));
    await screen.findByText(/You marked 0 of 100/);
    goToPage(5);
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "behavioural" } });
    expect(numbers()).toEqual([4, 8, 12, 16, 20, 24, 28, 32, 36, 40]);
    expect(pager().getByText("Questions 1–10 of 25 · page 1 of 3")).toBeInTheDocument();
    expect(pager().getByRole("button", { name: "Show all 25" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search your questions"), { target: { value: "number 8?" } });
    expect(numbers()).toEqual([8]);
    expect(screen.queryByRole("navigation", { name: "Question pages" })).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Question list pages (top)" })).not.toBeInTheDocument();
  });

  it("UX-M4 · a pager above the list shows the position and pages without scrolling to the end", async () => {
    stubViewport(true);
    nav.pathname = `${IP_BASE}/progress`;
    renderPage(<ProgressPage />, withQuestions(0));
    await screen.findByText(/You marked 0 of 100/);
    const top = within(screen.getByRole("navigation", { name: "Question list pages (top)" }));
    // It comes before the list, and the list before the full pager.
    const topNav = screen.getByRole("navigation", { name: "Question list pages (top)" });
    const listEl = screen.getByRole("list", { name: "Questions" });
    const bottomNav = screen.getByRole("navigation", { name: "Question pages" });
    expect(topNav.compareDocumentPosition(listEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(listEl.compareDocumentPosition(bottomNav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(top.getByText("Questions 1–25 of 100 · page 1 of 4")).toBeInTheDocument();
    // Only the pager below the list is a live region, so a change is announced once.
    expect(topNav.querySelector("[aria-live]")).toBeNull();
    expect(top.getByRole("button", { name: /Previous page/ })).toBeDisabled();
    fireEvent.click(top.getByRole("button", { name: /Next page/ }));
    expect(numbers()).toEqual(range(26, 50));
    expect(pager().getByRole("button", { name: "Page 2" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(top.getByRole("button", { name: "Show all 100" }));
    expect(numbers()).toEqual(range(1, 100));
    expect(top.getByText("Showing all 100 questions")).toBeInTheDocument();
    fireEvent.click(top.getByRole("button", { name: "Show 25 per page" }));
    expect(numbers()).toEqual(range(26, 50));
  });

  it("UX-M4 · a question card shows its status once (in the status choice) and keeps the category control", async () => {
    stubViewport(true);
    nav.pathname = `${IP_BASE}/progress`;
    renderPage(<ProgressPage />, withQuestions(0));
    await screen.findByText(/You marked 0 of 100/);
    const card = list().getAllByRole("listitem")[0];
    expect(within(card).getByRole("radio", { name: "Not Started" })).toBeChecked();
    expect(within(card).getAllByText("Not Started")).toHaveLength(1);
    expect(within(card).getByLabelText("Category of question 1")).toBeInTheDocument();
  });
});

describe("step 1 · Phase 1 listing option (DV-7, UX §3.1, O-3)", () => {
  const option = (name: string) => screen.getByRole("radio", { name: new RegExp(`^${name}`) });
  const save = () => fireEvent.click(screen.getByRole("button", { name: /Save target for this session/ }));

  it("offers three ways to add a job description; Paste is selected first, as before", async () => {
    nav.pathname = `${IP_BASE}/target`;
    renderPage(<TargetPage />);
    expect(await screen.findByRole("radio", { name: /^Use one of my Phase 1 job listings/ })).not.toBeChecked();
    expect(screen.getByRole("group", { name: "How will you add the job description?" })).toBeInTheDocument();
    expect(option("Paste a job description")).toBeChecked();
    expect(option("Start with the job title only")).not.toBeChecked();
    expect(screen.getByLabelText("Job description (optional, recommended)")).toBeInTheDocument();
  });

  it("several listings: choose a role and a listing, read its description, use it, and save it as the target", async () => {
    nav.pathname = `${IP_BASE}/target`;
    renderPage(<TargetPage />);
    fireEvent.click(await screen.findByRole("radio", { name: /^Use one of my Phase 1 job listings/ }));
    expect(screen.queryByLabelText("Job description (optional, recommended)")).not.toBeInTheDocument();
    const role = screen.getByLabelText("Role from your Phase 1 research");
    // Only roles with listings; the preferred role first.
    expect(within(role).getAllByRole("option").map((o) => o.textContent)).toEqual(["Data Analyst (preferred role) · 2 listings", "Python Developer · 1 listing"]);
    expect(role).toHaveValue("r1");
    const group = await screen.findByRole("group", { name: "Job listings for Data Analyst" });
    expect(within(group).getAllByRole("radio")).toHaveLength(2);
    fireEvent.click(within(group).getByRole("radio", { name: /Example Analytics · Junior Data Analyst/ }));
    expect(screen.getByRole("region", { name: "Job description from listing 1 (read-only)" })).toHaveTextContent(JD_OK);
    expect(screen.getByRole("list", { name: "Required skills for Junior Data Analyst at Example Analytics" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Use this listing/ }));
    expect(screen.getByLabelText("Target job title (required)")).toHaveValue("Junior Data Analyst");
    expect(screen.getByLabelText("Company (optional)")).toHaveValue("Example Analytics");
    expect(screen.getByText(/Using your Phase 1 listing/)).toHaveTextContent(`Its job description (${JD_OK.length} characters) is included.`);
    // Another role loads its own listings from Phase 1 (read-only).
    fireEvent.change(role, { target: { value: "r2" } });
    expect(await screen.findByRole("group", { name: "Job listings for Python Developer" })).toHaveTextContent("Demo Software · Python Developer");
    expect(calls.some((c) => c.url.endsWith("/student/phase-1/roles/r2/listings"))).toBe(true);
    save();
    expect(await screen.findByText("Taken from one of your Phase 1 job listings.")).toBeInTheDocument();
    expect(screen.getByText("Junior Data Analyst")).toBeInTheDocument();
    expect(screen.getByText(/^Analyse sales data with SQL and Python/)).toBeInTheDocument();
  });

  it("a listing without a usable description fills only the job title and company", async () => {
    nav.pathname = `${IP_BASE}/target`;
    renderPage(<TargetPage />);
    fireEvent.click(await screen.findByRole("radio", { name: /^Use one of my Phase 1 job listings/ }));
    fireEvent.click(within(await screen.findByRole("group", { name: "Job listings for Data Analyst" })).getByRole("radio", { name: /Sample Retail · Data Analyst/ }));
    expect(screen.getByText("This listing's description is shorter than 200 characters, so it can't be used as the job description. Using this listing fills in the job title and company only.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Use this listing/ }));
    expect(screen.getByText(/Its job description is not included/)).toBeInTheDocument();
    save();
    expect(await screen.findByText(/None: you are starting with the job title only/)).toBeInTheDocument();
    expect(screen.getByText("Sample Retail")).toBeInTheDocument();
  });

  it("choosing the listing option without using a listing is explained, and nothing is saved", async () => {
    nav.pathname = `${IP_BASE}/target`;
    renderPage(<TargetPage />);
    fireEvent.change(await screen.findByLabelText("Target job title (required)"), { target: { value: "Data Analyst" } });
    fireEvent.click(await screen.findByRole("radio", { name: /^Use one of my Phase 1 job listings/ }));
    await screen.findByRole("group", { name: "Job listings for Data Analyst" });
    save();
    expect(screen.getByRole("alert")).toHaveTextContent("Choose one of your Phase 1 job listings and select “Use this listing”, or choose another option.");
    expect(screen.getByLabelText("Role from your Phase 1 research")).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  });

  it("no listings: the option is not offered and the page explains why, with a link to Phase 1", async () => {
    serve(phase1(), [ROLES[2]]); // a role with 0 listings only
    nav.pathname = `${IP_BASE}/target`;
    renderPage(<TargetPage />);
    expect(await screen.findByText(/You have no Phase 1 job listings yet, so you can paste a job description or start with the job title/)).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /^Use one of my Phase 1 job listings/ })).not.toBeInTheDocument();
    expect(option("Paste a job description")).toBeInTheDocument();
    expect(option("Start with the job title only")).toBeInTheDocument();
    const group = screen.getByRole("group", { name: "How will you add the job description?" });
    expect(within(group).getByRole("link", { name: "Open Phase 1 · Core Skills" })).toHaveAttribute("href", "/student/phase-1");
  });

  it("listings that cannot be loaded: the option is not offered and the student can try again", async () => {
    serve();
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith("/student/phase-1/roles") ? (calls.push({ method: "GET", url: String(input) }), json(500, { status: 500, code: "server_error", title: "Error" })) : base(input, init),
    );
    nav.pathname = `${IP_BASE}/target`;
    renderPage(<TargetPage />);
    expect(await screen.findByText(/Your Phase 1 job listings could not be loaded/)).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /^Use one of my Phase 1 job listings/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Try again/ })).toBeInTheDocument();
  });

  it("job title only: company and description stay optional; a pasted description is kept but not saved", async () => {
    nav.pathname = `${IP_BASE}/target`;
    renderPage(<TargetPage />);
    fireEvent.change(await screen.findByLabelText("Target job title (required)"), { target: { value: "Cloud Engineer" } });
    fireEvent.change(screen.getByLabelText("Job description (optional, recommended)"), { target: { value: "Build dashboards." } });
    expect(screen.getByText(/Job description is too short/)).toBeInTheDocument();
    fireEvent.click(option("Start with the job title only"));
    expect(screen.queryByText(/Job description is too short/)).not.toBeInTheDocument();
    expect(screen.getByText(/The job description you pasted is kept here in case you switch back/)).toBeInTheDocument();
    fireEvent.click(option("Paste a job description"));
    expect(screen.getByLabelText("Job description (optional, recommended)")).toHaveValue("Build dashboards.");
    fireEvent.click(option("Start with the job title only"));
    save();
    expect(await screen.findByText(/None: you are starting with the job title only/)).toBeInTheDocument();
    expect(screen.getByText("Cloud Engineer")).toBeInTheDocument();
    expect(screen.getByText(/Not added \(preparing for the role in general\)/)).toBeInTheDocument();
  });

  it("editing a target taken from a listing opens the listing option; switching to Paste makes its text editable", async () => {
    nav.pathname = `${IP_BASE}/target`;
    renderPage(<TargetPage />, { ...EMPTY_SESSION, target: { title: "Junior Data Analyst", company: "Example Analytics", jd: JD_OK, extra: "", fromListing: { company: "Example Analytics", jobTitle: "Junior Data Analyst" } } });
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    expect(await screen.findByRole("radio", { name: /^Use one of my Phase 1 job listings/ })).toBeChecked();
    expect(screen.getByText(/Using your Phase 1 listing/)).toHaveTextContent("Junior Data Analyst at Example Analytics");
    fireEvent.click(option("Paste a job description"));
    expect(screen.getByLabelText("Job description (optional, recommended)")).toHaveValue(JD_OK);
    save();
    expect(await screen.findByText("Saved for this session.")).toBeInTheDocument();
  });
});

describe("step 7 · Apply to companies", () => {
  it("how to apply, real Phase 1 listings without application links, the checklist and the final message", async () => {
    nav.pathname = `${IP_BASE}/apply`;
    renderPage(<ApplyPage />);
    expect(await screen.findByRole("heading", { name: "Prepare. Practise. Apply." })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /Review companies and job listings/ })).toHaveAttribute("href", "/student/phase-1/roles");
    expect(await screen.findByText("Junior Data Analyst")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Use this job as my target/ })).not.toBeInTheDocument();
    expect(screen.getByText(/does not apply on your behalf/)).toBeInTheDocument();
    expect(screen.getByText(/does not guarantee an interview or a job offer/)).toBeInTheDocument();
    expect(screen.getByText(/do not include application links/)).toBeInTheDocument();
    expect(screen.getAllByRole("link").filter((l) => /^https?:/.test(l.getAttribute("href") ?? ""))).toEqual([]);
    const checks = screen.getAllByRole("checkbox");
    expect(checks).toHaveLength(7);
    fireEvent.click(checks[0]);
    fireEvent.click(checks[1]);
    expect(screen.getByText(/2 of 7 ready/)).toBeInTheDocument();
    const footer = screen.getByRole("navigation", { name: "Step navigation" });
    expect(within(footer).getAllByRole("link").at(-1)).toHaveAttribute("href", IP_BASE);
  });
});

describe("the session is in memory only", () => {
  it("a new session (as after a refresh) starts empty", async () => {
    nav.pathname = `${IP_BASE}/progress`;
    const first = renderPage(<ProgressPage />, withQuestions(50));
    expect(await screen.findByText(/You marked 50 of 100/)).toBeInTheDocument();
    first.unmount();
    renderPage(<ProgressPage />);
    expect(await screen.findByText("Use your 100 questions first")).toBeInTheDocument();
  });

  it("nothing is written to browser storage", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    nav.pathname = `${IP_BASE}/target`;
    renderPage(<TargetPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Data Scientist" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Save target for this session/ })));
    expect(setItem).not.toHaveBeenCalled();
    expect(document.cookie).toBe("");
    setItem.mockRestore();
  });
});

describe("visual corrections UX-M2, M3, M5, M6, M7 (PHASE_4B_VISUAL_CORRECTION_REPORT)", () => {
  it("UX-M2 · Step 1 offers the three ways to start once, as one radio group, with the same explanations (DV-20)", async () => {
    nav.pathname = `${IP_BASE}/target`;
    renderPage(<TargetPage />);
    const group = await screen.findByRole("group", { name: "How will you add the job description?" });
    expect(screen.queryByRole("heading", { name: "Three ways to start" })).not.toBeInTheDocument();
    // The listing option is offered once the Phase 1 roles have loaded.
    await waitFor(() => expect(within(group).getAllByRole("radio")).toHaveLength(3));
    const paste = within(group).getByRole("radio", { name: /^Paste a job description/ });
    expect(paste).toBeChecked();
    expect(paste).toHaveAccessibleName(expect.stringContaining("Most specific questions"));
    expect(paste).toHaveAccessibleName(expect.stringContaining("Gives the most specific questions, because the AI tool sees the exact skills and duties the employer lists."));
    expect(within(group).getByRole("radio", { name: /^Use one of my Phase 1 job listings/ })).toBeInTheDocument();
    expect(within(group).getByRole("radio", { name: /^Start with the job title only/ })).toHaveAccessibleName(expect.stringContaining("Enough to begin."));
    // The "company and job details" explanation now sits with the Company field.
    expect(screen.getByText(/Gives questions shaped around that employer and the job's main skills\./)).toBeInTheDocument();
    // Pasted text is kept when another option is chosen and restored when switching back.
    const jd = screen.getByLabelText("Job description (optional, recommended)");
    fireEvent.change(jd, { target: { value: JD_OK } });
    fireEvent.click(within(group).getByRole("radio", { name: /^Start with the job title only/ }));
    expect(screen.getByText(/The job description you pasted is kept here in case you switch back/)).toBeInTheDocument();
    fireEvent.click(paste);
    expect(screen.getByLabelText("Job description (optional, recommended)")).toHaveValue(JD_OK);
  });

  it("UX-M3 · Step 4: the paste box has a maximum height, and the result and the action come before the preview table", async () => {
    nav.pathname = `${IP_BASE}/questions`;
    renderPage(<QuestionsPage />, { ...EMPTY_SESSION, target: { title: "Data Analyst", company: "", jd: "", extra: "", fromListing: null } });
    const box = await screen.findByLabelText("Questions from your AI tool");
    expect(box.className).toMatch(/max-h-\[22rem\]/);
    expect(box.className).toMatch(/overflow-y-auto/);
    fireEvent.change(box, { target: { value: hundred() } });
    const result = screen.getByText(/About 100 questions detected, and no answers/);
    const use = screen.getByRole("button", { name: "Use these 100 questions in Step 6" });
    const table = screen.getByRole("table");
    expect(box.compareDocumentPosition(result) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(result.compareDocumentPosition(use) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(use.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(use).toBeEnabled();
    // The rules are unchanged: 99 questions, a duplicate or an answer still block the list.
    fireEvent.change(box, { target: { value: hundred().split("\n").slice(0, 99).join("\n") } });
    expect(screen.getByText(/We found 99 questions. You need exactly 100/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use these 100 questions in Step 6" })).toBeDisabled();
  });

  it("UX-M5 · the empty-state button may wrap and is full width on phones", async () => {
    nav.pathname = `${IP_BASE}/progress`;
    renderPage(<ProgressPage />);
    const link = await screen.findByRole("link", { name: /Go to Step 4 · Generate exactly 100 questions/ });
    expect(link.className).toMatch(/whitespace-normal/);
    expect(link.className).toMatch(/\bw-full\b/);
    expect(link.className).toMatch(/sm:w-auto/);
    expect(link.className).toMatch(/h-auto/);
  });

  it("UX-M6 · the preview notice keeps every disclosure: a short line on phones and the full text one tap away", async () => {
    nav.pathname = `${IP_BASE}/companies`;
    renderPage(<CompaniesPage />);
    const note = (await screen.findAllByRole("note")).find((n) => n.textContent?.includes("not yet available to students"))!;
    expect(note).toHaveTextContent("Preview: nothing on these pages is saved, and your work is lost when you refresh or close the page.");
    const details = note.querySelector("details")!;
    expect(within(details as HTMLElement).getByText("More about this preview")).toBeInTheDocument();
    expect(details).toHaveTextContent("Nothing on these pages is saved or sent anywhere, and it does not change your Phase 4 progress.");
    expect(details).toHaveTextContent("It is not saved, and it is lost when you refresh or close the page.");
    // Step 2: the listings come before the guidance.
    const listings = await screen.findByRole("heading", { level: 2, name: "Companies and job opportunities" });
    const how = screen.getByRole("heading", { level: 2, name: "How to explore" });
    expect(listings.compareDocumentPosition(how) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("UX-M6 · Step 4 puts the review area right after the central rule", async () => {
    nav.pathname = `${IP_BASE}/questions`;
    const { container } = renderPage(<QuestionsPage />);
    await screen.findByRole("heading", { level: 2, name: "Review your questions" });
    const rule = container.querySelector("#central-rule")!;
    const review = screen.getByRole("heading", { level: 2, name: "Review your questions" });
    const areas = screen.getByRole("heading", { level: 2, name: "The four preparation categories" });
    expect(rule.compareDocumentPosition(review) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(review.compareDocumentPosition(areas) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  const pages: [string, () => React.ReactElement, string[]][] = [
    ["target", () => <TargetPage />, ["About this step", "Write down your target", "Use your Phase 1 research"]],
    ["companies", () => <CompaniesPage />, ["About this step", "Companies and job opportunities", "How to explore", "Your Phase 1 Core Skills research"]],
    ["ai-tool", () => <AiToolPage />, ["About this step", "Choose your AI tool", "How to use it", "Your job details", "The Technetics Master Prompt"]],
    ["questions", () => <QuestionsPage />, ["About this step", "The central rule", "Review your questions", "The four preparation categories", "Before you continue"]],
    ["prepare", () => <PreparePage />, ["About this step", "How to prepare each answer", "Prepare by category", "Use what you built in Section A", "Videos to help you prepare"]],
    ["progress", () => <ProgressPage />, ["About this step", "How each question is tracked", "Your preparation checkpoints"]],
    ["apply", () => <ApplyPage />, ["About this step", "How to apply", "Your Phase 1 companies and listings", "Before you apply"]],
  ];
  for (const [path, page, labels] of pages) {
    it(`UX-M7 · ${path}: "On this page" links to every section of the page, and each target exists`, async () => {
      nav.pathname = `${IP_BASE}/${path}`;
      const { container } = renderPage(page());
      const onPage = await screen.findByRole("navigation", { name: "On this page" });
      // Shown only from 1280 px (hidden below that).
      expect(onPage.parentElement!.className).toMatch(/\bhidden\b.*xl:block|xl:block.*\bhidden\b/);
      const links = within(onPage).getAllByRole("link");
      expect(links.map((a) => a.textContent)).toEqual(labels);
      for (const a of links) {
        const id = a.getAttribute("href")!.slice(1);
        expect(container.querySelector(`#${CSS.escape(id)}`), `#${id} on ${path}`).not.toBeNull();
      }
    });
  }

  it("UX-M7 · Step 6 with questions adds the tracker sections to \"On this page\"", async () => {
    nav.pathname = `${IP_BASE}/progress`;
    const { container } = renderPage(<ProgressPage />, withQuestions(0));
    const onPage = await screen.findByRole("navigation", { name: "On this page" });
    expect(within(onPage).getAllByRole("link").map((a) => a.textContent)).toEqual(["About this step", "Your preparation", "Your 100 questions", "How each question is tracked", "Your preparation checkpoints"]);
    expect(container.querySelector("#your-preparation")).not.toBeNull();
    expect(container.querySelector("#your-questions")).not.toBeNull();
  });
});
