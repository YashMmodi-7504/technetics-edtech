"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  CircleDot,
  Clock,
  Compass,
  Lock,
  Sparkles,
  Route,
  Target,
  Unlock,
  type LucideIcon,
} from "lucide-react";
import { cn } from "cn";
import { PHASE_THEME, PhaseIconTile } from "@/components/shared/phase-theme";
import { ProgressBar } from "@/components/shared/progress-bar";
import { Button } from "@/components/ui/button";
import type { PhaseProgress, PhaseStatus } from "@/lib/api/types";
import { formatDate } from "@/lib/format";
import { isOpenedEarly } from "@/lib/phase-access";

/**
 * Student journey building blocks for the dashboard. Every number shown comes from the API
 * (phase status and progress_pct are evaluated on the server); nothing is estimated here.
 */

export const PHASE_INFO: Record<number, { href: string; summary: string; nextHint: string }> = {
  1: {
    href: "/student/phase-1",
    summary: "Research 20 job roles, validate your findings and choose your core skills.",
    nextHint: "Follow the 10 steps, upload your consolidated research PDF, then choose your preferred role and core skills.",
  },
  2: {
    href: "/student/phase-2",
    summary: "Run your own industry simulation project with recurring tasks and evidence.",
    nextHint: "Tick your daily, weekly and quarterly tasks, attach evidence to completed tasks, and submit once all eight requirements are met.",
  },
  3: {
    href: "/student/phase-3",
    summary: "Publish SQL, Python and Power BI projects on GitHub and share them.",
    nextHint: "Add all 30 GitHub repository links (10 SQL, 10 Python, 10 Power BI), then submit Phase 3.",
  },
  4: {
    href: "/student/phase-4",
    summary: "Practise explaining your work clearly, calmly and honestly.",
    nextHint: "Work through the six communication modules, then submit Phase 4.",
  },
};

const STATUS: Record<PhaseStatus, { label: string; icon: LucideIcon; badge: string; accent: string }> = {
  completed: { label: "Completed", icon: CheckCircle2, badge: "border-mint-strong/20 bg-mint text-mint-strong", accent: "bg-mint-strong" },
  in_progress: { label: "In progress", icon: CircleDot, badge: "border-primary/20 bg-primary-soft/60 text-primary", accent: "bg-primary" },
  pending_review: { label: "Awaiting review", icon: Clock, badge: "border-warning/25 bg-amber-soft text-warning", accent: "bg-warning" },
  changes_requested: { label: "Changes requested", icon: AlertTriangle, badge: "border-warning/25 bg-amber-soft text-warning", accent: "bg-warning" },
  locked: { label: "Locked", icon: Lock, badge: "border-border-strong bg-surface-subtle text-muted-foreground", accent: "bg-border-strong" },
};

/** A phase still locked in the sequence but opened by the all-phase access policy (never "completed"). */
const OPEN_EARLY = { label: "Open", icon: Unlock, badge: "border-primary/20 bg-primary-soft/60 text-primary", accent: "bg-primary/60" };

export function PhaseStatusBadge({ status, openedEarly = false }: { status: PhaseStatus; openedEarly?: boolean }) {
  const s = openedEarly ? OPEN_EARLY : (STATUS[status] ?? STATUS.locked);
  return (
    <span className={cn("inline-flex h-6 items-center gap-1 rounded-full border px-2.5 text-xs font-semibold whitespace-nowrap", s.badge)}>
      <s.icon aria-hidden="true" className="size-3.5" />
      {s.label}
    </span>
  );
}

/** One phase: status from the server, progress bar when unlocked, and the right action. */
export function PhaseCard({ phase, accessible }: { phase: PhaseProgress; accessible: boolean }) {
  const info = PHASE_INFO[phase.phase_number];
  const theme = PHASE_THEME[phase.phase_number];
  // The server's access policy can open a phase that is still locked in the sequence: show it as
  // open (no lock, no prerequisite warning) while its real status and progress stay unchanged.
  const openedEarly = isOpenedEarly({ status: phase.status, accessible });
  const status = openedEarly ? OPEN_EARLY : (STATUS[phase.status] ?? STATUS.locked);
  const locked = phase.status === "locked" && !openedEarly;
  const current = phase.status === "in_progress" || phase.status === "changes_requested";
  const pct = Math.round(phase.progress_pct);
  return (
    <article
      aria-label={`Phase ${phase.phase_number}: ${phase.name}, ${status.label}`}
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-2xl border bg-white shadow-card transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-card-hover motion-reduce:hover:translate-y-0",
        current && "border-primary/35 ring-4 ring-primary/8",
      )}
    >
      <span aria-hidden="true" className={cn("absolute inset-x-0 top-0 h-1", status.accent)} />
      <div className={cn("flex items-start justify-between gap-3 px-5 pt-6 pb-4", locked ? "bg-surface-subtle/70" : theme?.header)}>
        <PhaseIconTile phase={phase.phase_number} className={cn("size-11 bg-white shadow-card", locked && "opacity-60")} />
        <PhaseStatusBadge status={phase.status} openedEarly={openedEarly} />
      </div>
      <div className="flex flex-1 flex-col px-5 pt-4 pb-5">
        <p className="text-eyebrow text-text-subtle">Phase {String(phase.phase_number).padStart(2, "0")}</p>
        <h3 className="text-card-title mt-1 text-foreground">{phase.name}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{info?.summary}</p>
        <div className="mt-auto pt-5">
          {locked ? (
            <p className="flex items-center gap-1.5 text-xs font-medium text-text-subtle">
              <Lock aria-hidden="true" className="size-3.5" />
              {phase.phase_number > 1 ? `Unlocks when Phase ${phase.phase_number - 1} is completed.` : "Unlocks when your profile is complete."}
            </p>
          ) : (
            <div className="space-y-2">
              <div className="flex items-baseline justify-between text-xs">
                <span className="font-medium text-muted-foreground">Progress</span>
                <span className="font-heading text-sm font-bold tabular-nums text-foreground">{pct}%</span>
              </div>
              <ProgressBar value={pct} label={`Phase ${phase.phase_number} progress`} tone={phase.status === "completed" ? "success" : "primary"} />
            </div>
          )}
          <div className="mt-4">
            {phase.status === "completed" ? (
              <Button asChild variant="outline" size="sm" className="w-full">
                <Link href={info.href}>Review phase</Link>
              </Button>
            ) : current ? (
              <Button asChild size="sm" className="w-full">
                <Link href={info.href}>
                  Continue <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            ) : !locked ? (
              <Button asChild variant="outline" size="sm" className="w-full">
                <Link href={info.href}>Open phase</Link>
              </Button>
            ) : (
              <Button variant="outline" size="sm" className="w-full" disabled>
                <Lock aria-hidden="true" /> Locked
              </Button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

/** The single most important action, using the server's next_action route. */
export function NextStepCard({
  phase,
  label,
  href,
  jobReady,
  phases,
}: {
  phase: PhaseProgress | undefined;
  label: string;
  href: string;
  jobReady: boolean;
  /** All four phases; used once the journey is complete to list the real completion dates. */
  phases?: PhaseProgress[];
}) {
  const info = phase ? PHASE_INFO[phase.phase_number] : undefined;
  return (
    <section
      aria-labelledby="next-step-heading"
      className="relative flex h-full flex-col overflow-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-primary-soft/70 via-sky to-cyan-soft p-6 shadow-card sm:p-7"
    >
      <div aria-hidden="true" className="pointer-events-none absolute -top-16 -right-16 size-48 rounded-full bg-white/50 blur-2xl" />
      <div className="relative mb-6 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1 text-eyebrow text-primary shadow-card">
            <span aria-hidden="true" className="relative flex size-2">
              <span className="absolute inline-flex size-full rounded-full bg-primary/50 motion-safe:animate-ping" />
              <span className="relative inline-flex size-2 rounded-full bg-primary" />
            </span>
            {jobReady ? "Journey complete" : "Your next step"}
          </p>
          <h2 id="next-step-heading" className="mt-4 font-heading text-xl font-bold tracking-tight text-foreground sm:text-[22px]">
            {jobReady ? "Your journey is complete" : label}
          </h2>
          {jobReady ? (
            <p className="text-body mt-2 max-w-xl text-foreground/70">
              All four phases are complete. Your work stays available to read on each phase page and on Progress.
            </p>
          ) : phase && info ? (
            <p className="text-body mt-2 max-w-xl text-foreground/70">
              <span className="font-semibold text-foreground">
                Phase {phase.phase_number} · {phase.name}:
              </span>{" "}
              {info.nextHint}
            </p>
          ) : null}
        </div>
        {phase && !jobReady ? <PhaseIconTile phase={phase.phase_number} className="hidden bg-white shadow-card sm:flex" /> : null}
      </div>
      {phase && !jobReady ? <CurrentPhaseProgress phase={phase} /> : null}
      {jobReady && phases?.length ? <CompletedPhases phases={phases} /> : null}
      <Button asChild size="lg" className="relative mt-auto self-start">
        <Link href={href}>
          {jobReady ? "Open Progress" : "Continue"} <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
    </section>
  );
}

/** The current phase's progress, requirement count and next open requirement, all from the API. */
function CurrentPhaseProgress({ phase }: { phase: PhaseProgress }) {
  const pct = Math.round(phase.progress_pct);
  const met = phase.requirements.filter((r) => r.met).length;
  const total = phase.requirements.length;
  const next = phase.requirements.find((r) => !r.met);
  return (
    <div className="relative mb-6 rounded-xl border border-white/80 bg-white/75 p-4 shadow-card">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-semibold text-foreground">Phase {phase.phase_number} progress</p>
        <p className="font-heading text-lg font-bold tabular-nums text-foreground">{pct}%</p>
      </div>
      <ProgressBar value={pct} label="Current phase progress" className="mt-2" />
      {total ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="tabular-nums">
            {met} of {total} requirements met
          </span>
          {next ? (
            <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-foreground/80">
              <CircleDot aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
              <span className="truncate">Next: {next.title}</span>
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** After Job Ready: each phase with the completion date recorded by the server. */
function CompletedPhases({ phases }: { phases: PhaseProgress[] }) {
  return (
    <ol aria-label="Completed phases" className="relative mb-6 grid gap-2 sm:grid-cols-2">
      {phases.map((p) => (
        <li key={p.phase_number} className="flex items-center gap-3 rounded-xl border border-white/80 bg-white/75 px-3.5 py-3 shadow-card">
          <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-mint text-mint-strong">
            <Check className="size-4" strokeWidth={2.5} />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">
              Phase {p.phase_number} · {p.name}
            </span>
            <span className="block text-xs text-muted-foreground">
              {p.completed_at ? `Completed ${formatDate(p.completed_at)}` : "Completed"}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Circular progress indicator (decorative ring; the value is exposed as a progressbar). */
function ProgressRing({ value, done }: { value: number; done: boolean }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  return (
    <div
      role="progressbar"
      aria-label="Overall journey progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      className="relative size-28 shrink-0"
    >
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="9" className="stroke-sky" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - value / 100)}
          className={cn("transition-[stroke-dashoffset] duration-700 ease-out", done ? "stroke-mint-strong" : "stroke-primary")}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-heading text-2xl font-bold tracking-tight tabular-nums">{value}%</span>
        <span className="text-[11px] font-medium text-muted-foreground">overall</span>
      </div>
    </div>
  );
}

/** Compact four-step track of the journey, from the server's phase statuses. */
function JourneyTrack({ phases }: { phases: PhaseProgress[] }) {
  return (
    <ol aria-label="Your learning journey" className="grid grid-cols-4 gap-2">
      {phases.map((p, i) => {
        const done = p.status === "completed";
        const active = p.status === "in_progress" || p.status === "changes_requested" || p.status === "pending_review";
        return (
          <li key={p.phase_number} className="relative flex flex-col items-center text-center">
            {i > 0 ? (
              <span
                aria-hidden="true"
                className={cn("absolute top-4 right-1/2 h-0.5 w-full -translate-x-4", done || active ? "bg-primary/40" : "bg-border")}
              />
            ) : null}
            <span
              className={cn(
                "relative z-10 flex size-8 items-center justify-center rounded-full border-2 text-xs font-bold",
                done ? "border-mint-strong bg-mint-strong text-white" : active ? "border-primary bg-white text-primary ring-4 ring-primary/15" : "border-border-strong bg-white text-text-subtle",
              )}
            >
              {done ? <Check aria-hidden="true" className="size-4" strokeWidth={3} /> : p.phase_number}
            </span>
            <span className={cn("mt-1.5 text-[11px] leading-tight font-semibold sm:text-xs", active ? "text-primary" : done ? "text-foreground" : "text-text-subtle")}>
              {p.name}
            </span>
            <span className="sr-only">: {STATUS[p.status]?.label ?? p.status}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Welcome area: name, journey status, overall progress and the four-phase track. */
export function JourneyHero({
  firstName,
  phases,
  jobReady,
}: {
  firstName: string;
  phases: PhaseProgress[];
  jobReady: boolean;
}) {
  const completed = phases.filter((p) => p.status === "completed").length;
  const overall = phases.length ? Math.round(phases.reduce((t, p) => t + Math.max(0, Math.min(100, p.progress_pct)), 0) / phases.length) : 0;
  const current = phases.find((p) => p.status === "in_progress" || p.status === "changes_requested" || p.status === "pending_review");
  return (
    <section className="relative animate-fade-up overflow-hidden rounded-3xl border bg-white shadow-card">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-br from-primary-soft/60 via-white to-lavender/80" />
      <div aria-hidden="true" className="pointer-events-none absolute -top-24 -left-20 size-72 rounded-full bg-sky/70 blur-3xl" />
      <div className="relative p-6 sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-3">
            {jobReady ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-mint-strong/20 bg-mint px-3 py-1 text-xs font-semibold text-mint-strong">
                <Award aria-hidden="true" className="size-3.5" /> Job Ready
              </span>
            ) : current ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-white/80 px-3 py-1 text-xs font-semibold text-primary shadow-card">
                <Sparkles aria-hidden="true" className="size-3.5" />
                <span>
                  Phase {current.phase_number} of 4 · {current.name}
                </span>
              </span>
            ) : null}
            <h1 className="text-display text-foreground">Welcome back, {firstName}</h1>
            <p className="text-body max-w-2xl text-foreground/70">
              {jobReady
                ? "You have completed every phase of the programme. Keep using what you built to tell your story with confidence."
                : "Your path to job readiness, one phase at a time. Each step builds real work you can show and explain."}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-5 rounded-2xl border border-white/70 bg-white/80 p-4 shadow-card backdrop-blur-sm sm:p-5">
            <ProgressRing value={overall} done={jobReady} />
            <div className="space-y-1">
              <p className="font-heading text-base font-bold tracking-tight">Overall progress</p>
              <p className="flex items-center gap-1.5 text-sm font-medium text-foreground/80">
                <CheckCircle2 aria-hidden="true" className="size-4 text-mint-strong" />
                {completed} of {phases.length} phases complete
              </p>
              <p className="text-xs text-text-subtle">Average of the four phases&apos; progress</p>
            </div>
          </div>
        </div>
        <div className="mt-7 rounded-2xl border border-white/70 bg-white/70 px-3 py-4 backdrop-blur-sm sm:px-6">
          <p className="text-eyebrow mb-3 text-center text-text-subtle">Your learning journey</p>
          <JourneyTrack phases={phases} />
        </div>
      </div>
    </section>
  );
}

/** Per-phase summary from the server: status, requirements met and the recorded dates. */
export function JourneySummaryCard({ phases }: { phases: PhaseProgress[] }) {
  return (
    <section aria-labelledby="journey-summary-heading" className="flex h-full flex-col rounded-2xl border bg-white p-6 shadow-card">
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-cyan-soft text-cyan-strong">
          <Route className="size-5" />
        </span>
        <div>
          <h2 id="journey-summary-heading" className="text-section-title">
            Journey summary
          </h2>
          <p className="text-sm text-muted-foreground">Requirements met and dates recorded for each phase.</p>
        </div>
      </div>
      <ol className="mt-5 flex-1 divide-y divide-border/70 border-t border-border/70">
        {phases.map((p) => {
          const met = p.requirements.filter((r) => r.met).length;
          const total = p.requirements.length;
          const openedEarly = isOpenedEarly(p);
          const when = p.completed_at
            ? `Completed ${formatDate(p.completed_at)}`
            : p.unlocked_at
              ? `Opened ${formatDate(p.unlocked_at)}`
              : openedEarly
                ? "Open now"
                : "Opens after the previous phase";
          return (
            <li key={p.phase_number} className="flex items-center gap-3 py-3">
              <PhaseIconTile phase={p.phase_number} className={cn("size-9 rounded-xl [&_svg]:size-[18px]", p.status === "locked" && !openedEarly && "opacity-55")} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  Phase {p.phase_number} · {p.name}
                </p>
                <p className="text-xs text-muted-foreground">{when}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <PhaseStatusBadge status={p.status} openedEarly={openedEarly} />
                {total && p.status !== "locked" ? (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {met}/{total} requirements met
                  </span>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function PreferredRoleCard({ role, coreSkills, action }: { role: string | null; coreSkills: string[]; action: ReactNode }) {
  return (
    <section className="flex h-full flex-col rounded-2xl border bg-white p-6 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className="flex size-11 items-center justify-center rounded-2xl bg-primary-soft/70 text-primary">
            <Target className="size-5" />
          </span>
          <div>
            <h2 className="text-section-title">Preferred role</h2>
            <p className="text-sm text-muted-foreground">Chosen from your own Phase 1 research.</p>
          </div>
        </div>
        {action}
      </div>
      {role ? (
        <div className="mt-5 grid gap-4 border-t pt-5 sm:grid-cols-[minmax(0,14rem)_1fr]">
          <div>
            <p className="text-eyebrow text-text-subtle">Role</p>
            <p className="mt-1 font-heading text-lg font-bold tracking-tight">{role}</p>
          </div>
          {coreSkills.length ? (
            <div>
              <p className="text-eyebrow text-text-subtle">Your core skills</p>
              <ul className="mt-2 flex flex-wrap gap-2">
                {coreSkills.map((s) => (
                  <li key={s} className="rounded-full border border-lavender-strong/15 bg-lavender px-3 py-1 text-xs font-semibold text-lavender-strong">
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="mt-5 flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border-strong bg-surface-subtle/50 px-6 py-8 text-center">
          <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-2xl bg-white text-primary shadow-card">
            <Compass className="size-6" />
          </span>
          <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
            You&apos;ll choose your preferred role in Phase 1 after researching 20 roles. Your core skills will appear here.
          </p>
        </div>
      )}
    </section>
  );
}
