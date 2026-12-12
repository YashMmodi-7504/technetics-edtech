"use client";

import { useState, type ReactNode } from "react";
import { toast } from "@/lib/toast";
import { FileCode2, Check, CheckCircle2, Circle, ClipboardCopy, FlaskConical, Lock } from "lucide-react";
import { cn } from "cn";
import { PhaseIconTile, phaseEyebrow } from "@/components/shared/phase-theme";
import { PageHeader, SectionCard } from "@/components/shared/page-header";
import { ErrorState, LoadingSkeleton } from "@/components/shared/states";
import { AdmittedOnly } from "@/components/student/gates";
import { Button } from "@/components/ui/button";
import { isApiError } from "@/lib/api/client";
import { CATEGORY_LABEL, REPO_CATEGORIES, usePhase3Overview, type Phase3Overview } from "@/lib/api/phase3";
import { SectionTabs } from "@/components/shared/section-tabs";

const TABS = [
  { href: "/student/phase-3", label: "1 · Instructions" },
  { href: "/student/phase-3/links", label: "2 · GitHub links" },
];

export function Phase3Tabs() {
  return <SectionTabs label="Phase 3 sections" tabs={TABS} />;
}

/** Admission + server-side phase access; renders the page only when Phase 3 is reachable. */
export function Phase3Page({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: (data: Phase3Overview) => ReactNode;
}) {
  const overview = usePhase3Overview();
  return (
    <AdmittedOnly>
      <PageHeader title={title} description={description} eyebrow={phaseEyebrow(3, title)} icon={<PhaseIconTile phase={3} />} />
      {overview.isPending ? (
        <LoadingSkeleton variant="page" />
      ) : overview.error ? (
        isApiError(overview.error) && overview.error.code === "phase_not_accessible" ? (
          <SectionCard>
            <div className="flex items-start gap-3">
              <Lock aria-hidden="true" className="mt-0.5 size-5 text-muted-foreground" />
              <div>
                <p className="font-semibold">Phase 3 is locked</p>
                <p className="text-sm text-muted-foreground">It opens when Phase 2 is completed.</p>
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
          <Phase3Tabs />
          <StatusPanel data={overview.data} />
          {children(overview.data)}
        </>
      )}
    </AdmittedOnly>
  );
}

/** Access and completion are shown separately: an open phase is not a completable phase. */
export function StatusPanel({ data }: { data: Phase3Overview }) {
  const s = data.statuses;
  const items: { label: string; done: boolean; detail: string }[] = [
    {
      label: "Instruction steps (optional)",
      done: s.instruction_steps_completed === s.instruction_steps_total,
      detail: `${s.instruction_steps_completed} of ${s.instruction_steps_total} ticked`,
    },
    ...REPO_CATEGORIES.map((c) => ({
      label: `${CATEGORY_LABEL[c]} links`,
      done: s.links[c].valid === s.links[c].total,
      detail: `${s.links[c].valid} of ${s.links[c].total} valid`,
    })),
    { label: "All 30 links validated", done: s.all_links_valid, detail: `${s.links_valid} of ${s.links_total}` },
    {
      label: "Phase 3 complete",
      done: s.phase_complete,
      detail: s.phase_complete
        ? "Completed"
        : data.phase.eligible_for_completion
          ? "Submit when all 30 are valid"
          : "Not unlocked in the sequence yet",
    },
  ];
  return (
    <SectionCard title="Your Phase 3 status" className="mb-5">
      <ol className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {items.map((item) => (
          <li key={item.label} className={cn("rounded-lg border px-3 py-2.5", item.done ? "border-success/30 bg-success-bg" : "bg-white")}>
            <p className="flex items-center gap-1.5 text-sm font-medium">
              {item.done ? (
                <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-success" />
              ) : (
                <Circle aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              )}
              {item.label}
              <span className="sr-only">: {item.done ? "done" : "not done"}</span>
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">{item.detail}</p>
          </li>
        ))}
      </ol>
    </SectionCard>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** A copyable template (GitHub profile README, project README, LinkedIn post). */
export function CopyTemplate({ title, text }: { title: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="overflow-hidden rounded-2xl border border-lavender-strong/20 bg-lavender/50">
      <div className="flex items-center justify-between gap-3 border-b border-lavender-strong/15 bg-lavender px-4 py-2.5">
        <p className="flex items-center gap-2 font-heading text-sm font-semibold text-lavender-strong">
          <span aria-hidden="true" className="flex size-6 items-center justify-center rounded-lg bg-white text-lavender-strong shadow-card">
            <FileCode2 className="size-3.5" />
          </span>
          {title}
        </p>
        <Button
          size="sm"
          variant={copied ? "secondary" : "default"}
          onClick={async () => {
            if (await copyText(text)) {
              setCopied(true);
              toast.success(`${title} copied. Replace the <placeholders> with your own details.`);
              window.setTimeout(() => setCopied(false), 2500);
            } else {
              toast.error("Copy failed. Select the text and copy it manually.");
            }
          }}
        >
          {copied ? <Check aria-hidden="true" /> : <ClipboardCopy aria-hidden="true" />}
          {copied ? "Copied" : "Copy template"}
        </Button>
      </div>
      <pre className="max-h-72 overflow-auto px-4 py-3.5 font-mono text-[12.5px] leading-6 whitespace-pre-wrap text-foreground/85">{text}</pre>
    </div>
  );
}
