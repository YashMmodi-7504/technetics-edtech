"use client";

/**
 * Phase 4 — Communication Skills API (backend app/api/v1/phase4.py).
 * Only structured text, ratings and a practice log are stored. Nothing is recorded or uploaded;
 * timers run in the browser. Completion happens only through "Submit Phase 4", only when the phase
 * is unlocked in the phase sequence, after the server re-checks all six modules.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";
import type { RepoCategory } from "./phase3";

export type { RepoCategory } from "./phase3";
export { CATEGORY_LABEL, REPO_CATEGORIES } from "./phase3";

export type ModuleKey = "introduction" | "project_stories" | "speaking" | "professional" | "interview" | "showcase";

export interface Lesson {
  key: string;
  title: string;
  points: string[];
  appropriate: string[];
  inappropriate: string[];
}

export interface ModuleContent {
  number: number;
  key: ModuleKey;
  title: string;
  summary: string;
  intro: string[];
  lessons: Lesson[];
}

export interface ItemContent {
  key: string;
  module: ModuleKey;
  group: string;
  title: string;
  prompt: string;
  min_words: number;
  max_words: number;
  hint: string;
  example: string;
  original: string;
  has_question: boolean;
  allows_reflection: boolean;
  target_seconds: number | null;
}

export interface StoryFieldContent {
  key: string;
  label: string;
  prompt: string;
  min_words: number;
  max_chars: number;
}

export interface Labelled {
  key: string;
  label: string;
}

export interface Phase4Content {
  modules: ModuleContent[];
  items: ItemContent[];
  checks: (Labelled & { module: ModuleKey })[];
  story_fields: StoryFieldContent[];
  story_example: string;
  interview_groups: Labelled[];
  exercises: Labelled[];
  speaking_dimensions: Labelled[];
  assessment_dimensions: Labelled[];
  baseline_explanation: string;
  words_per_minute: number;
  limits: {
    question_words: [number, number];
    reflection_max_words: number;
    session_seconds: [number, number];
    session_reflection_words: [number, number];
    assessment_note_chars: number;
  };
  overclaim_phrases: string[];
  humility_hint: string;
  job_ready_note: string;
}

export interface SavedResponse {
  question: string | null;
  response: string;
  reflection: string | null;
  words: number;
  estimated_seconds: number;
  valid: boolean;
  problem: string | null;
  hints: string[];
  updated_at: string;
}

export type StoryStatus = "missing" | "incomplete" | "needs_review" | "complete";

export interface ProjectStory {
  category: RepoCategory;
  repo_slot: number | null;
  repository: { title: string; url: string } | null;
  fields: Record<string, string>;
  honesty_confirmed: boolean;
  hints: string[];
  updated_at: string;
  status: StoryStatus;
  missing_fields: string[];
  review_reason: string | null;
}

export interface PracticeSession {
  id: string;
  exercise_key: string;
  exercise: string;
  duration_seconds: number;
  ratings: Record<string, number>;
  reflection: string;
  created_at: string;
}

export interface SelfAssessment {
  ratings: Record<string, number>;
  note: string | null;
  confirmed_at: string | null;
  updated_at: string;
  locked: boolean;
}

export interface ModuleStatus {
  key: ModuleKey;
  title: string;
  met: boolean;
  current: number;
  target: number;
  problems: string[];
}

export type SubmissionState = "incomplete" | "ready_not_eligible" | "ready" | "completed";

export interface Phase4Overview {
  access_policy: "sequential" | "open";
  phase: { status: string; completed_at: string | null; completed_by_validation: boolean; eligible_for_completion: boolean };
  editable: boolean;
  content: Phase4Content;
  responses: Record<string, SavedResponse>;
  stories: Record<RepoCategory, ProjectStory | null>;
  project_options: Record<RepoCategory, { slot: number; title: string; url: string }[]>;
  practice_sessions: PracticeSession[];
  practice_session_count: number;
  checks: string[];
  assessments: { baseline: SelfAssessment | null; final: SelfAssessment | null };
  modules: ModuleStatus[];
  requirements: { code: string; title: string; met: boolean; current: number | null; target: number | null }[];
  submission: { state: SubmissionState; message: string };
  /** Interview Preparation Step 1: the saved target job, or null. Questions and answers are never stored. */
  interview_job: InterviewJob | null;
  storage_note: string;
}

export interface InterviewJobInput {
  role: string;
  company: string;
  description: string;
  details: string;
  link: string;
}

export interface InterviewJob extends InterviewJobInput {
  updated_at: string;
}

const BASE = "/student/phase-4";
export const p4Keys = { overview: ["student", "phase-4"] as const };

export function usePhase4Overview() {
  return useQuery({
    queryKey: p4Keys.overview,
    queryFn: ({ signal }) => api.get<Phase4Overview>(BASE, undefined, { signal }),
    retry: false,
  });
}

/** Every Phase 4 write returns the fresh overview; it is written straight into the cache. */
function useP4Mutation<V>(fn: (v: V) => Promise<Phase4Overview>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (data) => qc.setQueryData(p4Keys.overview, data),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["student"] });
    },
  });
}

export const useSaveResponse = () =>
  useP4Mutation(({ key, ...body }: { key: string; response: string; question?: string | null; reflection?: string | null }) =>
    api.put<Phase4Overview>(`${BASE}/responses/${key}`, body),
  );

export const useClearResponse = () => useP4Mutation((key: string) => api.delete<Phase4Overview>(`${BASE}/responses/${key}`));

export const useSaveStory = () =>
  useP4Mutation(({ category, ...body }: { category: RepoCategory; repo_slot: number; honesty_confirmed: boolean } & Record<string, unknown>) =>
    api.put<Phase4Overview>(`${BASE}/project-stories/${category}`, body),
  );

export const useClearStory = () =>
  useP4Mutation((category: RepoCategory) => api.delete<Phase4Overview>(`${BASE}/project-stories/${category}`));

export const useLogSession = () =>
  useP4Mutation(
    (body: { exercise_key: string; duration_seconds: number; ratings: Record<string, number>; reflection: string; confirmed: boolean }) =>
      api.post<Phase4Overview>(`${BASE}/practice-sessions`, body),
  );

export const useDeleteSession = () => useP4Mutation((id: string) => api.delete<Phase4Overview>(`${BASE}/practice-sessions/${id}`));

export const usePhase4Check = () =>
  useP4Mutation(({ key, done }: { key: string; done: boolean }) =>
    done ? api.post<Phase4Overview>(`${BASE}/checks/${key}`) : api.delete<Phase4Overview>(`${BASE}/checks/${key}`),
  );

export const useSaveAssessment = () =>
  useP4Mutation(
    ({ kind, ...body }: { kind: "baseline" | "final"; ratings: Record<string, number>; note: string | null; confirmed: boolean }) =>
      api.put<Phase4Overview>(`${BASE}/self-assessments/${kind}`, body),
  );

export const useSaveInterviewJob = () =>
  useP4Mutation((body: InterviewJobInput) => api.put<Phase4Overview>(`${BASE}/interview-prep/job`, body));
export const useClearInterviewJob = () => useP4Mutation(() => api.delete<Phase4Overview>(`${BASE}/interview-prep/job`));

export const useSubmitPhase4 = () => useP4Mutation(() => api.post<Phase4Overview>(`${BASE}/submit`));

// --- shared text helpers (same rules as backend app/engines/phase4_rules.py) ---------------------

/** Whitespace-separated tokens containing at least one letter or digit. */
export function wordCount(text: string): number {
  return text.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;
}

export function speakingSeconds(words: number, wordsPerMinute: number): number {
  return Math.round((words * 60) / wordsPerMinute);
}

export function formatSeconds(total: number): string {
  const s = Math.max(0, Math.round(total));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Phrases that may overstate ability or results: a gentle hint, never an error. */
export function overclaims(text: string, phrases: string[]): string[] {
  const lowered = ` ${text.toLowerCase()} `;
  return phrases.filter((p) => {
    const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`).test(lowered);
  });
}
