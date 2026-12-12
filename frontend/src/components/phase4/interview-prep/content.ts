/**
 * Phase 4B · Interview Preparation: steps and student-facing text.
 *
 * Status of this content (decision review Rev 3.5; checklist Rev 4 §5.3):
 * - All wording is DRAFT, pending Technetics confirmation (T-3). It never promises a job or an interview.
 * - The Technetics Master Prompt is NOT approved (T-2). `INTERVIEW_MASTER_PROMPT` stays `null` until
 *   Technetics supplies the approved text; the page then shows it with a Copy button, with no redesign.
 * - The four preparation categories are the approved areas. Counts per category are pending Technetics
 *   (T-1), so no allocation is shown. Category-specific guidance is pending (T-6): the tips below are drafts.
 * - YouTube links are pending Technetics (T-4): the catalogue is empty and no video is invented.
 * - Saving the target job, the 100 questions, statuses and notes needs the Interview Preparation API and
 *   storage (gates G4 and G5). Until then the pages keep the student's work in this browser tab only
 *   (`./session`): it is never sent anywhere and is lost when the page is refreshed.
 */

export const IP_BASE = "/student/phase-4/interview-prep";
export const IP_RESOURCES = `${IP_BASE}/resources`;
export const PHASE4_OVERVIEW = "/student/phase-4";

/** Existing Phase 1 Core Skills pages (real routes; read-only use from here). */
export const PHASE1_LINKS = {
  overview: "/student/phase-1",
  listings: "/student/phase-1/roles",
  preferredRole: "/student/phase-1/analysis",
} as const;

/** Existing Phase 4A pages this section points back to (unchanged). */
export const PHASE4A_LINKS = {
  communication: "/student/phase-4/communication",
  projectStories: "/student/phase-4/communication/project-stories",
  speaking: "/student/phase-4/communication/foundations#speaking",
} as const;

export type IpStepKey = "target" | "companies" | "ai_tool" | "questions" | "prepare" | "progress" | "apply";

export interface IpStep {
  key: IpStepKey;
  number: number;
  title: string;
  href: string;
  summary: string;
  what: string[];
  why: string;
  done: string[];
}

/** The seven approved steps (P-2), in order. Titles follow the approved step names. */
export const IP_STEPS: readonly IpStep[] = [
  {
    key: "target",
    number: 1,
    title: "Target job",
    href: `${IP_BASE}/target`,
    summary: "Choose the job you are preparing for. A full job description is best, but a job title is enough to begin.",
    what: ["Decide which job you are preparing for.", "Collect the job description, or the company and job details, if you have them.", "Write down the job title you will use."],
    why: "Interview questions depend on the job. The more you know about it, the closer the questions will be to a real interview.",
    done: ["You know your target job title.", "You have the job description or job details ready, if you have them."],
  },
  {
    key: "companies",
    number: 2,
    title: "Explore companies",
    href: `${IP_BASE}/companies`,
    summary: "Use the companies and job listings from your Phase 1 Core Skills research to choose real opportunities.",
    what: ["Review the companies and job listings you researched in Phase 1.", "Pick roles that suit your skills.", "Read each job description and its required skills."],
    why: "Preparing for a real listing keeps your practice focused on what that employer is asking for.",
    done: ["You have chosen one or more listings to prepare for."],
  },
  {
    key: "ai_tool",
    number: 3,
    title: "Choose an AI tool",
    href: `${IP_BASE}/ai-tool`,
    summary: "Open an AI tool such as ChatGPT, Google Gemini or Claude, and give it the Technetics prompt with your job details.",
    what: ["Choose an AI tool (a large language model, or LLM) you are comfortable with.", "Copy the Technetics Master Prompt.", "Add your job description, or your job title and company."],
    why: "The prompt tells the AI tool exactly what to produce, so you get a full set of relevant questions without answers.",
    done: ["You have chosen an AI tool and given it the prompt and your job details."],
  },
  {
    key: "questions",
    number: 4,
    title: "Generate exactly 100 questions",
    href: `${IP_BASE}/questions`,
    summary: "The AI tool must give you exactly 100 interview questions, and only questions.",
    what: ["Ask for exactly 100 interview questions.", "Check that the list has no answers, explanations or sample responses.", "Check that the questions cover the preparation areas."],
    why: "A complete set of questions shows you the full range of what an interviewer may ask. The answers must come from you.",
    done: ["You have a list of exactly 100 questions, with no answers."],
  },
  {
    key: "prepare",
    number: 5,
    title: "Prepare your own answers",
    href: `${IP_BASE}/prepare`,
    summary: "The 100 questions are only the beginning. Research, understand and answer each one in your own words.",
    what: ["Research every question.", "Understand the concepts behind it.", "Prepare an answer in your own words and practise saying it aloud."],
    why: "Interviewers can tell the difference between an answer you understand and one you have memorised. Your own preparation is what helps in the interview.",
    done: ["You can answer each question clearly, in your own words."],
  },
  {
    key: "progress",
    number: 6,
    title: "Track preparation progress",
    href: `${IP_BASE}/progress`,
    summary: "Mark each question Not Started, In Progress or Prepared as you work through them.",
    what: ["Keep track of which questions you have prepared.", "Spot the areas where you need more work.", "Plan a final revision before your interviews."],
    why: "Tracking shows you honestly where you stand, so you spend your time on the questions that still need work.",
    done: ["At least 80 of your 100 questions are marked Prepared."],
  },
  {
    key: "apply",
    number: 7,
    title: "Apply to companies",
    href: `${IP_BASE}/apply`,
    summary: "Return to your Phase 1 listings and apply for the jobs you have prepared for, through each employer's own process.",
    what: ["Go back to the companies and listings from your Phase 1 research.", "Choose the openings you are ready for.", "Apply through the employer's own application process."],
    why: "Preparation pays off when you use it. Apply for the roles you have prepared for while the practice is fresh.",
    done: ["You have applied for the jobs you prepared for, yourself."],
  },
] as const;

export function ipStep(key: IpStepKey): IpStep {
  return IP_STEPS.find((s) => s.key === key)!;
}

export const IP_INTRO =
  "Create 100 interview questions for the job you want, using the Technetics prompt in an AI tool of your choice. Then prepare your own answers, track your progress and apply.";

export const CENTRAL_RULE = {
  title: "Exactly 100 interview questions. Questions only.",
  body: "The AI tool must give you exactly 100 interview questions that match your target job. It must not give you answers.",
  mustNot: ["Answers", "Explanations", "Sample responses", "Model answers", "Tutorials you did not ask for"],
} as const;

/** Ways to start (Step 1). A job title alone is enough; more detail gives more specific questions. */
export const STARTING_POINTS = [
  { key: "jd", title: "A complete job description", detail: "Gives the most specific questions, because the AI tool sees the exact skills and duties the employer lists.", best: true },
  { key: "company", title: "A company name and job details", detail: "Gives questions shaped around that employer and the job's main skills." },
  { key: "title", title: "A job title on its own", detail: "Enough to begin. You get general questions for the role, which you can refine later with a job description." },
] as const;

export const EXAMPLE_ROLES = ["Python Developer", "Data Analyst", "AI Engineer", "Machine Learning Engineer", "Full Stack Developer", "Data Scientist"] as const;

/** The approved preparation categories. Counts per category are pending Technetics (T-1): none is shown. */
export const PREPARATION_AREAS = [
  { key: "technical", title: "Technical", detail: "Tools, languages, concepts and methods the job requires." },
  { key: "scenario", title: "Scenario-based", detail: "How you would handle a realistic situation or problem at work." },
  { key: "project", title: "Project-related", detail: "Your own projects: what you built, your choices and what you learned." },
  { key: "behavioural", title: "Behavioural", detail: "How you work with others, handle pressure and learn from mistakes." },
] as const;

export type CategoryKey = (typeof PREPARATION_AREAS)[number]["key"];

export function categoryTitle(key: CategoryKey | null): string {
  return key ? PREPARATION_AREAS.find((a) => a.key === key)!.title : "Not categorised";
}

/**
 * How to prepare each category (DRAFT, pending Technetics T-6 category guidance and T-3 wording).
 * General study habits only; never an answer to any question.
 */
export const CATEGORY_TIPS: Record<CategoryKey, readonly string[]> = {
  technical: [
    "Look up each concept in official documentation or a trusted course, not only in an AI reply.",
    "Be able to explain it simply first, then add detail.",
    "Where you can, try it yourself: write the query, run the code or build the chart.",
  ],
  scenario: [
    "Describe the situation, what you would do first, and why.",
    "Mention the trade-offs and what you would check before acting.",
    "Use an example from your projects or studies if you have one.",
  ],
  project: [
    "Use your Section A project stories: what, why, who, when, where and how.",
    "Be exact about your own part and the real results. Never overclaim.",
    "Prepare for follow-ups: what you would do differently, and what you learned.",
  ],
  behavioural: [
    "Use a real example: the situation, what you did, and the result.",
    "Keep it short and honest, and end with what you learned.",
    "Prepare a few examples you can adapt to different questions.",
  ],
};

/** Approved status wording (O-1): stored not_started / in_progress / prepared. */
export const QUESTION_STATUSES = [
  { key: "not_started", label: "Not Started", detail: "You have not worked on this question yet." },
  { key: "in_progress", label: "In Progress", detail: "You are researching it or drafting your answer." },
  { key: "prepared", label: "Prepared", detail: "You can answer it clearly, in your own words. You decide this yourself." },
] as const;

export type StatusKey = (typeof QUESTION_STATUSES)[number]["key"];

/** Approved threshold (D8): at least 80 of the 100 questions marked Prepared. */
export const PREPARED_TARGET = { min: 80, total: 100 } as const;

export const ANSWER_PRACTICE = [
  { title: "Research every question", detail: "Look up anything you are unsure about, using trusted sources." },
  { title: "Understand the concept", detail: "Make sure you know why the answer is right, not just what it is." },
  { title: "Prepare your answer yourself", detail: "Write short notes in your own words. Never copy an answer from an AI tool." },
  { title: "Connect it to your projects", detail: "Where a question fits, use an example from your own project work." },
  { title: "Practise explaining it", detail: "Say your answer aloud, clearly and at a steady pace." },
  { title: "Find your weak areas", detail: "Note the questions you find hardest and give them extra time." },
  { title: "Revise before interviews", detail: "Go back over your weakest questions shortly before each interview." },
] as const;

/**
 * External AI tools (Step 3). Each link is the tool's official website. The student opens it
 * themselves; Technetics sends nothing to any AI tool.
 */
export const AI_TOOLS = [
  { key: "chatgpt", name: "ChatGPT", maker: "OpenAI", url: "https://chatgpt.com/" },
  { key: "gemini", name: "Google Gemini", maker: "Google", url: "https://gemini.google.com/" },
  { key: "claude", name: "Claude", maker: "Anthropic", url: "https://claude.ai/" },
  { key: "other", name: "Another LLM", maker: "Any other large language model you trust", url: null },
] as const;

export type AiToolKey = (typeof AI_TOOLS)[number]["key"];

/** How to use the chosen tool (Step 3). */
export const AI_TOOL_STEPS = [
  "Open the AI tool you chose, in a new tab.",
  "Give it your target job title.",
  "Paste your job description, if you have one.",
  "Add the company details, if they are relevant.",
  "Paste the approved Technetics Master Prompt.",
  "Ask for exactly 100 interview questions, questions only, with no answers.",
] as const;

/** Draft privacy notice (T-3, `ip.ai_privacy`). */
export const AI_PRIVACY =
  "Only add the job details. Don't add your phone number, address, ID numbers or other personal details when you use an AI tool. Technetics does not send anything to AI tools for you.";

/**
 * The approved Technetics Master Prompt (T-2). `null` until Technetics supplies and approves it.
 * Do not replace this with draft wording: the page shows a "being finalised" state while it is null.
 */
export const INTERVIEW_MASTER_PROMPT: { version: string; text: string } | null = null;

export const PROMPT_PENDING = "The interview Master Prompt is being finalised by Technetics. Check back soon.";

/**
 * Approved YouTube learning resources (T-4). Empty until Technetics supplies reviewed links; the page
 * then lists them with no redesign. Do not add unreviewed videos here.
 */
export interface LearningResource {
  title: string;
  channel: string;
  url: string;
  duration: string;
  reviewed: string;
}
export const LEARNING_RESOURCES: readonly LearningResource[] = [];

export const RESOURCES_PENDING = "Technetics is curating interview videos for this section. Check back soon.";

/** Shown on every Interview Preparation page while it is only reachable as a local preview. */
export const PREVIEW_NOTICE =
  "Preview: Interview Preparation is not yet available to students. Nothing on these pages is saved or sent anywhere, and it does not change your Phase 4 progress.";

export const SESSION_NOTICE = "Your work in Interview Preparation is kept in this browser tab only while it is a preview. It is not saved, and it is lost when you refresh or close the page.";

/**
 * The preview notice on phones (UX-M6): the two facts that matter most, in words taken from
 * PREVIEW_NOTICE and SESSION_NOTICE. The full notice stays one tap away under "More about this preview".
 */
export const PREVIEW_NOTICE_SHORT = "Preview: nothing on these pages is saved, and your work is lost when you refresh or close the page.";

/** Largest paste the question check accepts (matches the planned import limit, UX §3.3.1). */
export const MAX_PASTE_CHARS = 60_000;

/**
 * Field limits. Title 2–150 (O-4), company 150 (O-2), job description optional, 200–8,000 when given
 * (P-1, O-4 as revised). "Additional information" has no approved limit yet; 1,000 is a preview limit
 * pending the G4 API contract.
 */
export const FIELD_LIMITS = { title: { min: 2, max: 150 }, company: { max: 150 }, jd: { min: 200, max: 8_000 }, extra: { max: 1_000 } } as const;

/** Plain-text job details the student can paste into an AI tool next to the Master Prompt. */
export function jobDetailsText(title: string, company: string, jd: string, extra = ""): string {
  return [
    `Target job title: ${title.trim()}`,
    company.trim() ? `Company: ${company.trim()}` : null,
    jd.trim() ? `Job description:\n${jd.trim()}` : null,
    extra.trim() ? `Additional information:\n${extra.trim()}` : null,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Step 4 checklist before using the list. */
export const QUESTION_CHECKLIST = [
  "The list has exactly 100 questions.",
  "There are no answers, explanations, sample responses or model answers.",
  "The questions match your target job and, if you gave one, your job description.",
  "The questions cover the four preparation categories.",
] as const;

/** Step 7 final preparation checklist (kept in this tab only). */
export const APPLY_CHECKLIST = [
  "I have reviewed the opportunities in my Phase 1 Core Skills research.",
  "I have picked the companies that match my preferred role.",
  "I have checked the required skills and qualifications for each one.",
  "My resume is up to date and matches the job.",
  "My GitHub portfolio from Phase 3 is ready to share.",
  "I know each employer's own application process.",
  "I have a simple way to track my applications myself.",
] as const;
