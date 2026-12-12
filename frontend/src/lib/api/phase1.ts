"use client";

/**
 * Phase 1 — Core Skills API (backend app/api/v1/phase1_core.py).
 * Approval is decided only by the server-side validator; nothing here can set a status.
 * Roles, listings and top skills/tools are read from the student's validated PDF: there is no
 * manual entry. The student only ticks step checkboxes and chooses a preferred role and core skills.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";

export type Eligibility = "direct" | "additional_qualification";
export type SubmissionStatus = "not_submitted" | "under_validation" | "rejected" | "approved";

export interface Finding {
  id: string;
  rank: number;
  name: string;
  is_core: boolean;
}

export interface Phase1Role {
  id: string;
  sequence: number;
  title: string;
  eligibility: Eligibility | null;
  notes: string | null;
  research_completed: boolean;
  research_completed_at: string | null;
  is_preferred: boolean;
  skills: Finding[];
  tools: Finding[];
  findings_complete: boolean;
  listings_count: number;
}

export interface RoleListing {
  id: string;
  listing_no: number;
  company_name: string;
  job_title: string;
  job_description: string;
  key_skills: string;
  page_number: number;
}

export interface Phase1Step {
  number: number;
  key: string;
  title: string;
  completion: "self" | "auto";
  instructions: string[];
  completed: boolean;
  completed_at: string | null;
  prompt: { number: 1 | 2; text: string; missing_fields: string[] } | null;
}

export interface ValidationIssue {
  code: string;
  message: string;
  role?: number;
  record?: number;
  missing?: string[];
  page?: number;
}

export interface RoleReport {
  sequence: number;
  title: string | null;
  found: boolean;
  page: number | null;
  records_total: number;
  records_complete: number;
  passed: boolean;
  issues: string[];
  skills?: string[];
  tools?: string[];
  records: {
    record: number;
    page: number;
    company: string;
    job_title: string;
    description_chars: number;
    key_skills_present: boolean;
    missing: string[];
    complete: boolean;
    duplicate: boolean;
  }[];
}

export interface ValidationReport {
  validator_version: string;
  decision: "approved" | "rejected";
  page_count: number | null;
  summary: {
    roles_expected?: number | null;
    roles_found?: number;
    roles_passed?: number;
    records_total?: number;
    records_complete?: number;
    roles_with_analysis?: number;
    min_records_per_role?: number;
  };
  roles: RoleReport[];
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface Submission {
  id: string;
  attempt_no: number;
  status: Exclude<SubmissionStatus, "not_submitted">;
  original_name: string;
  size_bytes: number;
  page_count: number | null;
  submitted_at: string;
  validated_at: string | null;
  validator_version: string | null;
  error_count: number;
  warning_count: number;
  errors?: ValidationIssue[];
  warnings?: ValidationIssue[];
  report?: ValidationReport | null;
}

export interface Phase1Overview {
  phase: { status: string; completed_at: string | null; completed_by_validation: boolean };
  editable: boolean;
  profile: { name: string | null; branch: string | null; college: string | null; sector: string | null; missing: string[] };
  steps: Phase1Step[];
  roles: { count: number; limit: number; researched: number; findings_complete: number; listings: number };
  /** Separate statuses: a checkbox never stands in for validation or extraction. */
  statuses: {
    instruction_steps_completed: number;
    instruction_steps_total: number;
    pdf_uploaded: boolean;
    pdf_validated: boolean;
    data_saved: boolean;
    selection_complete: boolean;
    phase_complete: boolean;
  };
  preferred_role: { id: string; title: string } | null;
  core_skills: string[];
  upload: { ready: boolean; missing: string[] };
  selection: { ready: boolean; missing: string[]; min_core_skills: number };
  submission: { status: SubmissionStatus; attempts: number; latest: Submission | null };
  next_action: { step: number | null; label: string };
  settings: {
    pdf_max_mb: number;
    pdf_max_pages: number;
    min_records_per_role: number;
    min_description_chars: number;
    min_core_skills: number;
  };
}

export interface RolesPayload {
  items: Phase1Role[];
  limit: number;
}

export interface UploadResult {
  submission: Submission;
  overview: Phase1Overview;
}

const BASE = "/student/phase-1";

export const p1Keys = {
  overview: ["student", "phase-1"] as const,
  roles: ["student", "phase-1", "roles"] as const,
  listings: (roleId: string) => ["student", "phase-1", "roles", roleId, "listings"] as const,
  submissions: ["student", "phase-1", "submissions"] as const,
  submission: (id: string) => ["student", "phase-1", "submissions", id] as const,
};

export function usePhase1Overview() {
  return useQuery({
    queryKey: p1Keys.overview,
    queryFn: ({ signal }) => api.get<Phase1Overview>(BASE, undefined, { signal }),
  });
}

export function usePhase1Roles() {
  return useQuery({
    queryKey: p1Keys.roles,
    queryFn: ({ signal }) => api.get<RolesPayload>(`${BASE}/roles`, undefined, { signal }),
  });
}

export function useRoleListings(roleId: string | null) {
  return useQuery({
    queryKey: p1Keys.listings(roleId ?? "none"),
    queryFn: ({ signal }) =>
      api.get<{ role: { id: string; sequence: number; title: string }; items: RoleListing[] }>(
        `${BASE}/roles/${roleId}/listings`,
        undefined,
        { signal },
      ),
    enabled: Boolean(roleId),
  });
}

export function useSubmissions() {
  return useQuery({
    queryKey: p1Keys.submissions,
    queryFn: ({ signal }) => api.get<{ items: Submission[] }>(`${BASE}/submissions`, undefined, { signal }),
  });
}

export function useSubmission(id: string | null) {
  return useQuery({
    queryKey: p1Keys.submission(id ?? "none"),
    queryFn: ({ signal }) => api.get<Submission>(`${BASE}/submissions/${id}`, undefined, { signal }),
    enabled: Boolean(id),
  });
}

/** Invalidate everything Phase 1 touches (overview, roles, phases, dashboard, nav). */
function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["student"] });
  };
}

export function useStepToggle() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ key, done }: { key: string; done: boolean }) =>
      done ? api.post<Phase1Overview>(`${BASE}/steps/${key}`) : api.delete<Phase1Overview>(`${BASE}/steps/${key}`),
    onSuccess: invalidate,
  });
}

export function useSetPreferredRole() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (roleId: string) => api.put<Phase1Overview>(`${BASE}/preferred-role`, { role_id: roleId }),
    onSuccess: invalidate,
  });
}

export function useSetCoreSkills() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (findingIds: string[]) => api.put<Phase1Overview>(`${BASE}/core-skills`, { finding_ids: findingIds }),
    onSuccess: invalidate,
  });
}

export function useUploadPdf() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("file", file, file.name);
      return api.post<UploadResult>(`${BASE}/submissions`, form);
    },
    onSettled: invalidate,
  });
}

export function submissionFileUrl(id: string): string {
  return `/api/v1${BASE}/submissions/${id}/file`;
}

export const STATUS_LABEL: Record<SubmissionStatus, string> = {
  not_submitted: "Not submitted",
  under_validation: "Under validation",
  rejected: "Rejected",
  approved: "Approved",
};

export const FIELD_LABEL: Record<string, string> = {
  company: "Company Name",
  job_title: "Job Title",
  description: "Job Description",
  key_skills: "Key Skills",
};
