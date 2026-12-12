"use client";

import Link from "next/link";
import { ArrowRight, CheckCircle2, Circle, GraduationCap } from "lucide-react";
import { cn } from "cn";
import { ProgressBar } from "@/components/shared/progress-bar";
import { LatestResult, PdfUploader } from "@/components/phase1/pdf-upload";
import { CopyPrompt, Phase1Tabs, StepCard } from "@/components/phase1/shared";
import { PhaseIconTile, phaseEyebrow } from "@/components/shared/phase-theme";
import { PageHeader, SectionCard } from "@/components/shared/page-header";
import { LoadingSkeleton, QueryView } from "@/components/shared/states";
import { StatusBadge } from "@/components/shared/status-badge";
import { AdmittedOnly } from "@/components/student/gates";
import { Button } from "@/components/ui/button";
import { STATUS_LABEL, usePhase1Overview, type Phase1Overview } from "@/lib/api/phase1";
import { humanize } from "@/lib/format";

function nextHref(data: Phase1Overview): string {
  const step = data.next_action.step;
  if (data.statuses.phase_complete) return "/student/phases/2";
  if (step === 9 && data.selection.ready) return "/student/phase-1/analysis";
  return step ? `#step-${step}` : "/student/phase-1/analysis";
}

/** Separate statuses, so a ticked checkbox is never mistaken for a validated PDF. */
function StatusPanel({ data }: { data: Phase1Overview }) {
  const s = data.statuses;
  const items: { label: string; done: boolean; detail: string }[] = [
    {
      label: "Instruction steps completed",
      done: s.instruction_steps_completed === s.instruction_steps_total,
      detail: `${s.instruction_steps_completed} of ${s.instruction_steps_total} ticked`,
    },
    {
      label: "PDF uploaded",
      done: s.pdf_uploaded,
      detail: s.pdf_uploaded ? `${data.submission.attempts} upload${data.submission.attempts === 1 ? "" : "s"}` : "Not yet",
    },
    {
      label: "PDF validated",
      done: s.pdf_validated,
      detail: s.pdf_validated ? "Passed every check" : STATUS_LABEL[data.submission.status],
    },
    {
      label: "Information extracted and saved",
      done: s.data_saved,
      detail: s.data_saved ? `${data.roles.count} roles · ${data.roles.listings} listings` : "After validation",
    },
    {
      label: "Preferred role and core skills selected",
      done: s.selection_complete,
      detail: s.selection_complete
        ? `${data.preferred_role?.title ?? ""} · ${data.core_skills.length} core skill${data.core_skills.length === 1 ? "" : "s"}`
        : s.data_saved
          ? "Your choice"
          : "After extraction",
    },
  ];
  const done = items.filter((i) => i.done).length;
  const stepsPct = s.instruction_steps_total ? (s.instruction_steps_completed / s.instruction_steps_total) * 100 : 0;
  return (
    <SectionCard
      title="Your Phase 1 status"
      actions={
        <span className="inline-flex items-center rounded-full border border-primary/20 bg-primary-soft/50 px-3 py-1 text-xs font-semibold text-primary tabular-nums">
          {done} of {items.length} checkpoints done
        </span>
      }
    >
      <ProgressBar value={(done / items.length) * 100} label="Phase 1 checkpoints" tone={done === items.length ? "success" : "primary"} className="mb-4" />
      <ol className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
        {items.map((item, i) => (
          <li
            key={item.label}
            className={cn(
              "relative rounded-xl border px-3.5 py-3 transition-colors",
              item.done ? "border-success/30 bg-success-bg" : "bg-white",
            )}
          >
            <span aria-hidden="true" className={`text-eyebrow ${item.done ? "text-success" : "text-text-subtle"}`}>
              Checkpoint {i + 1}
            </span>
            <p className="mt-1 flex items-center gap-1.5 text-sm font-medium">
              {item.done ? (
                <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-success" />
              ) : (
                <Circle aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              )}
              {item.label}
              <span className="sr-only">: {item.done ? "done" : "not done"}</span>
            </p>
            <p className="mt-0.5 pl-5.5 text-xs text-muted-foreground">{item.detail}</p>
            {i === 0 && !item.done ? (
              <ProgressBar value={stepsPct} label="Instruction steps ticked" size="sm" className="mt-2" />
            ) : null}
          </li>
        ))}
      </ol>
    </SectionCard>
  );
}

function Overview({ data }: { data: Phase1Overview }) {
  const current = data.next_action.step;
  const complete = data.statuses.phase_complete;
  return (
    <div className="space-y-6">
      {complete ? (
        <section className="flex flex-col gap-3 rounded-xl border border-success/30 bg-success-bg p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <CheckCircle2 aria-hidden="true" className="mt-0.5 size-6 text-success" />
            <div>
              <p className="font-heading text-lg font-semibold">Phase 1 complete</p>
              <p className="text-sm text-muted-foreground">
                Your PDF passed automated validation, its information is saved, and you chose your preferred role and core
                skills. Phase 2 is now unlocked.
              </p>
            </div>
          </div>
          <Button asChild size="lg">
            <Link href="/student/phases/2">
              Go to Phase 2 <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </section>
      ) : (
        <section className="rounded-xl border border-primary/30 bg-surface-tint p-5">
          <p className="text-xs font-semibold tracking-wide text-primary uppercase">Your next step</p>
          <p className="mt-1 font-heading text-lg font-semibold">
            {current ? `Step ${current}: ` : ""}
            {data.next_action.label}
          </p>
          <Button asChild size="lg" className="mt-4">
            <Link href={nextHref(data)}>
              Continue <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </section>
      )}

      <StatusPanel data={data} />

      <SectionCard
        title="Your academic background"
        description="Taken from your application and used in Master Prompt 1. If something is wrong, ask your admin to correct it."
      >
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          {[
            ["Branch", data.profile.branch],
            ["College", data.profile.college],
            ["Preferred sector", data.profile.sector ? humanize(data.profile.sector) : null],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="font-medium">{value ?? <span className="text-warning">Missing</span>}</dd>
            </div>
          ))}
        </dl>
      </SectionCard>

      <section aria-labelledby="steps-heading" className="space-y-3">
        <h2 id="steps-heading" className="flex items-center gap-2 text-base font-semibold">
          <GraduationCap aria-hidden="true" className="size-5 text-primary" /> The 10 steps
        </h2>
        <ol className="space-y-3">
          {data.steps.map((step) => (
            <StepCard key={step.key} step={step} current={step.number === current} editable={data.editable}>
              {step.prompt ? (
                <CopyPrompt
                  title={`Master Prompt ${step.prompt.number}`}
                  text={step.prompt.text}
                  missing={step.prompt.missing_fields}
                />
              ) : null}
              {step.number === 9 && data.selection.ready ? (
                <Button asChild variant="outline" size="sm" className="max-w-full max-sm:h-auto max-sm:min-h-9 max-sm:whitespace-normal max-sm:py-1.5">
                  <Link href="/student/phase-1/analysis">
                    {data.statuses.selection_complete ? "Review" : "Choose"} preferred role and core skills{" "}
                    <ArrowRight aria-hidden="true" />
                  </Link>
                </Button>
              ) : null}
              {step.number === 10 ? (
                <div className="space-y-4">
                  {data.editable ? <PdfUploader data={data} compact /> : null}
                  {data.submission.latest ? (
                    <LatestResult submission={data.submission.latest} dataSaved={data.statuses.data_saved} />
                  ) : null}
                </div>
              ) : null}
            </StepCard>
          ))}
        </ol>
      </section>
    </div>
  );
}

export default function Phase1Page() {
  const overview = usePhase1Overview();
  return (
    <AdmittedOnly>
      <PageHeader
        eyebrow={phaseEyebrow(1, "Phase 1")}
        icon={<PhaseIconTile phase={1} />}
        title="Phase 1 · Core Skills"
        description="Research real job roles yourself and upload one consolidated PDF. Your roles, listings, skills and tools are read from it automatically."
        meta={overview.data ? <StatusBadge status={overview.data.phase.status} /> : null}
      />
      <Phase1Tabs />
      <QueryView query={overview} loading={<LoadingSkeleton variant="page" />}>
        {(data) => <Overview data={data} />}
      </QueryView>
    </AdmittedOnly>
  );
}
