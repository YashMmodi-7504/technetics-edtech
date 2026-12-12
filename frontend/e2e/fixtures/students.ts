/**
 * Deterministic student fixtures for browser tests. The JSON files are anonymised snapshots of real API
 * responses (student-written text replaced by synthetic text of the same length; identities, ids and URLs
 * replaced by placeholders). The static Technetics content catalogue (`content`) is kept as served.
 *
 * JSON imports widen string literals, so the snapshots are cast to the API types and then checked at
 * runtime by `assertOverviewShape`, which fails loudly if the API shape the pages rely on has drifted.
 */
import type { Phase4Overview } from "@/lib/api/phase4";
import type { MeOut, PhaseProgress } from "@/lib/api/types";
import meJson from "./me.student.json";
import overviewJson from "./phase4-overview.completed.json";
import phasesJson from "./phases.completed.json";

export interface StudentFixture {
  /** Human-readable state, used in test names and failure messages. */
  label: "completed" | "incomplete";
  me: MeOut;
  phases: PhaseProgress[];
  overview: Phase4Overview;
  /** The landing page's call to action for this state. */
  cta: { name: RegExp; href: string };
}

const MODULE_KEYS = ["introduction", "project_stories", "speaking", "professional", "interview", "showcase"];

function assertOverviewShape(o: Phase4Overview): Phase4Overview {
  const missing = ["phase", "editable", "content", "modules", "requirements", "submission", "stories", "responses"].filter((k) => !(k in o));
  const keys = o.modules?.map((m) => m.key) ?? [];
  if (missing.length || MODULE_KEYS.some((k) => !keys.includes(k as never))) {
    throw new Error(`Phase 4 overview fixture is out of date: missing ${missing.join(", ") || "-"}; modules ${keys.join(", ")}`);
  }
  return o;
}

const clone = <T,>(v: T): T => structuredClone(v);

/**
 * Section B as the app shows it: Interview Q&A while the release guard is closed; Interview Preparation
 * on the loopback preview server (`npm run dev:preview` with `E2E_INTERVIEW_PREP_PREVIEW=1`).
 */
export const SECTION_B =
  process.env.E2E_INTERVIEW_PREP_PREVIEW === "1"
    ? { preview: true, ctaPrefix: "Next", tab: "B · Interview Preparation", title: "Section B · Interview Preparation", href: "/student/phase-4/interview-prep" }
    : { preview: false, ctaPrefix: "Next in Phase 4", tab: "B · Interview Q&A", title: "Section B · Interview Q&A", href: "/student/phase-4/interview" };

/** A student who has completed Phase 4 (read-only): the landing page points to Section B. */
export function completedStudent(): StudentFixture {
  return {
    label: "completed",
    me: clone(meJson) as MeOut,
    phases: clone(phasesJson) as PhaseProgress[],
    overview: assertOverviewShape(clone(overviewJson) as unknown as Phase4Overview),
    cta: { name: new RegExp(`^${SECTION_B.ctaPrefix}: ${SECTION_B.title}`), href: SECTION_B.href },
  };
}

/** A student still working on Phase 4: Project Stories has 1 of 3 stories, so the landing page continues at A2. */
export function incompleteStudent(): StudentFixture {
  const base = completedStudent();
  const overview = base.overview;
  overview.phase = { ...overview.phase, status: "in_progress", completed_at: null, completed_by_validation: false, eligible_for_completion: false };
  overview.editable = true;
  overview.stories = { ...overview.stories, python: null, power_bi: null };
  for (const m of overview.modules) {
    if (m.key === "project_stories") Object.assign(m, { met: false, current: 1, problems: ["Add your Python project story.", "Add your Power BI project story."] });
  }
  for (const r of overview.requirements) if (r.code === "p4_project_stories") Object.assign(r, { met: false, current: 1 });
  overview.submission = { state: "incomplete", message: "1 of 6 modules still needs work." };
  const phases = base.phases.map((p) =>
    p.phase_number === 4
      ? {
          ...p,
          status: "in_progress" as const,
          completed_at: null,
          progress_pct: 83,
          allowed_actions: [],
          requirements: p.requirements.map((r) => (r.code === "p4_project_stories" ? { ...r, met: false, current: 1 } : r)),
        }
      : p,
  );
  return {
    label: "incomplete",
    me: base.me,
    phases,
    overview,
    cta: { name: /^Continue: A2 · Project Stories/, href: "/student/phase-4/communication/project-stories" },
  };
}

export const STUDENT_STATES = [completedStudent, incompleteStudent] as const;
