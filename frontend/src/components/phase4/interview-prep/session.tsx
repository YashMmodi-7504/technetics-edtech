"use client";

/**
 * Temporary, in-memory state for the Interview Preparation preview (frontend milestone before G4/G5).
 *
 * - Lives in React state in the Interview Preparation layout, so it survives moving between the steps
 *   and is lost on refresh, on closing the tab, and when the student leaves Interview Preparation.
 * - Never written to browser storage, cookies or the API, and never sent anywhere.
 * - Mirrors the approved rules where they affect what the student sees: exactly 100 questions; statuses
 *   Not Started / In Progress / Prepared (O-1); 80 of 100 Prepared (D8); the question set cannot be
 *   replaced once any question is Prepared (D5). The server will be authoritative from G5.
 */

import { createContext, useContext, useMemo, useReducer, type ReactNode } from "react";
import { PREPARATION_AREAS, PREPARED_TARGET, type AiToolKey, type CategoryKey, type StatusKey } from "./content";

export interface TargetJob {
  title: string;
  company: string;
  jd: string;
  extra: string;
  /** Set when the target was taken from a Phase 1 listing (Step 2). */
  fromListing: { company: string; jobTitle: string } | null;
}

export interface TrackedQuestion {
  number: number;
  text: string;
  category: CategoryKey | null;
  status: StatusKey;
}

export interface SessionState {
  target: TargetJob | null;
  tool: AiToolKey | null;
  questionChecklist: Record<number, boolean>;
  questions: TrackedQuestion[] | null;
  applyChecklist: Record<number, boolean>;
}

type Action =
  | { type: "setTarget"; target: TargetJob }
  | { type: "clearTarget" }
  | { type: "setTool"; tool: AiToolKey }
  | { type: "toggleQuestionCheck"; index: number }
  | { type: "importQuestions"; questions: { text: string; category: CategoryKey | null }[] }
  | { type: "setStatus"; number: number; status: StatusKey }
  | { type: "setCategory"; number: number; category: CategoryKey | null }
  | { type: "toggleApplyCheck"; index: number };

export const EMPTY_SESSION: SessionState = { target: null, tool: null, questionChecklist: {}, questions: null, applyChecklist: {} };

export function isLocked(s: SessionState): boolean {
  return Boolean(s.questions?.some((q) => q.status === "prepared"));
}

export function sessionReducer(s: SessionState, a: Action): SessionState {
  switch (a.type) {
    case "setTarget":
      return { ...s, target: a.target };
    case "clearTarget":
      return { ...s, target: null };
    case "setTool":
      return { ...s, tool: a.tool };
    case "toggleQuestionCheck":
      return { ...s, questionChecklist: { ...s.questionChecklist, [a.index]: !s.questionChecklist[a.index] } };
    case "importQuestions":
      // Exactly 100, and never over a set that has Prepared questions (D5).
      if (a.questions.length !== PREPARED_TARGET.total || isLocked(s)) return s;
      return { ...s, questions: a.questions.map((q, i) => ({ number: i + 1, text: q.text, category: q.category, status: "not_started" })) };
    case "setStatus":
      return { ...s, questions: s.questions?.map((q) => (q.number === a.number ? { ...q, status: a.status } : q)) ?? null };
    case "setCategory":
      return { ...s, questions: s.questions?.map((q) => (q.number === a.number ? { ...q, category: a.category } : q)) ?? null };
    case "toggleApplyCheck":
      return { ...s, applyChecklist: { ...s.applyChecklist, [a.index]: !s.applyChecklist[a.index] } };
  }
}

export interface Progress {
  total: number;
  prepared: number;
  inProgress: number;
  notStarted: number;
  /** Prepared as a share of 100, rounded down. */
  percent: number;
  remaining: number;
  /** Prepared still needed to reach 80. */
  toTarget: number;
  met: boolean;
  byCategory: { key: CategoryKey | null; title: string; total: number; prepared: number; inProgress: number }[];
}

export function progressOf(questions: TrackedQuestion[] | null): Progress {
  const qs = questions ?? [];
  const count = (st: StatusKey, list = qs) => list.filter((q) => q.status === st).length;
  const prepared = count("prepared");
  const keys: (CategoryKey | null)[] = [...PREPARATION_AREAS.map((a) => a.key), null];
  return {
    total: qs.length,
    prepared,
    inProgress: count("in_progress"),
    notStarted: count("not_started"),
    percent: Math.floor((prepared / PREPARED_TARGET.total) * 100),
    remaining: qs.length - prepared,
    toTarget: Math.max(0, PREPARED_TARGET.min - prepared),
    met: prepared >= PREPARED_TARGET.min,
    byCategory: keys
      .map((key) => {
        const list = qs.filter((q) => q.category === key);
        return { key, title: key ? PREPARATION_AREAS.find((a) => a.key === key)!.title : "Not categorised", total: list.length, prepared: count("prepared", list), inProgress: count("in_progress", list) };
      })
      .filter((c) => c.key !== null || c.total > 0),
  };
}

const SessionContext = createContext<{ state: SessionState; dispatch: (a: Action) => void } | null>(null);

export function InterviewPrepSession({ children, initial = EMPTY_SESSION }: { children: ReactNode; initial?: SessionState }) {
  const [state, dispatch] = useReducer(sessionReducer, initial);
  const value = useMemo(() => ({ state, dispatch }), [state]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/** Outside the provider (for example in an isolated test) the state is empty and changes are kept locally. */
export function useInterviewPrepSession() {
  const ctx = useContext(SessionContext);
  const [state, dispatch] = useReducer(sessionReducer, EMPTY_SESSION);
  return ctx ?? { state, dispatch };
}
