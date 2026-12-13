import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PracticeTimer, WordMeter } from "@/components/phase4/inputs";
import { overclaims, speakingSeconds, wordCount, type Phase4Overview, type ProjectStory } from "@/lib/api/phase4";
import CommunicationPage from "./communication/page";
import FoundationsPage from "./communication/foundations/page";
import IntroductionPage from "./communication/introduction/page";
import StoriesPage from "./communication/project-stories/page";
import ShowcasePage from "./communication/showcase/page";
import { LEGACY_PHASE4_LINKS } from "@/lib/phase4-links";
import nextConfig from "../../../../next.config";
import InterviewPage from "./interview/page";
import InterviewLayout from "./interview/layout";
import Phase4Layout from "./layout";
import OverviewPage from "./page";
import { InterviewPrepIntegration } from "@/components/phase4/section-b";
import { INTERVIEW_PREP_RELEASED } from "@/lib/interview-prep-guard";

const nav = vi.hoisted(() => ({ pathname: "/student/phase-4" }));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  usePathname: () => nav.pathname,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/student/gates", () => ({ AdmittedOnly: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(), dismiss: vi.fn() } }));

const fetchMock = vi.fn();
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
beforeEach(() => {
  nav.pathname = "/student/phase-4";
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("ResizeObserver", ResizeObserverStub); // jsdom lacks it; Radix checkboxes use it
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const DIMS = ["pace", "tone", "clarity", "pauses", "confidence", "body_language"];
const SELF = ["introduce_self", "explain_projects", "speak_confidently", "explain_simply", "answer_questions", "present_honestly"];

function overview(patch: Partial<Phase4Overview> = {}): Phase4Overview {
  const base: Phase4Overview = {
    access_policy: "open",
    phase: { status: "locked", completed_at: null, completed_by_validation: false, eligible_for_completion: false },
    editable: true,
    content: {
      modules: [
        { number: 1, key: "introduction", title: "My Introduction", summary: "s", intro: ["Write three versions."], lessons: [] },
        { number: 3, key: "speaking", title: "Speaking Practice", summary: "s", intro: ["Nothing is recorded."], lessons: [{ key: "pace", title: "Pace", points: ["Slow down."], appropriate: [], inappropriate: [] }] },
      ],
      items: [
        { key: "intro.30s", module: "introduction", group: "introductions", title: "30-second introduction", prompt: "Who you are.", min_words: 45, max_words: 90, hint: "", example: "Example only: hello.", original: "", has_question: false, allows_reflection: false, target_seconds: 30 },
      ],
      checks: [],
      story_fields: [
        { key: "what", label: "What", prompt: "What is it?", min_words: 15, max_chars: 1500 },
        { key: "tools", label: "Tools", prompt: "Tools used.", min_words: 3, max_chars: 2000 },
      ],
      story_example: "Example only (What): an analysis.",
      interview_groups: [],
      exercises: [{ key: "intro_60", label: "60-second introduction" }],
      speaking_dimensions: DIMS.map((k) => ({ key: k, label: k })),
      assessment_dimensions: SELF.map((k) => ({ key: k, label: `I can ${k}` })),
      baseline_explanation: "This first self-assessment records your starting point.",
      words_per_minute: 130,
      limits: { question_words: [5, 40], reflection_max_words: 150, session_seconds: [10, 900], session_reflection_words: [5, 120], assessment_note_chars: 1000 },
      overclaim_phrases: ["expert", "100% accurate"],
      humility_hint: "Consider measured language.",
      job_ready_note: "Job Ready is not a guarantee of employment.",
    },
    responses: {},
    stories: { sql: null, python: null, power_bi: null },
    project_options: { sql: [], python: [], power_bi: [] },
    practice_sessions: [],
    practice_session_count: 0,
    checks: [],
    assessments: { baseline: null, final: null },
    modules: [
      { key: "introduction", title: "My Introduction", met: false, current: 0, target: 3, problems: ["30-second introduction: not written yet."] },
      { key: "project_stories", title: "My Project Stories", met: false, current: 0, target: 3, problems: [] },
      { key: "speaking", title: "Speaking Practice", met: false, current: 0, target: 3, problems: [] },
      { key: "professional", title: "Professional Communication", met: false, current: 0, target: 4, problems: [] },
      { key: "interview", title: "Interview Q&A", met: false, current: 0, target: 12, problems: [] },
      { key: "showcase", title: "Final Showcase", met: false, current: 0, target: 11, problems: [] },
    ],
    requirements: [],
    submission: { state: "incomplete", message: "0 of 6 modules are complete. Finish the rest to submit." },
    interview_job: null,
    storage_note: "Only your written text, ratings and practice log are saved. Nothing is recorded or uploaded.",
  };
  return { ...base, ...patch };
}

/** A small stateful fake server: a successful write becomes the state later reads return. */
function route(ov: Phase4Overview, onWrite?: (url: string, init: RequestInit) => Response) {
  let state = ov;
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (method !== "GET" && onWrite) {
      const res = onWrite(url, init ?? {});
      if (res.ok) state = (await res.clone().json()) as Phase4Overview;
      return res;
    }
    if (url.endsWith("/student/phase-4")) return json(200, state);
    return json(404, { status: 404, code: "not_found", title: "Not found" });
  });
}

function renderPage(page: React.ReactElement) {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{page}</QueryClientProvider>);
}

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");

describe("Phase 4 text helpers (same rules as the server)", () => {
  it("counts words with letters or digits only", () => {
    expect(wordCount("")).toBe(0);
    expect(wordCount("  Hello,   world!  ")).toBe(2);
    expect(wordCount("I'm a B.Tech graduate")).toBe(4);
    expect(wordCount("Sales grew 12% in Q3 — see below")).toBe(7);
    expect(wordCount("🙂 👍 — …")).toBe(0);
  });
  it("estimates speaking time and finds overclaiming phrases on word boundaries", () => {
    expect(speakingSeconds(130, 130)).toBe(60);
    expect(overclaims("I am an Expert and it is 100% accurate", ["expert", "100% accurate"])).toEqual(["expert", "100% accurate"]);
    expect(overclaims("an experienced analyst", ["expert"])).toEqual([]);
  });
});

describe("PracticeTimer (browser only)", () => {
  it("starts, pauses, resets and shows overtime without any media access", () => {
    vi.useFakeTimers();
    const getUserMedia = vi.fn();
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia } });
    render(<PracticeTimer presets={[30, 60]} defaultTarget={30} />);
    const display = screen.getByTestId("timer-display");
    expect(display).toHaveTextContent("0:00");
    fireEvent.click(screen.getByRole("button", { name: /start/i }));
    act(() => vi.advanceTimersByTime(12_000));
    expect(display).toHaveTextContent("0:12");
    fireEvent.click(screen.getByRole("button", { name: /pause/i }));
    act(() => vi.advanceTimersByTime(5_000));
    expect(display).toHaveTextContent("0:12");
    fireEvent.click(screen.getByRole("button", { name: /resume/i }));
    act(() => vi.advanceTimersByTime(25_000));
    expect(display).toHaveTextContent("0:37");
    expect(screen.getByText(/over the target/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /reset/i }));
    expect(display).toHaveTextContent("0:00");
    expect(getUserMedia).not.toHaveBeenCalled();
  });
});

describe("Speaking-time advisory and timer presets", () => {
  const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");

  it("warns only when the estimate is more than 20% over the target, and stays within the word range", () => {
    // 30 s target at 130 wpm: 36 s is the limit, i.e. 78 words (36.0 s) is fine and 79 words (36.5 s) is over.
    const { rerender } = render(<WordMeter text={words(78)} min={45} max={90} wpm={130} targetSeconds={30} />);
    expect(screen.queryByTestId("time-advisory")).not.toBeInTheDocument();
    rerender(<WordMeter text={words(79)} min={45} max={90} wpm={130} targetSeconds={30} />);
    expect(screen.getByTestId("time-advisory")).toHaveTextContent(/about 0:36 to say, 22% longer than the 0:30 target.*you can still save/i);
    expect(screen.getByTestId("word-count")).toHaveTextContent("79 words · aim for 45–90");
    rerender(<WordMeter text={words(79)} min={45} max={90} wpm={130} />);
    expect(screen.queryByTestId("time-advisory")).not.toBeInTheDocument();
  });

  it("explains that the target time can be changed after pausing", () => {
    render(<PracticeTimer presets={[30, 60]} defaultTarget={30} />);
    expect(screen.queryByTestId("preset-hint")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /start/i }));
    expect(screen.getByTestId("preset-hint")).toHaveTextContent("Pause the timer to change the target time.");
    expect(screen.getByRole("radio", { name: "0:30" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /pause/i }));
    expect(screen.queryByTestId("preset-hint")).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "0:30" })).toBeEnabled();
  });
});

describe("Phase 4 pages", () => {
  it("overview asks for confirmation before locking the starting point", async () => {
    const user = userEvent.setup();
    let body: unknown = null;
    route(overview(), (url, init) => {
      body = JSON.parse(String(init.body));
      return json(200, overview({ assessments: { baseline: { ratings: Object.fromEntries(SELF.map((k) => [k, 3])), note: null, confirmed_at: "2026-11-22T10:00:00Z", updated_at: "2026-11-22T10:00:00Z", locked: true }, final: null } }));
    });
    renderPage(<OverviewPage />);
    expect(await screen.findByText(/records your starting point/i)).toBeInTheDocument();
    expect(screen.getByText(/not a guarantee of employment/i)).toBeInTheDocument();
    const save = screen.getByRole("button", { name: /save my starting point/i });
    expect(save).toBeDisabled();
    // Five-star control: each star is a radio named "<statement>: N out of 5 stars".
    for (const k of SELF) await user.click(screen.getByRole("radio", { name: `I can ${k}: 3 out of 5 stars` }));
    await user.click(save);
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/cannot be changed/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: /yes, save my starting point/i }));
    await waitFor(() => expect(body).toMatchObject({ confirmed: true }));
    // The API still receives plain integers 1-5 (unchanged request format).
    expect((body as { ratings: Record<string, number> }).ratings).toEqual(Object.fromEntries(SELF.map((k) => [k, 3])));
    expect(await screen.findByText(/It cannot be changed\./)).toBeInTheDocument();
  });

  it("introduction shows live word count, speaking time and a humility hint", async () => {
    const user = userEvent.setup();
    route(overview());
    renderPage(<IntroductionPage />);
    const box = await screen.findByLabelText(/30-second introduction: your answer/i);
    await user.type(box, "I am an expert in SQL");
    expect(screen.getByTestId("word-count")).toHaveTextContent("6 words · aim for 45–90 (39 more needed)");
    expect(screen.getByRole("note")).toHaveTextContent(/“expert”/);
    expect(screen.getByRole("note")).toHaveTextContent(/suggestion, not an error/);
    fireEvent.change(box, { target: { value: words(65) } });
    expect(screen.getByTestId("word-count")).toHaveTextContent("65 words · aim for 45–90");
    expect(screen.getByText(/≈ 0:30 spoken · target 0:30/)).toBeInTheDocument();
  });

  it("introduction shows the server's validation message on the field", async () => {
    const user = userEvent.setup();
    route(overview(), () =>
      json(422, { status: 422, code: "too_short", title: "Invalid", detail: "30-second introduction: write at least 45 words (now 3).", errors: [{ field: "response", code: "too_short", message: "30-second introduction: write at least 45 words (now 3)." }] }),
    );
    renderPage(<IntroductionPage />);
    await user.type(await screen.findByLabelText(/30-second introduction: your answer/i), "too short here");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/write at least 45 words \(now 3\)/)).toBeInTheDocument();
  });

  it("project stories link to Phase 3 when there are no repositories, and flag needs_review", async () => {
    const story: ProjectStory = {
      category: "sql", repo_slot: null, repository: null, fields: { what: words(20), tools: "SQL and PostgreSQL" }, honesty_confirmed: true,
      hints: [], updated_at: "2026-11-22T10:00:00Z", status: "needs_review", missing_fields: [],
      review_reason: "The Phase 3 repository for this story was removed. Choose a repository again.",
    };
    route(overview({
      stories: { sql: story, python: null, power_bi: null },
      project_options: { sql: [{ slot: 2, title: "Retail KPIs", url: "https://github.com/example-student/retail" }], python: [], power_bi: [] },
    }));
    renderPage(<StoriesPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/was removed/);
    expect(screen.getByRole("alert")).toHaveTextContent(/Your written story is kept/);
    expect(screen.getByRole("button", { name: /reconnect and save/i })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Add your (Python|Power BI) GitHub links in Phase 3/ })).toHaveLength(2);
    expect(screen.getByLabelText("What")).toHaveValue(words(20));
  });

  it("speaking practice cannot be logged until it is confirmed", async () => {
    const user = userEvent.setup();
    let body: Record<string, unknown> | null = null;
    route(overview(), (url, init) => {
      body = JSON.parse(String(init.body)) as Record<string, unknown>;
      return json(201, overview({ practice_session_count: 1 }));
    });
    renderPage(<FoundationsPage />);
    const submit = await screen.findByRole("button", { name: /log practice session/i });
    await user.clear(screen.getByLabelText(/duration in seconds/i));
    await user.type(screen.getByLabelText(/duration in seconds/i), "75");
    for (const k of DIMS) await user.click(screen.getByRole("radio", { name: `${k}: 4 out of 5 stars` }));
    await user.type(screen.getByLabelText(/short reflection/i), "Calmer start, but I rushed the ending.");
    expect(submit).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: /completed this practice session/i }));
    expect(submit).toBeEnabled();
    await user.click(submit);
    await waitFor(() => expect(body).toMatchObject({ exercise_key: "intro_60", duration_seconds: 75, confirmed: true }));
    expect((body as unknown as { ratings: Record<string, number> }).ratings).toEqual(Object.fromEntries(DIMS.map((k) => [k, 4])));
    expect(screen.getByText(/Nothing is recorded or uploaded/)).toBeInTheDocument();
  });

  it("shows a locked message when Phase 4 is not accessible", async () => {
    fetchMock.mockResolvedValue(json(403, { status: 403, code: "phase_not_accessible", title: "Forbidden", detail: "Phase 4 is not open yet." }));
    renderPage(<OverviewPage />);
    expect(await screen.findByText("Phase 4 is locked")).toBeInTheDocument();
  });
});

describe("Phase 4 two-section structure (G3)", () => {
  const OLD = ["introduction", "project-stories", "speaking", "professional", "interview", "showcase"].map((p) => `/student/phase-4/${p}`);
  const hrefs = (el: HTMLElement) => within(el).getAllByRole("link").map((a) => a.getAttribute("href"));

  it("has three tabs: Overview, Section A and Section B, and never mentions Interview Preparation", async () => {
    route(overview());
    renderPage(<OverviewPage />);
    const tabs = await screen.findByRole("navigation", { name: "Phase 4 sections" });
    expect(within(tabs).getAllByRole("link").map((a) => a.textContent)).toEqual(["Overview", "A · Communication Excellence", "B · Interview Q&A"]);
    expect(hrefs(tabs)).toEqual(["/student/phase-4", "/student/phase-4/communication", "/student/phase-4/interview"]);
    expect(within(tabs).getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
    expect(document.body).not.toHaveTextContent(/interview preparation/i);
  });

  it("overview keeps the starting point, progress, storage note and submit, and links only to current URLs", async () => {
    route(overview());
    renderPage(<OverviewPage />);
    const sections = await screen.findByRole("list", { name: "Phase 4 sections" });
    expect(hrefs(sections)).toEqual(["/student/phase-4/communication", "/student/phase-4/interview"]);
    expect(screen.getByText("Section A · Communication Excellence", { selector: "h3" })).toBeInTheDocument();
    expect(screen.getByText("Section B · Interview Q&A", { selector: "h3" })).toBeInTheDocument();
    // All six server-evaluated modules are still listed, with their current progress.
    for (const m of overview().modules) expect(screen.getByRole("link", { name: new RegExp(`^${m.title}`) })).toHaveTextContent(`${m.current} of ${m.target}`);
    expect(screen.getByRole("link", { name: /^Speaking Practice/ })).toHaveAttribute("href", "/student/phase-4/communication/foundations#speaking");
    expect(screen.getByRole("link", { name: /^Professional Communication/ })).toHaveAttribute("href", "/student/phase-4/communication/foundations#professional");
    expect(screen.getByRole("link", { name: /^Interview Q&A/ })).toHaveAttribute("href", "/student/phase-4/interview");
    expect(screen.getByRole("link", { name: /Continue: My Introduction/ })).toHaveAttribute("href", "/student/phase-4/communication/introduction");
    expect(screen.getByRole("button", { name: /save my starting point/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /submit phase 4/i })).toBeDisabled();
    expect(screen.getByText(/Nothing is recorded or uploaded/)).toBeInTheDocument();
    const used = Array.from(document.querySelectorAll("a")).map((a) => a.getAttribute("href")?.split("#")[0]);
    for (const old of OLD.filter((o) => !o.endsWith("/interview"))) expect(used).not.toContain(old);
  });

  it("Section A lists four steps with their module progress; Foundations combines speaking and professional", async () => {
    nav.pathname = "/student/phase-4/communication";
    route(overview({
      modules: overview().modules.map((m) => (m.key === "speaking" ? { ...m, met: true, current: 3 } : m)),
    }));
    renderPage(<CommunicationPage />);
    const steps = await screen.findByRole("list", { name: "Communication Excellence steps" });
    expect(within(steps).getAllByRole("link").map((a) => a.textContent?.match(/A\d \w[\w ]*?(?=:)/)?.[0])).toEqual([
      "A1 Introduction", "A2 Project Stories", "A3 Foundations", "A4 Showcase",
    ]);
    expect(hrefs(steps)).toEqual([
      "/student/phase-4/communication/introduction", "/student/phase-4/communication/project-stories",
      "/student/phase-4/communication/foundations", "/student/phase-4/communication/showcase",
    ]);
    // Foundations is complete only when both of its modules are met.
    const foundations = within(steps).getByRole("link", { name: /A3 Foundations/ });
    expect(foundations).toHaveTextContent("Speaking Practice: 3 of 3 · complete");
    expect(foundations).toHaveTextContent("Professional Communication: 0 of 4");
    expect(foundations).toHaveAccessibleName(/not complete/);
    // The section tab stays current on its pages; the step bar marks this page.
    expect(within(screen.getByRole("navigation", { name: "Phase 4 sections" })).getByRole("link", { name: /Communication Excellence/ })).toHaveAttribute("aria-current", "page");
    expect(within(screen.getByRole("navigation", { name: "Communication Excellence steps" })).getByRole("link", { name: "All steps" })).toHaveAttribute("aria-current", "page");
  });

  it("Foundations page shows both modules with anchors for the old links", async () => {
    nav.pathname = "/student/phase-4/communication/foundations";
    route(overview());
    renderPage(<FoundationsPage />);
    expect(await screen.findByRole("heading", { level: 2, name: "Speaking Practice" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Professional Communication" })).toBeInTheDocument();
    expect(document.getElementById("speaking")).toContainElement(screen.getByRole("button", { name: /log practice session/i }));
    expect(document.getElementById("professional")).toContainElement(screen.getByText("Rewrite these messages"));
    expect(within(screen.getByRole("navigation", { name: "Phase 4 sections" })).getByRole("link", { name: /Communication Excellence/ })).toHaveAttribute("aria-current", "page");
    expect(within(screen.getByRole("navigation", { name: "Communication Excellence steps" })).getByRole("link", { name: "A3 · Foundations" })).toHaveAttribute("aria-current", "page");
  });

  it("Interview Q&A stays at its URL as Section B, without the Section A step bar", async () => {
    nav.pathname = "/student/phase-4/interview";
    route(overview());
    renderPage(<InterviewPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Interview Q&A" })).toBeInTheDocument();
    expect(within(await screen.findByRole("navigation", { name: "Phase 4 sections" })).getByRole("link", { name: /Interview Q&A/ })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("navigation", { name: "Communication Excellence steps" })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/interview preparation/i);
  });

  it("the five old module URLs redirect (307) to their new places; Interview Q&A keeps its URL", async () => {
    const all = await nextConfig.redirects!();
    const redirects = all.filter((r) => !r.source.includes("/interview-prep/"));
    // Earlier Interview Preparation step URLs (seven steps) point to the five-step pages.
    expect(all.filter((r) => r.source.includes("/interview-prep/")).map((r) => [r.source.replace("/student/phase-4/interview-prep", ""), r.destination.replace("/student/phase-4/interview-prep", ""), r.permanent])).toEqual([
      ["/target", "/job", false],
      ["/ai-tool", "/llm", false],
      ["/questions", "/prompt", false],
      ["/answers", "/prepare", false],
      ["/progress", "/prepare", false],
      ["/companies", "/apply", false],
      ["/resources", "", false],
    ]);
    expect(redirects.map((r) => [r.source, r.destination, "permanent" in r ? r.permanent : undefined])).toEqual([
      ["/student/phase-4/introduction", "/student/phase-4/communication/introduction", false],
      ["/student/phase-4/project-stories", "/student/phase-4/communication/project-stories", false],
      ["/student/phase-4/speaking", "/student/phase-4/communication/foundations#speaking", false],
      ["/student/phase-4/professional", "/student/phase-4/communication/foundations#professional", false],
      ["/student/phase-4/showcase", "/student/phase-4/communication/showcase", false],
    ]);
    expect(redirects.some((r) => r.source.includes("interview") || r.source === "/student/phase-4")).toBe(false);
    // In-app links (notifications) use the same map, so both paths always agree.
    expect(Object.fromEntries(redirects.map((r) => [r.source, r.destination]))).toEqual(LEGACY_PHASE4_LINKS);
  });
});

describe("Phase 4A · Communication Excellence learning experience", () => {
  const withModules = (patch: Partial<Record<string, { met: boolean; current: number }>>) =>
    overview({ modules: overview().modules.map((m) => (patch[m.key] ? { ...m, ...patch[m.key] } : m)) });
  const onThisPage = () => within(screen.getByRole("navigation", { name: "On this page" })).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")]);
  const stepNav = () => within(screen.getByRole("navigation", { name: "Step navigation" })).getAllByRole("link").map((a) => a.getAttribute("href"));

  it("each step explains what, why and what to complete, with lessons, practice, the saved work and step navigation", async () => {
    nav.pathname = "/student/phase-4/communication/introduction";
    route(overview());
    renderPage(<IntroductionPage />);
    expect(await screen.findByText("Step A1 of 4 · Communication Excellence")).toBeInTheDocument();
    for (const h of ["What you will learn", "Why it matters", "What to complete"]) expect(screen.getByRole("heading", { level: 3, name: h })).toBeInTheDocument();
    expect(screen.getByText("Not started")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "My Introduction progress" })).toHaveAttribute("aria-valuenow", "0");
    expect(onThisPage()).toEqual([["Learn", "#learn"], ["Practise", "#practise"], ["Your introductions", "#your-work"]]);
    expect(within(screen.getByRole("list", { name: "Introduction lessons" })).getByRole("heading", { name: "Structure: present, past, future" })).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Introduction exercises" })).getAllByRole("listitem").length).toBeGreaterThan(0);
    // The existing, saved work is still on the page and unchanged.
    expect(document.getElementById("your-work")).toContainElement(screen.getByLabelText(/30-second introduction: your answer/i));
    expect(stepNav()).toEqual(["/student/phase-4/communication", "/student/phase-4/communication/project-stories"]);
  });

  it("step status follows the server's module results (in progress, complete)", async () => {
    nav.pathname = "/student/phase-4/communication/foundations";
    route(withModules({ speaking: { met: false, current: 1 } }));
    renderPage(<FoundationsPage />);
    expect(await screen.findByText("Step A3 of 4 · Communication Excellence")).toBeInTheDocument();
    expect(screen.getByText("In progress")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Speaking Practice progress" })).toHaveAttribute("aria-valuenow", "33");
    expect(screen.getByRole("progressbar", { name: "Professional Communication progress" })).toHaveAttribute("aria-valuenow", "0");
    expect(onThisPage().map(([, h]) => h)).toEqual(["#learn", "#practise", "#speaking", "#professional"]);
    for (const g of ["English fluency", "Clear pronunciation and articulation", "Speed, tone and volume", "Calm, confident delivery", "Explaining complex concepts simply", "Professional conversations"]) {
      expect(screen.getByRole("heading", { level: 3, name: g })).toBeInTheDocument();
    }
    expect(stepNav()).toEqual(["/student/phase-4/communication/project-stories", "/student/phase-4/communication/showcase"]);
  });

  it("Showcase is the final step: the voice recorder sits beside the timer, the microphone is not used until Start Recording, and Submit stays", async () => {
    const getUserMedia = vi.fn();
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia } });
    nav.pathname = "/student/phase-4/communication/showcase";
    route(withModules({ showcase: { met: true, current: 11 } }));
    renderPage(<ShowcasePage />);
    expect(await screen.findByText("Step A4 of 4 · Communication Excellence")).toBeInTheDocument();
    expect(screen.getByText("Complete")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Record Your Speech" })).toBeInTheDocument();
    expect(document.querySelectorAll("[data-voice-recorder]")).toHaveLength(1);
    expect(screen.getByText(/Your recording is saved only in this browser on this device and is never uploaded\./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /pause|resume/i })).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Full rehearsal (5–7 minutes)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Submit Phase 4" })).toBeInTheDocument();
    expect(screen.getByText("Final self-assessment")).toBeInTheDocument();
    expect(stepNav()).toEqual(["/student/phase-4/communication/foundations", "/student/phase-4/interview"]);
    expect(screen.getByRole("navigation", { name: "Step navigation" })).toHaveTextContent("Section B · Interview Q&A");
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(document.body).not.toHaveTextContent(/interview preparation/i);
  });

  it("Project Stories keeps the existing story forms below the new lessons", async () => {
    nav.pathname = "/student/phase-4/communication/project-stories";
    route(overview());
    renderPage(<StoriesPage />);
    expect(await screen.findByText("Step A2 of 4 · Communication Excellence")).toBeInTheDocument();
    for (const g of ["The story shape", "Explaining technical concepts simply", "Your contribution, accurately"]) expect(screen.getByRole("heading", { level: 3, name: g })).toBeInTheDocument();
    expect(document.getElementById("your-work")).toContainElement(screen.getByText("SQL project story"));
  });

  it("landing shows overall progress and continues at the first incomplete step", async () => {
    nav.pathname = "/student/phase-4/communication";
    route(withModules({ introduction: { met: true, current: 3 } }));
    renderPage(<CommunicationPage />);
    expect((await screen.findByText(/of 5 modules complete/)).parentElement).toHaveTextContent(/^1 of 5 modules complete$/);
    expect(screen.getByRole("progressbar", { name: "Communication Excellence progress" })).toHaveAttribute("aria-valuenow", "20");
    expect(screen.getByRole("link", { name: /Continue: A2 · Project Stories/ })).toHaveAttribute("href", "/student/phase-4/communication/project-stories");
    expect(screen.getByRole("heading", { name: "Why communication matters" })).toBeInTheDocument();
  });

  it("landing: when every step is complete it points to Section B, and read-only students get no Continue button", async () => {
    nav.pathname = "/student/phase-4/communication";
    const all = Object.fromEntries(["introduction", "project_stories", "speaking", "professional", "showcase"].map((k) => [k, { met: true, current: 1 }]));
    route(overview({ ...withModules(all), editable: false }));
    renderPage(<CommunicationPage />);
    expect(await screen.findByText("All four steps are complete.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Next in Phase 4: Section B · Interview Q&A/ })).toHaveAttribute("href", "/student/phase-4/interview");
    expect(screen.queryByRole("link", { name: /^(Start|Continue):/ })).not.toBeInTheDocument();
  });

  // Layout guard for the mobile clipping fix. Real geometry (375/390/414/768/1366/1920 px) is verified
  // by the browser suite (p4a/landing-layout.mjs); jsdom has no layout, so this pins the classes it relies on.
  it("landing intro card: columns cannot be widened by content, and the long Section B label wraps", async () => {
    nav.pathname = "/student/phase-4/communication";
    const all = Object.fromEntries(["introduction", "project_stories", "speaking", "professional", "showcase"].map((k) => [k, { met: true, current: 1 }]));
    route(overview({ ...withModules(all), editable: false }));
    renderPage(<CommunicationPage />);
    const cta = await screen.findByRole("link", { name: /Next in Phase 4: Section B · Interview Q&A/ });
    const grid = screen.getByRole("heading", { name: "Why communication matters" }).closest("section")!.firstElementChild as HTMLElement;
    expect(grid).toHaveClass("grid-cols-1");
    for (const child of Array.from(grid.children)) expect(child).toHaveClass("min-w-0");
    expect(cta).toHaveClass("whitespace-normal", "h-auto", "w-full", "min-h-10");
    expect(cta).not.toHaveClass("whitespace-nowrap");
    expect(cta).toHaveAttribute("href", "/student/phase-4/interview");
  });

  it("landing Continue button also wraps instead of widening the card", async () => {
    nav.pathname = "/student/phase-4/communication";
    route(withModules({ introduction: { met: true, current: 3 } }));
    renderPage(<CommunicationPage />);
    const cta = await screen.findByRole("link", { name: /Continue: A2 · Project Stories/ });
    expect(cta).toHaveClass("whitespace-normal", "h-auto", "w-full", "min-h-11");
    expect(cta).not.toHaveClass("whitespace-nowrap");
    expect(cta).not.toHaveClass("h-11");
  });
});

describe("Section B: Interview Preparation integrated behind the release guard", () => {
  const IP = "/student/phase-4/interview-prep";
  const SECTION_A = ["introduction", "project_stories", "speaking", "professional", "showcase"];
  const aDone = () => overview({ modules: overview().modules.map((m) => (SECTION_A.includes(m.key) ? { ...m, met: true, current: m.target } : m)) });
  const renderOpen = (page: React.ReactElement) =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <InterviewPrepIntegration open>{page}</InterviewPrepIntegration>
      </QueryClientProvider>,
    );

  afterEach(() => vi.unstubAllEnvs());

  it("the production release switch stays closed", () => {
    expect(INTERVIEW_PREP_RELEASED).toBe(false);
  });

  it("guard closed (test and production): the Phase 4 layout keeps Interview Q&A and the Q&A URL is not redirected", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("INTERVIEW_PREP_PREVIEW", "1");
    expect((Phase4Layout({ children: null } as never) as React.ReactElement<{ open: boolean }>).props.open).toBe(false);
    expect(InterviewLayout({ children: "qa" } as never)).toBe("qa");
  });

  it("preview variable on a dev server listening on every interface: Section B stays Interview Q&A", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("INTERVIEW_PREP_PREVIEW", "1");
    vi.stubEnv("__NEXT_PRIVATE_ORIGIN", "http://localhost:3001");
    expect((Phase4Layout({ children: null } as never) as React.ReactElement<{ open: boolean }>).props.open).toBe(false);
    expect(InterviewLayout({ children: "qa" } as never)).toBe("qa");
  });

  it("guard open (local preview on 127.0.0.1): the layout switches Section B and the Q&A URL redirects to Interview Preparation", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("INTERVIEW_PREP_PREVIEW", "1");
    vi.stubEnv("__NEXT_PRIVATE_ORIGIN", "http://127.0.0.1:3001");
    expect((Phase4Layout({ children: null } as never) as React.ReactElement<{ open: boolean }>).props.open).toBe(true);
    let thrown: unknown;
    try {
      InterviewLayout({ children: "qa" } as never);
    } catch (e) {
      thrown = e;
    }
    expect((thrown as { digest?: string })?.digest).toMatch(/^NEXT_REDIRECT;replace;\/student\/phase-4\/interview-prep;307;/);
  });

  it("tabs: Overview, A · Communication Excellence, B · Interview Preparation", async () => {
    route(overview());
    renderOpen(<OverviewPage />);
    const tabs = await screen.findByRole("navigation", { name: "Phase 4 sections" });
    expect(within(tabs).getAllByRole("link").map((a) => a.textContent)).toEqual(["Overview", "A · Communication Excellence", "B · Interview Preparation"]);
    expect(within(tabs).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/student/phase-4", "/student/phase-4/communication", IP]);
  });

  it("overview: Section B is Interview Preparation; the old Q&A module, its 0 of 12 and its link are gone; Section A is unchanged", async () => {
    route(overview());
    renderOpen(<OverviewPage />);
    const sections = await screen.findByRole("list", { name: "Phase 4 sections" });
    expect(within(sections).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/student/phase-4/communication", IP]);
    expect(within(sections).getByRole("link", { name: /Section B · Interview Preparation/ })).toHaveTextContent("Five steps · start by saving your job details");
    expect(screen.getByText("Section B · Interview Preparation", { selector: "h3" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Interview Preparation/ })).toHaveAttribute("href", `${IP}/job`);
    expect(document.body).not.toHaveTextContent("Interview Q&A");
    expect(document.body).not.toHaveTextContent(/of 12/);
    expect(Array.from(document.querySelectorAll("a")).map((a) => a.getAttribute("href"))).not.toContain("/student/phase-4/interview");
    for (const m of overview().modules.filter((x) => x.key !== "interview")) {
      expect(screen.getByRole("link", { name: new RegExp(`^${m.title}`) })).toHaveTextContent(`${m.current} of ${m.target}`);
    }
    expect(screen.getByRole("link", { name: /Continue: My Introduction/ })).toHaveAttribute("href", "/student/phase-4/communication/introduction");
    expect(screen.getByRole("button", { name: /submit phase 4/i })).toBeDisabled();
  });

  it("overview: once Section A is complete, Continue goes to Interview Preparation, not the old Q&A", async () => {
    route(aDone());
    renderOpen(<OverviewPage />);
    expect(await screen.findByRole("link", { name: /Continue: Interview Preparation/ })).toHaveAttribute("href", `${IP}/job`);
  });

  it("Section A: the landing and the last step lead to Section B · Interview Preparation", async () => {
    nav.pathname = "/student/phase-4/communication";
    route(aDone());
    renderOpen(<CommunicationPage />);
    expect(await screen.findByRole("link", { name: /^Next: Section B · Interview Preparation/ })).toHaveAttribute("href", IP);
    expect(within(screen.getByRole("navigation", { name: "Phase 4 sections" })).getByRole("link", { name: /Communication Excellence/ })).toHaveAttribute("aria-current", "page");
  });

  it("Showcase step navigation continues to Interview Preparation", async () => {
    nav.pathname = "/student/phase-4/communication/showcase";
    route(overview());
    renderOpen(<ShowcasePage />);
    expect(await screen.findByText("Step A4 of 4 · Communication Excellence")).toBeInTheDocument();
    expect(within(screen.getByRole("navigation", { name: "Step navigation" })).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      "/student/phase-4/communication/foundations",
      IP,
    ]);
    expect(screen.getByRole("navigation", { name: "Step navigation" })).toHaveTextContent("Section B · Interview Preparation");
  });
});
