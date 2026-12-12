/** Shared TanStack Query keys (invalidation targets used across pages). */
export const keys = {
  latestRun: ["student", "recommendations", "latest"] as const,
  roadmap: ["student", "roadmap"] as const,
  dashboard: ["student", "dashboard"] as const,
  phases: ["student", "phases"] as const,
  phaseHistory: (n: number) => ["student", "phases", n, "history"] as const,
  role: (id: string, rec?: string | null) => ["student", "roles", id, rec ?? null] as const,
  roleEvidence: (id: string) => ["student", "roles", id, "evidence"] as const,
  simulation: ["student", "simulation"] as const,
  tasks: ["student", "tasks"] as const,
  task: (id: string) => ["student", "tasks", id] as const,
  portfolio: ["student", "portfolio"] as const,
  project: (id: string) => ["student", "projects", id] as const,
  communication: ["student", "communication"] as const,
  module: (id: string) => ["student", "modules", id] as const,
  assessment: (id: string) => ["student", "assessments", id] as const,
  feedback: ["student", "feedback"] as const,
};
