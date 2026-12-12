"use client";

/**
 * Phase 2 — Process Management API (backend app/api/v1/phase2.py).
 * The student defines their own project, milestones and recurring tasks; nothing is assigned,
 * graded or completed automatically. Uploading evidence never completes a task or milestone.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Cadence } from "@/lib/periods";
import { api } from "./client";

export type TaskState = "done" | "done_late" | "missed" | "pending";
export type EvidenceKind =
  | "report"
  | "image"
  | "dashboard_screenshot"
  | "app_screenshot"
  | "notebook"
  | "data_file"
  | "document"
  | "presentation"
  | "other";

export const EVIDENCE_KIND_LABEL: Record<EvidenceKind, string> = {
  report: "Report",
  image: "Image",
  dashboard_screenshot: "Dashboard screenshot",
  app_screenshot: "Application screenshot",
  notebook: "Notebook",
  data_file: "Data file",
  document: "Document",
  presentation: "Presentation",
  other: "Other",
};

export interface Project {
  id: string;
  status: "active" | "archived";
  source_role_id: string | null;
  target_role: string;
  title: string;
  problem_statement: string | null;
  industry: string | null;
  dataset_source: string | null;
  skills: string[];
  tools: string[];
  started_on: string;
  target_end_on: string | null;
  archived_at: string | null;
  created_at: string;
}

export interface Milestone {
  id: string;
  position: number;
  title: string;
  description: string | null;
  due_on: string | null;
  completed: boolean;
  completed_at: string | null;
}

export interface Rate {
  expected: number;
  done: number;
  missed: number;
  pct: number | null;
}

export interface Task {
  id: string;
  cadence: Cadence;
  title: string;
  notes: string | null;
  milestone_id: string | null;
  position: number;
  archived: boolean;
  archived_at: string | null;
  has_history: boolean;
  rate: Rate;
}

export interface PeriodItem {
  task_id: string;
  title: string;
  milestone_id: string | null;
  archived: boolean;
  state: TaskState;
  completed_at: string | null;
  note: string | null;
}

export interface PeriodSummary {
  cadence: Cadence;
  period_start: string;
  period_end: string;
  label: string;
  expected: number;
  done: number;
  late: number;
  missed: number;
  pct: number | null;
  items: PeriodItem[];
  is_current?: boolean;
  is_future?: boolean;
  upcoming?: { task_id: string; title: string }[];
}

export interface CadenceProgress {
  current: PeriodSummary;
  trend: Omit<PeriodSummary, "items">[];
  active_tasks: number;
  archived_tasks: number;
  all_time: Rate;
  tasks: Task[];
}

export interface Progress {
  today: string;
  cadences: Record<Cadence, CadenceProgress>;
  milestones: { total: number; completed: number };
  overall: { basis: "milestones"; completed: number; total: number; pct: number | null };
  evidence: Partial<Record<EvidenceKind, number>>;
}

export interface ProjectBundle {
  project: Project;
  milestones: Milestone[];
  progress: Progress;
}

/** One Phase 2 completion criterion, as evaluated by the server's phase engine. */
export interface CompletionCriterion {
  code: string;
  title: string;
  current: number;
  target: number;
  met: boolean;
  hint: string | null;
}

export type CompletionState = "incomplete" | "ready" | "ready_not_eligible" | "completed";

export interface Phase2Completion {
  status: string;
  state: CompletionState;
  message: string;
  met: number;
  total: number;
  criteria: CompletionCriterion[];
  completed_at: string | null;
}

export interface Phase2Overview {
  access_policy: "sequential" | "open";
  today: string;
  suggestions: { preferred_role: { id: string; title: string } | null; core_skills: string[]; tools: string[] };
  active: ProjectBundle | null;
  archived_projects: number;
  completion: Phase2Completion;
  limits: {
    files_per_upload: number;
    upload_total_mb: number;
    tasks_per_cadence: number;
    file_types: { type: string; extensions: string[]; max_mb: number }[];
  };
}

export interface Evidence {
  id: string;
  kind: EvidenceKind;
  title: string;
  description: string | null;
  milestone_id: string | null;
  task_id: string | null;
  original_name: string;
  file_type: string;
  previewable: boolean;
  size_bytes: number;
  created_at: string;
}

export interface UploadResult {
  results: { file: string; ok: boolean; code?: string; message?: string; evidence?: Evidence }[];
  uploaded: number;
  rejected: number;
}

export interface ProjectInput {
  target_role: string;
  title: string;
  problem_statement?: string | null;
  industry?: string | null;
  dataset_source?: string | null;
  skills: string[];
  tools: string[];
  started_on?: string | null;
  target_end_on?: string | null;
  source_role_id?: string | null;
}

const BASE = "/student/phase-2";
export const p2Key = ["student", "phase-2"] as const;

export const p2Keys = {
  overview: p2Key,
  projects: [...p2Key, "projects"] as const,
  project: (id: string) => [...p2Key, "project", id] as const,
  tasks: (id: string) => [...p2Key, "project", id, "tasks"] as const,
  period: (id: string, c: Cadence, p: string) => [...p2Key, "project", id, "period", c, p] as const,
  history: (id: string, c: Cadence, from: string, to: string) =>
    [...p2Key, "project", id, "history", c, from, to] as const,
  missed: (id: string) => [...p2Key, "project", id, "missed"] as const,
  evidence: (id: string) => [...p2Key, "project", id, "evidence"] as const,
};

export function usePhase2Overview() {
  return useQuery({
    queryKey: p2Keys.overview,
    queryFn: ({ signal }) => api.get<Phase2Overview>(BASE, undefined, { signal }),
    retry: false,
  });
}

export function useProjects() {
  return useQuery({
    queryKey: p2Keys.projects,
    queryFn: ({ signal }) => api.get<{ items: Project[] }>(`${BASE}/projects`, undefined, { signal }),
  });
}

export function useProject(id: string | null) {
  return useQuery({
    queryKey: p2Keys.project(id ?? "none"),
    queryFn: ({ signal }) => api.get<ProjectBundle>(`${BASE}/projects/${id}`, undefined, { signal }),
    enabled: Boolean(id),
  });
}

export function useTasks(id: string | null) {
  return useQuery({
    queryKey: p2Keys.tasks(id ?? "none"),
    queryFn: ({ signal }) => api.get<{ items: Task[] }>(`${BASE}/projects/${id}/tasks`, undefined, { signal }),
    enabled: Boolean(id),
  });
}

export function usePeriod(id: string | null, cadence: Cadence, period: string | null) {
  return useQuery({
    queryKey: p2Keys.period(id ?? "none", cadence, period ?? "none"),
    queryFn: ({ signal }) =>
      api.get<PeriodSummary>(`${BASE}/projects/${id}/periods/${cadence}/${period}`, undefined, { signal }),
    enabled: Boolean(id && period),
  });
}

export function useHistory(id: string | null, cadence: Cadence, from: string | null, to: string | null) {
  return useQuery({
    queryKey: p2Keys.history(id ?? "none", cadence, from ?? "", to ?? ""),
    queryFn: ({ signal }) =>
      api.get<{ cadence: Cadence; periods: PeriodSummary[] }>(
        `${BASE}/projects/${id}/history`,
        { cadence, from: from ?? "", to: to ?? "" },
        { signal },
      ),
    enabled: Boolean(id && from && to),
  });
}

export function useEvidence(id: string | null) {
  return useQuery({
    queryKey: p2Keys.evidence(id ?? "none"),
    queryFn: ({ signal }) => api.get<{ items: Evidence[] }>(`${BASE}/projects/${id}/evidence`, undefined, { signal }),
    enabled: Boolean(id),
  });
}

function useP2Mutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: p2Key });
    },
  });
}

export const useCreateProject = () =>
  useP2Mutation((body: ProjectInput) => api.post<ProjectBundle>(`${BASE}/projects`, body));
export const useEditProject = () =>
  useP2Mutation(({ id, ...body }: Partial<ProjectInput> & { id: string }) =>
    api.patch<ProjectBundle>(`${BASE}/projects/${id}`, body),
  );
export const useArchiveProject = () =>
  useP2Mutation((id: string) => api.post<ProjectBundle>(`${BASE}/projects/${id}/archive`));

export const useAddMilestone = () =>
  useP2Mutation(({ projectId, ...body }: { projectId: string; title: string; due_on?: string | null; description?: string | null }) =>
    api.post<{ items: Milestone[] }>(`${BASE}/projects/${projectId}/milestones`, body),
  );
export const useEditMilestone = () =>
  useP2Mutation(
    ({ id, ...body }: { id: string; title?: string; due_on?: string | null; completed?: boolean; position?: number; description?: string | null }) =>
      api.patch<{ items: Milestone[] }>(`${BASE}/milestones/${id}`, body),
  );
export const useDeleteMilestone = () =>
  useP2Mutation((id: string) => api.delete<{ items: Milestone[] }>(`${BASE}/milestones/${id}`));

export const useAddTask = () =>
  useP2Mutation(
    ({ projectId, ...body }: { projectId: string; cadence: Cadence; title: string; notes?: string | null; milestone_id?: string | null }) =>
      api.post<{ task: Task }>(`${BASE}/projects/${projectId}/tasks`, body),
  );
export const useEditTask = () =>
  useP2Mutation(({ id, ...body }: { id: string; title?: string; notes?: string | null; milestone_id?: string | null }) =>
    api.patch<{ task: Task }>(`${BASE}/tasks/${id}`, body),
  );
export const useArchiveTask = () =>
  useP2Mutation(({ id, restore }: { id: string; restore?: boolean }) =>
    api.post<{ task: Task }>(`${BASE}/tasks/${id}/${restore ? "restore" : "archive"}`),
  );
export const useDeleteTask = () => useP2Mutation((id: string) => api.delete<{ status: string }>(`${BASE}/tasks/${id}`));

/** Tick or untick one task for one period (the student's explicit action). */
export const useTick = () =>
  useP2Mutation(({ taskId, period, done }: { taskId: string; period: string; done: boolean }) =>
    done
      ? api.put<{ task: Task; period: PeriodSummary }>(`${BASE}/tasks/${taskId}/completions/${period}`, {})
      : api.delete<{ task: Task; period: PeriodSummary }>(`${BASE}/tasks/${taskId}/completions/${period}`),
  );

export const useUploadEvidence = () =>
  useP2Mutation(
    ({ projectId, files, kind, title, milestoneId, taskId }: {
      projectId: string;
      files: File[];
      kind: EvidenceKind;
      title?: string;
      milestoneId?: string | null;
      taskId?: string | null;
    }) => {
      const form = new FormData();
      for (const f of files) form.append("files", f, f.name);
      form.append("kind", kind);
      if (title) form.append("title", title);
      if (milestoneId) form.append("milestone_id", milestoneId);
      if (taskId) form.append("task_id", taskId);
      return api.post<UploadResult>(`${BASE}/projects/${projectId}/evidence`, form);
    },
  );
export const useEditEvidence = () =>
  useP2Mutation(({ id, ...body }: { id: string; title?: string; kind?: EvidenceKind; milestone_id?: string | null; task_id?: string | null }) =>
    api.patch<Evidence>(`${BASE}/evidence/${id}`, body),
  );
export const useDeleteEvidence = () => useP2Mutation((id: string) => api.delete<{ status: string }>(`${BASE}/evidence/${id}`));

/**
 * Submit Phase 2: the server re-evaluates every criterion and, when all are met and Phase 2 is
 * unlocked in the sequence, completes it through the phase engine (which unlocks Phase 3).
 */
export function useSubmitPhase2() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<{ completion: Phase2Completion }>(`${BASE}/submit`),
    onSettled: () => {
      // Phase 2 views, the phase list (sidebar locks) and the dashboard all change.
      void qc.invalidateQueries({ queryKey: ["student"] });
    },
  });
}

export function evidenceFileUrl(id: string): string {
  return `/api/v1${BASE}/evidence/${id}/file`;
}
