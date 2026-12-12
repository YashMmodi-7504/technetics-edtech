"use client";

/**
 * Phase 3 — Digital Footprint API (backend app/api/v1/phase3.py).
 * The platform stores only project titles and GitHub repository links. It never visits GitHub:
 * links are checked for format only. Completion happens only through "Submit Phase 3", and only
 * when the phase is unlocked in the phase sequence.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";

export type RepoCategory = "sql" | "python" | "power_bi";
export const REPO_CATEGORIES: RepoCategory[] = ["sql", "python", "power_bi"];
export const CATEGORY_LABEL: Record<RepoCategory, string> = { sql: "SQL", python: "Python", power_bi: "Power BI" };

export interface Phase3Step {
  number: number;
  key: string;
  title: string;
  summary: string;
  instructions: string[];
  examples: string[];
  templates: { title: string; text: string }[];
  completed: boolean;
  completed_at: string | null;
}

export type SubmissionState = "links_incomplete" | "ready_not_eligible" | "ready" | "completed";

export interface Phase3Overview {
  access_policy: "sequential" | "open";
  phase: { status: string; completed_at: string | null; completed_by_validation: boolean; eligible_for_completion: boolean };
  editable: boolean;
  steps: Phase3Step[];
  statuses: {
    instruction_steps_completed: number;
    instruction_steps_total: number;
    links: Record<RepoCategory, { valid: number; total: number }>;
    links_valid: number;
    links_total: number;
    all_links_valid: boolean;
    phase_complete: boolean;
  };
  submission: { state: SubmissionState; message: string };
  problems: { category: RepoCategory; slot: number; code: string; message: string }[];
  validation_note: string;
}

export interface RepoRecord {
  category: RepoCategory;
  slot: number;
  title: string;
  url: string;
  valid: boolean;
  updated_at: string;
}

const BASE = "/student/phase-3";
const p3Key = ["student", "phase-3"] as const;
export const p3Keys = { overview: p3Key, repositories: [...p3Key, "repositories"] as const };

export function usePhase3Overview() {
  return useQuery({
    queryKey: p3Keys.overview,
    queryFn: ({ signal }) => api.get<Phase3Overview>(BASE, undefined, { signal }),
    retry: false,
  });
}

export function useRepositories() {
  return useQuery({
    queryKey: p3Keys.repositories,
    queryFn: ({ signal }) =>
      api.get<{ categories: Record<RepoCategory, (RepoRecord | null)[]> }>(`${BASE}/repositories`, undefined, { signal }),
  });
}

function useP3Mutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["student"] });
    },
  });
}

export const usePhase3Step = () =>
  useP3Mutation(({ key, done }: { key: string; done: boolean }) =>
    done ? api.post<Phase3Overview>(`${BASE}/steps/${key}`) : api.delete<Phase3Overview>(`${BASE}/steps/${key}`),
  );

export const useSaveRepository = () =>
  useP3Mutation(({ category, slot, title, url }: { category: RepoCategory; slot: number; title: string; url: string }) =>
    api.put<{ record: RepoRecord; overview: Phase3Overview }>(`${BASE}/repositories/${category}/${slot}`, { title, url }),
  );

export const useClearRepository = () =>
  useP3Mutation(({ category, slot }: { category: RepoCategory; slot: number }) =>
    api.delete<{ overview: Phase3Overview }>(`${BASE}/repositories/${category}/${slot}`),
  );

export const useSubmitPhase3 = () => useP3Mutation(() => api.post<Phase3Overview>(`${BASE}/submit`));
