/**
 * Phase 4B · Interview Preparation: the five steps and their student-facing text.
 *
 * Only Step 1 (the target job) is saved, through the existing Phase 4 API. The platform never generates,
 * receives or stores interview questions or answers, and it sends nothing to any AI tool: the student
 * copies the Master Prompt and uses an AI tool of their choice in a new tab.
 */

export const IP_BASE = "/student/phase-4/interview-prep";
export const PHASE4_OVERVIEW = "/student/phase-4";

/** Existing Phase 1 Core Skills pages (real routes; read-only use from here). */
export const PHASE1_LINKS = {
  overview: "/student/phase-1",
  listings: "/student/phase-1/roles",
  preferredRole: "/student/phase-1/analysis",
} as const;

/** Existing Phase 4A pages this section points back to. */
export const PHASE4A_LINKS = {
  communication: "/student/phase-4/communication",
  projectStories: "/student/phase-4/communication/project-stories",
  speaking: "/student/phase-4/communication/foundations#speaking",
} as const;

export type IpStepKey = "job" | "llm" | "prompt" | "prepare" | "apply";

export interface IpStep {
  key: IpStepKey;
  number: number;
  title: string;
  short: string;
  href: string;
  summary: string;
}

/** The five steps, in order. */
export const IP_STEPS: readonly IpStep[] = [
  {
    key: "job",
    number: 1,
    title: "Add Your Job Opportunity",
    short: "Your job",
    href: `${IP_BASE}/job`,
    summary: "Save the job role you are preparing for. Company and job details are optional.",
  },
  {
    key: "llm",
    number: 2,
    title: "Open Your Preferred LLM",
    short: "Open an LLM",
    href: `${IP_BASE}/llm`,
    summary: "Open ChatGPT, Claude or Gemini in a new tab and sign in with your own account.",
  },
  {
    key: "prompt",
    number: 3,
    title: "Generate Your 100 Interview Questions",
    short: "100 questions",
    href: `${IP_BASE}/prompt`,
    summary: "Copy the Master Prompt, paste it into your LLM and get 100 interview questions for your role.",
  },
  {
    key: "prepare",
    number: 4,
    title: "Prepare for Your Interview",
    short: "Prepare",
    href: `${IP_BASE}/prepare`,
    summary: "Study each question, understand the concepts and practise your own answers.",
  },
  {
    key: "apply",
    number: 5,
    title: "Explore Companies and Apply",
    short: "Apply",
    href: `${IP_BASE}/apply`,
    summary: "Use the companies you researched during the Core Skills phase to explore real job opportunities and begin applying.",
  },
] as const;

export function ipStep(key: IpStepKey): IpStep {
  return IP_STEPS.find((s) => s.key === key)!;
}

export const IP_INTRO =
  "Prepare for real interviews in five simple steps. Save your target job, use an AI tool of your choice to get 100 interview questions, prepare your own answers, then apply.";

export const EXAMPLE_ROLES = ["AI Engineer", "Data Scientist", "Python Developer", "Machine Learning Engineer", "Full Stack Developer"] as const;

/** Field limits. They match the server (`phase4_content.JOB_FIELDS`). */
export const FIELD_LIMITS = {
  role: { min: 2, max: 150 },
  company: { max: 150 },
  description: { max: 4_000 },
  details: { max: 1_500 },
  link: { max: 500 },
} as const;

/** Step 2: the LLMs a student can open. Each link is the tool's official website and opens in a new tab. */
export const AI_TOOLS = [
  { key: "chatgpt", name: "ChatGPT", maker: "OpenAI", url: "https://chatgpt.com/" },
  { key: "claude", name: "Claude", maker: "Anthropic", url: "https://claude.ai/" },
  { key: "gemini", name: "Gemini", maker: "Google", url: "https://gemini.google.com/" },
] as const;

export const LLM_INSTRUCTIONS = [
  "Choose one LLM: ChatGPT, Claude or Gemini.",
  "Open it in a new tab using the button below.",
  "Sign in with your own account, if it asks you to.",
  "Start a new chat, then come back here for Step 3.",
] as const;

export const LLM_PRIVACY =
  "The platform does not upload or send anything to the LLM. Never share your platform password with any AI tool, and don't add personal details such as your phone number or address.";

export const PROMPT_INSTRUCTIONS = [
  "Click Copy Master Prompt. Your saved job details are already filled in.",
  "Go to the LLM tab you opened in Step 2.",
  "Paste the prompt into a new chat and send it.",
  "Check that you got 100 numbered questions and no answers.",
  "Keep the questions in your LLM chat or your own notes, then return to the platform for Step 4.",
] as const;

export const PREPARE_STEPS = [
  { title: "Read every question carefully", detail: "Make sure you understand what each question is really asking." },
  { title: "Research the concepts", detail: "Use trusted sources such as official documentation, course notes or books." },
  { title: "Understand, don't memorise", detail: "Know why an answer is right, so you can explain it in a different way if asked." },
  { title: "Write your own answers", detail: "Use your own words, in your own notes. Never copy an answer from an AI tool." },
  { title: "Use your own projects", detail: "Connect answers to the projects you built in Phases 2 and 3, and the stories from Section A." },
  { title: "Practise speaking aloud", detail: "Use the timer and voice recorder in Section A to rehearse clear, steady answers." },
  { title: "Prepare for follow-up questions", detail: "Interviewers often ask \"why?\" or \"what would you do differently?\"" },
  { title: "Focus on your weak areas", detail: "Spend more time on the questions you find hardest." },
  { title: "Revise before each interview", detail: "Go over the key questions again shortly before the interview day." },
] as const;

export const APPLY_STEPS = [
  { title: "Revisit Your Research", detail: "Go back to the companies you identified while researching your preferred job roles in Core Skills." },
  { title: "Visit Official Career Pages", detail: "Open the official websites of those companies and visit their Careers or Jobs sections." },
  { title: "Explore Relevant Opportunities", detail: "Look for openings that match your preferred role, technical skills, experience and career interests." },
  { title: "Compare Job Requirements", detail: "Read each job description carefully. Compare its required skills and technologies with the skills you have developed." },
  { title: "Prepare Your Application", detail: "Update your resume according to the job description. Highlight relevant projects, technical skills, tools and achievements." },
  { title: "Apply for Suitable Roles", detail: "Submit your application through the company's official careers portal or verified recruitment channel." },
  { title: "Prepare for the Selection Process", detail: "Research the company, understand its products and services, and prepare for its technical and behavioural interview rounds." },
] as const;

export const APPLY_CLOSING =
  "Your research is the starting point. Take the next step by exploring opportunities, preparing your application and applying to companies that match your career goals.";

export interface JobDetails {
  role: string;
  company: string;
  description: string;
  details: string;
}

const NOT_PROVIDED = "Not provided";

/**
 * The Master Prompt with the student's saved job details in place of the placeholders. Works with the
 * role only: missing details are marked "Not provided" and the prompt tells the LLM not to invent them.
 */
export function buildMasterPrompt(job: JobDetails): string {
  const value = (s: string) => (s.trim() ? s.trim() : NOT_PROVIDED);
  return `You are an experienced technical interviewer and hiring manager.

Create interview questions for a candidate preparing for the job below.

JOB INFORMATION
Role / designation: ${value(job.role)}
Company: ${value(job.company)}
Job description:
${value(job.description)}
Additional details:
${value(job.details)}

YOUR TASK
Write exactly 100 distinct interview questions tailored to this role.

RULES
1. Write exactly 100 questions, numbered 1 to 100. Do not stop early and do not write more than 100.
2. Every question must be different. Do not repeat a question or ask the same thing in different words.
3. Tailor every question to the role and to the job information above.
4. Treat the job information above as the only source of truth. Do not invent requirements, technologies, products or facts about the company. If a detail says "${NOT_PROVIDED}", base the questions on the role alone.
5. Include a mix of difficulty levels: beginner, intermediate and advanced.
6. Include practical questions and scenario-based questions, not only definitions.
7. Group the questions into clearly labelled categories that suit this role (for example: technical fundamentals, tools and technologies, problem solving, scenarios, projects and experience, behavioural, role-specific topics). Choose the categories and the number of questions in each category to fit the role. They do not need to be equal. Keep one numbering from 1 to 100 across all categories.
8. After each question, show its difficulty level in brackets: [Beginner], [Intermediate] or [Advanced].

DO NOT INCLUDE
- Answers, sample answers or model answers
- Hints, tips or explanations
- Any text that answers the questions

Do not answer the questions, even if asked later in this chat. Output only the category headings and the 100 numbered questions.`;
}

/** The Step 1 fields as the student types them. */
export interface JobFields {
  role: string;
  company: string;
  description: string;
  details: string;
  link: string;
}

export type JobErrors = Partial<Record<keyof JobFields, string>>;

/** The same rules the server applies (it checks again on every save). */
export function jobErrors(f: JobFields): JobErrors {
  const e: JobErrors = {};
  const role = f.role.trim().replace(/\s+/g, " ");
  if (role.length < FIELD_LIMITS.role.min) e.role = "Enter the job role you are preparing for, for example Data Analyst.";
  else if (role.length > FIELD_LIMITS.role.max) e.role = `Use at most ${FIELD_LIMITS.role.max} characters.`;
  if (f.company.trim().length > FIELD_LIMITS.company.max) e.company = `Use at most ${FIELD_LIMITS.company.max} characters.`;
  if (f.description.trim().length > FIELD_LIMITS.description.max) e.description = `Use at most ${FIELD_LIMITS.description.max.toLocaleString("en-IN")} characters.`;
  if (f.details.trim().length > FIELD_LIMITS.details.max) e.details = `Use at most ${FIELD_LIMITS.details.max.toLocaleString("en-IN")} characters.`;
  const link = f.link.trim();
  if (link) {
    let ok = false;
    try {
      const u = new URL(link);
      ok = (u.protocol === "https:" || u.protocol === "http:") && Boolean(u.host) && !/\s/.test(link) && link.length <= FIELD_LIMITS.link.max;
    } catch {
      ok = false;
    }
    if (!ok) e.link = "Enter a full link that starts with https://, or leave it empty.";
  }
  return e;
}
