"use client";

import { CheckCircle2, Circle } from "lucide-react";
import { cn } from "cn";
import { CompletionCard } from "@/components/phase2/completion";
import { Bar, Phase2Page, ReadOnlyNotice, pctLabel, useSelectedProject } from "@/components/phase2/shared";
import { SectionCard } from "@/components/shared/page-header";
import { EmptyState, LoadingSkeleton } from "@/components/shared/states";
import { EVIDENCE_KIND_LABEL, useProject, type CadenceProgress, type EvidenceKind, type Phase2Overview } from "@/lib/api/phase2";
import { CADENCES, CADENCE_LABEL, PERIOD_NOUN, type Cadence } from "@/lib/periods";

function Trend({ cadence, data }: { cadence: Cadence; data: CadenceProgress }) {
  return (
    <figure>
      <div className="flex h-20 items-stretch gap-1" aria-hidden="true">
        {data.trend.map((p) => (
          <div key={p.period_start} className="flex h-full flex-1 flex-col items-center justify-end" title={`${p.label}: ${pctLabel(p.done, p.expected, p.pct)}`}>
            <div
              className={cn("w-full rounded-t", p.expected ? "bg-primary" : "bg-muted")}
              style={{ height: p.expected ? `${Math.max(p.pct ?? 0, 4)}%` : "4%" }}
            />
          </div>
        ))}
      </div>
      <figcaption className="sr-only">
        {data.trend.map((p) => `${p.label}: ${pctLabel(p.done, p.expected, p.pct)}`).join("; ")}
      </figcaption>
      <p className="mt-1 text-xs text-muted-foreground">
        Last {data.trend.length} {PERIOD_NOUN[cadence]}s (grey: nothing expected)
      </p>
    </figure>
  );
}

function CadenceCard({ cadence, data }: { cadence: Cadence; data: CadenceProgress }) {
  const cur = data.current;
  return (
    <SectionCard title={`${CADENCE_LABEL[cadence]} tasks`} description={`${data.active_tasks} active · ${data.archived_tasks} archived`}>
      <div className="space-y-4">
        <div>
          <p className="text-xs text-muted-foreground">{cur.label}</p>
          <p className="font-heading text-lg font-semibold">{pctLabel(cur.done, cur.expected, cur.pct)}</p>
          <Bar value={cur.pct} label={`${CADENCE_LABEL[cadence]} completion, current period`} />
        </div>
        <Trend cadence={cadence} data={data} />
        <p className="text-sm">
          All time: {pctLabel(data.all_time.done, data.all_time.expected, data.all_time.pct)} ·{" "}
          <span className={data.all_time.missed ? "text-danger" : "text-muted-foreground"}>{data.all_time.missed} missed</span>
        </p>
        {data.tasks.length ? (
          <ul className="space-y-1.5 text-sm">
            {data.tasks.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2">
                <span className={cn("truncate", t.archived && "text-muted-foreground")}>
                  {t.title}
                  {t.archived ? " (archived)" : ""}
                </span>
                <span className="text-xs whitespace-nowrap text-muted-foreground">
                  {t.rate.expected ? `${t.rate.done}/${t.rate.expected} ${PERIOD_NOUN[cadence]}s` : "new"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No {cadence} tasks yet.</p>
        )}
      </div>
    </SectionCard>
  );
}

function Content({ data }: { data: Phase2Overview }) {
  const { projectId, viewingArchived } = useSelectedProject(data);
  const bundle = useProject(projectId);
  if (!projectId)
    return (
      <div className="space-y-5">
        <CompletionCard completion={data.completion} />
        <EmptyState title="Set up your project first" description="Progress is tracked for your industry simulation project." />
      </div>
    );
  if (bundle.isPending || !bundle.data) return <LoadingSkeleton variant="page" />;
  const { progress, milestones, project } = bundle.data;
  const evidence = Object.entries(progress.evidence) as [EvidenceKind, number][];
  return (
    <div className="space-y-5">
      {viewingArchived || project.status === "archived" ? <ReadOnlyNotice /> : null}
      {viewingArchived ? null : <CompletionCard completion={data.completion} />}
      <SectionCard title={project.title} description="Overall project progress is based on your milestones.">
        <p className="mb-2 font-heading text-lg font-semibold">
          {progress.overall.total
            ? `${progress.overall.completed} of ${progress.overall.total} milestones (${Math.round(progress.overall.pct ?? 0)}%)`
            : "No milestones yet. Add them on the Project tab to track overall progress."}
        </p>
        <Bar value={progress.overall.pct} label="Overall project progress" />
        {milestones.length ? (
          <ol className="mt-4 flex flex-wrap gap-2">
            {milestones.map((m) => (
              <li key={m.id} className={cn("flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm", m.completed ? "border-success/30 bg-success-bg" : "bg-white")}>
                {m.completed ? <CheckCircle2 aria-hidden="true" className="size-4 text-success" /> : <Circle aria-hidden="true" className="size-4 text-muted-foreground" />}
                {m.title}
                <span className="sr-only">{m.completed ? "(complete)" : "(not complete)"}</span>
              </li>
            ))}
          </ol>
        ) : null}
      </SectionCard>
      <div className="grid gap-4 lg:grid-cols-3">
        {CADENCES.map((c) => <CadenceCard key={c} cadence={c} data={progress.cadences[c]} />)}
      </div>
      <SectionCard title="Evidence">
        {evidence.length ? (
          <p className="text-sm">{evidence.map(([k, n]) => `${n} ${EVIDENCE_KIND_LABEL[k].toLowerCase()}${n === 1 ? "" : "s"}`).join(" · ")}</p>
        ) : (
          <p className="text-sm text-muted-foreground">No evidence uploaded yet.</p>
        )}
      </SectionCard>
    </div>
  );
}

export default function Phase2ProgressPage() {
  return (
    <Phase2Page title="Progress" description="Your daily, weekly and quarterly task progress, milestones and evidence. Every figure shows what it is based on.">
      {(data) => <Content data={data} />}
    </Phase2Page>
  );
}
