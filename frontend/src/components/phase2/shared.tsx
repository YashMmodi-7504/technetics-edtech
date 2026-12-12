"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Circle, Clock, FlaskConical, Lock, XCircle } from "lucide-react";
import { cn } from "cn";
import { PhaseIconTile, phaseEyebrow } from "@/components/shared/phase-theme";
import { PageHeader, SectionCard } from "@/components/shared/page-header";
import { ErrorState, LoadingSkeleton } from "@/components/shared/states";
import { AdmittedOnly } from "@/components/student/gates";
import { Button } from "@/components/ui/button";
import { isApiError } from "@/lib/api/client";
import { usePhase2Overview, type Phase2Overview, type TaskState } from "@/lib/api/phase2";
import { ProgressBar } from "@/components/shared/progress-bar";
import { SectionTabs } from "@/components/shared/section-tabs";

const TABS = [
  { href: "/student/phase-2", label: "Overview" },
  { href: "/student/phase-2/project", label: "Project" },
  { href: "/student/phase-2/tasks", label: "Tasks" },
  { href: "/student/phase-2/evidence", label: "Evidence" },
  { href: "/student/phase-2/progress", label: "Progress" },
];

/** The project being viewed: `?project=<id>` (e.g. an archived one) or the active project. */
export function useSelectedProject(data: Phase2Overview | undefined): { projectId: string | null; viewingArchived: boolean } {
  const param = useSearchParams().get("project");
  const active = data?.active?.project.id ?? null;
  const projectId = param ?? active;
  return { projectId, viewingArchived: Boolean(param && param !== active) };
}

export function Phase2Tabs() {
  const project = useSearchParams().get("project");
  return <SectionTabs label="Phase 2 sections" tabs={TABS} hrefSuffix={project ? `?project=${project}` : ""} />;
}

/** Admission + server-side phase access; renders the page only when Phase 2 is open. */
export function Phase2Page({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: (data: Phase2Overview) => ReactNode;
}) {
  const overview = usePhase2Overview();
  return (
    <AdmittedOnly>
      <PageHeader title={title} description={description} eyebrow={phaseEyebrow(2, title)} icon={<PhaseIconTile phase={2} />} />
      {overview.isPending ? (
        <LoadingSkeleton variant="page" />
      ) : overview.error ? (
        isApiError(overview.error) && overview.error.code === "phase_not_accessible" ? (
          <SectionCard>
            <div className="flex items-start gap-3">
              <Lock aria-hidden="true" className="mt-0.5 size-5 text-muted-foreground" />
              <div className="space-y-1">
                <p className="font-semibold">Phase 2 is locked</p>
                <p className="text-sm text-muted-foreground">It opens when Phase 1 is completed.</p>
                <Button asChild variant="outline" size="sm" className="mt-2">
                  <Link href="/student/phase-1">Go to Phase 1</Link>
                </Button>
              </div>
            </div>
          </SectionCard>
        ) : (
          <ErrorState error={overview.error} />
        )
      ) : (
        <>
          {overview.data.access_policy === "open" ? (
            <p className="mb-4 flex items-center gap-2 rounded-lg border border-primary/20 bg-surface-tint px-3 py-2 text-xs text-muted-foreground">
              <FlaskConical aria-hidden="true" className="size-3.5 text-primary" /> All phases are open for testing.
            </p>
          ) : null}
          <Phase2Tabs />
          {children(overview.data)}
        </>
      )}
    </AdmittedOnly>
  );
}

const STATE: Record<TaskState, { label: string; icon: typeof Circle; tone: string }> = {
  done: { label: "Done", icon: CheckCircle2, tone: "text-success" },
  done_late: { label: "Ticked late", icon: Clock, tone: "text-warning" },
  missed: { label: "Missed", icon: XCircle, tone: "text-danger" },
  pending: { label: "Not done yet", icon: Circle, tone: "text-muted-foreground" },
};

export function StateBadge({ state }: { state: TaskState }) {
  const s = STATE[state];
  const Icon = s.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap", s.tone)}>
      <Icon aria-hidden="true" className="size-3.5" /> {s.label}
    </span>
  );
}

/** "3 of 4 (75%)", or a plain statement when nothing was expected (never a made-up %). */
export function pctLabel(done: number, expected: number, pct: number | null): string {
  if (!expected || pct === null) return "Nothing expected";
  return `${done} of ${expected} (${Math.round(pct)}%)`;
}

export function Bar({ value, label }: { value: number | null; label: string }) {
  return <ProgressBar value={value} label={label} />;
}

export function ReadOnlyNotice() {
  return (
    <p className="mb-4 flex items-center gap-2 rounded-lg border border-warning/30 bg-warning-bg px-3 py-2 text-sm">
      <AlertTriangle aria-hidden="true" className="size-4 text-warning" />
      You are viewing an archived project. Its tasks, history and evidence are kept read-only.
      <Link href="/student/phase-2" className="ml-auto text-primary underline">
        Back to active project
      </Link>
    </p>
  );
}
