import { Check, Clock, Lock, AlertTriangle, CircleDot, Unlock } from "lucide-react";
import { cn } from "cn";
import { PhaseIconTile } from "@/components/shared/phase-theme";
import { ProgressBar } from "@/components/shared/progress-bar";
import type { PhaseProgress, PhaseStatus } from "@/lib/api/types";
import { humanize } from "@/lib/format";
import { isOpenedEarly } from "@/lib/phase-access";

const ICONS: Record<PhaseStatus, typeof Check> = {
  locked: Lock,
  in_progress: CircleDot,
  pending_review: Clock,
  changes_requested: AlertTriangle,
  completed: Check,
};

const DOT: Record<PhaseStatus, string> = {
  locked: "bg-surface-subtle text-muted-foreground",
  in_progress: "bg-primary text-white",
  pending_review: "bg-amber-soft text-warning",
  changes_requested: "bg-amber-soft text-warning",
  completed: "bg-mint-strong text-white",
};

/** The four-phase journey, driven by `PhaseProgress[]` from the API. */
export function PhaseStepper({ phases, className }: { phases: PhaseProgress[]; className?: string }) {
  const sorted = [...phases].sort((a, b) => a.phase_number - b.phase_number);
  return (
    <ol className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-4", className)} aria-label="Programme phases">
      {sorted.map((phase) => {
        // Opened by the all-phase access policy while still locked in the sequence: shown as open.
        const openedEarly = isOpenedEarly(phase);
        const Icon = openedEarly ? Unlock : (ICONS[phase.status] ?? CircleDot);
        const current = phase.status === "in_progress" || phase.status === "changes_requested";
        const locked = phase.status === "locked" && !openedEarly;
        return (
          <li
            key={phase.phase_number}
            aria-current={current ? "step" : undefined}
            className={cn(
              "flex flex-col gap-3 rounded-2xl border bg-white p-4 shadow-card transition-shadow duration-200 hover:shadow-card-hover",
              current && "border-primary/35 ring-4 ring-primary/8",
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <PhaseIconTile phase={phase.phase_number} className={cn("size-10", locked && "opacity-55")} />
              <span className={cn("flex size-6 items-center justify-center rounded-full", openedEarly ? "bg-primary-soft text-primary" : DOT[phase.status])} aria-hidden="true">
                <Icon className="size-3.5" strokeWidth={2.5} />
              </span>
            </div>
            <div className="min-w-0 space-y-1">
              <p className="text-eyebrow text-text-subtle">Phase {phase.phase_number}</p>
              <p className="text-card-title leading-tight">{phase.name}</p>
              <p className="text-xs font-medium text-muted-foreground">
                {openedEarly ? "Open" : humanize(phase.status)}
                {!locked ? ` · ${Math.round(phase.progress_pct)}%` : ""}
              </p>
            </div>
            {!locked ? (
              <ProgressBar
                value={phase.progress_pct}
                label={`Phase ${phase.phase_number} progress`}
                tone={phase.status === "completed" ? "success" : "primary"}
                size="sm"
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
