"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { AlertTriangle, ArrowRight, FileStack, Flag, Lightbulb } from "lucide-react";
import { Bar, Phase2Page, pctLabel } from "@/components/phase2/shared";
import { SectionCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import type { Phase2Overview } from "@/lib/api/phase2";
import { CADENCES, CADENCE_LABEL } from "@/lib/periods";

const EXAMPLE = ["Dataset", "SQL", "Python", "Excel or R", "Power BI dashboard", "Final PDF report"];

function NoProject({ data }: { data: Phase2Overview }) {
  const s = data.suggestions;
  return (
    <div className="space-y-5">
      <SectionCard
        title="Set up your industry simulation project"
        description="You choose the project. Pick something real you would do in the job you are preparing for."
      >
        {s.preferred_role ? (
          <dl className="mb-4 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">Suggested from Phase 1 · preferred role</dt>
              <dd className="font-medium">{s.preferred_role.title}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Core skills</dt>
              <dd className="font-medium">{s.core_skills.length ? s.core_skills.join(" · ") : "—"}</dd>
            </div>
          </dl>
        ) : (
          <p className="mb-4 text-sm text-muted-foreground">
            Your Phase 1 preferred role isn&apos;t saved yet. You can enter the role you are preparing for yourself.
          </p>
        )}
        <p className="mb-4 text-xs text-muted-foreground">
          These are only suggestions. You can choose a different role, skills and tools.
        </p>
        <Button asChild size="lg">
          <Link href="/student/phase-2/project">
            Set up my project <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </SectionCard>
      <SectionCard title="Example only: how a Data Analyst project might go">
        <ol className="flex flex-wrap items-center gap-2 text-sm">
          {EXAMPLE.map((step, i) => (
            <li key={step} className="flex items-center gap-2">
              <span className="rounded-full border bg-surface-tint px-3 py-1">{step}</span>
              {i < EXAMPLE.length - 1 ? <ArrowRight aria-hidden="true" className="size-3.5 text-muted-foreground" /> : null}
            </li>
          ))}
        </ol>
        <p className="mt-3 flex items-start gap-2 text-sm text-muted-foreground">
          <Lightbulb aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
          Your role, steps and tools may be completely different. You plan your own milestones and your own daily, weekly
          and quarterly tasks.
        </p>
      </SectionCard>
    </div>
  );
}

const METRIC_TONE = {
  amber: "bg-amber-soft text-warning",
  lavender: "bg-lavender text-lavender-strong",
  cyan: "bg-cyan-soft text-cyan-strong",
} as const;

/** One headline figure from the project's progress, with its follow-up action. */
function MetricCard({
  icon,
  tone,
  label,
  value,
  detail,
  href,
  action,
}: {
  icon: ReactNode;
  tone: keyof typeof METRIC_TONE;
  label: string;
  value: ReactNode;
  detail: string;
  href: string;
  action: string;
}) {
  return (
    <section className="flex flex-col rounded-2xl border bg-white p-5 shadow-card transition-shadow duration-200 hover:shadow-card-hover">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className={`flex size-10 items-center justify-center rounded-xl ${METRIC_TONE[tone]}`}>
          {icon}
        </span>
        <h2 className="text-card-title">{label}</h2>
      </div>
      <p className="mt-4 font-heading text-3xl font-bold tracking-tight tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
      <Button asChild variant="ghost" size="sm" className="mt-4 -ml-3 w-fit text-primary">
        <Link href={href}>
          {action} <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
    </section>
  );
}

function Active({ data }: { data: Phase2Overview }) {
  const bundle = data.active!;
  const p = bundle.project;
  const prog = bundle.progress;
  const evidence = Object.values(prog.evidence).reduce((a, b) => a + (b ?? 0), 0);
  return (
    <div className="space-y-5">
      <SectionCard title={p.title} description={`${p.target_role}${p.industry ? ` · ${p.industry}` : ""}`}>
        <div className="grid gap-3 sm:grid-cols-3">
          {CADENCES.map((c) => {
            const cur = prog.cadences[c].current;
            return (
              <div key={c} className="rounded-2xl border bg-white p-5 shadow-card transition-shadow duration-200 hover:shadow-card-hover">
                <p className="text-eyebrow text-primary">
                  {c === "daily" ? "Today" : c === "weekly" ? "This week" : cur.label.split(" (")[0]}
                </p>
                <p className="mt-1.5 font-heading text-xl font-bold tracking-tight">{pctLabel(cur.done, cur.expected, cur.pct)}</p>
                <div className="mt-2">
                  <Bar value={cur.pct} label={`${CADENCE_LABEL[c]} tasks this period`} />
                </div>
                <Button asChild variant="outline" size="sm" className="mt-3">
                  <Link href={`/student/phase-2/tasks?cadence=${c}`}>
                    Open {CADENCE_LABEL[c].toLowerCase()} <ArrowRight aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            );
          })}
        </div>
      </SectionCard>
      <div className="grid gap-4 sm:grid-cols-3">
        <MetricCard
          icon={<AlertTriangle className="size-5" />}
          tone="amber"
          label="Missed tasks"
          value={CADENCES.reduce((n, c) => n + prog.cadences[c].all_time.missed, 0)}
          detail={CADENCES.map((c) => `${prog.cadences[c].all_time.missed} ${c}`).join(" · ")}
          href="/student/phase-2/tasks?view=history"
          action="Review history"
        />
        <MetricCard
          icon={<Flag className="size-5" />}
          tone="lavender"
          label="Milestones"
          value={
            <>
              {prog.milestones.completed}
              <span className="text-base font-semibold text-muted-foreground"> / {prog.milestones.total}</span>
            </>
          }
          detail="Completed of your planned steps"
          href="/student/phase-2/project"
          action="Manage milestones"
        />
        <MetricCard
          icon={<FileStack className="size-5" />}
          tone="cyan"
          label="Evidence"
          value={evidence}
          detail="Files attached to this project"
          href="/student/phase-2/evidence"
          action="Upload evidence"
        />
      </div>
      {data.archived_projects ? (
        <p className="text-sm text-muted-foreground">
          {data.archived_projects} archived project{data.archived_projects === 1 ? "" : "s"} ·{" "}
          <Link href="/student/phase-2/project#past" className="text-primary underline">
            view
          </Link>
        </p>
      ) : null}
    </div>
  );
}

export default function Phase2OverviewPage() {
  return (
    <Phase2Page
      title="Phase 2 · Process Management"
      description="Your own industry simulation project: plan it, work through it with real tools, track your daily, weekly and quarterly tasks, and keep evidence."
    >
      {(data) => (data.active ? <Active data={data} /> : <NoProject data={data} />)}
    </Phase2Page>
  );
}
