"use client";

/**
 * Shared building blocks for Phase 4B · Interview Preparation (five steps).
 *
 * API use: GET /student/phase-4 (by `Phase4Page`), PUT/DELETE /student/phase-4/interview-prep/job
 * (Step 1 only), and the existing read-only Phase 1 overview for the preferred role and core skills (Step 1).
 * Nothing else is saved or sent: no questions, no answers, nothing to any AI tool.
 */

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronRight, ClipboardCopy, ShieldAlert, Star, TriangleAlert } from "lucide-react";
import { cn } from "cn";
import { Phase4Page } from "@/components/phase4/shared";
import { SectionCard } from "@/components/shared/page-header";
import { SectionTabs } from "@/components/shared/section-tabs";
import { LoadingSkeleton } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { usePhase1Overview } from "@/lib/api/phase1";
import type { InterviewJob, Phase4Overview } from "@/lib/api/phase4";
import { toast } from "@/lib/toast";
import { IP_BASE, IP_STEPS, PHASE1_LINKS, PHASE4A_LINKS, PHASE4_OVERVIEW, ipStep, type IpStepKey } from "./content";

/** Full-width call to action whose label may wrap on narrow screens. */
export const WRAPPING_CTA = "h-auto min-h-11 w-full whitespace-normal py-2 text-center leading-snug";

/** Phase 4 › Interview Preparation › current page. */
export function Breadcrumbs({ current }: { current: string | null }) {
  const items = [
    { href: PHASE4_OVERVIEW, label: "Phase 4" },
    { href: IP_BASE, label: "Interview Preparation" },
  ];
  return (
    <nav aria-label="Breadcrumb" className="mb-3">
      <ol className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
        {items.map((it, i) => {
          const last = current === null && i === items.length - 1;
          return (
            <li key={it.href} className="flex items-center gap-1">
              {i > 0 ? <ChevronRight aria-hidden="true" className="size-3.5" /> : null}
              {last ? (
                <span aria-current="page" className="font-medium text-foreground">
                  {it.label}
                </span>
              ) : (
                <Link href={it.href} className="rounded-sm font-medium text-primary underline-offset-2 hover:underline">
                  {it.label}
                </Link>
              )}
            </li>
          );
        })}
        {current ? (
          <li className="flex min-w-0 items-center gap-1">
            <ChevronRight aria-hidden="true" className="size-3.5" />
            <span aria-current="page" className="font-medium text-foreground">
              {current}
            </span>
          </li>
        ) : null}
      </ol>
    </nav>
  );
}

/** Step navigation. Only Step 1 can be saved, so it is the only step that can show a tick. */
export function InterviewPrepSteps({ data }: { data: Phase4Overview }) {
  return (
    <SectionTabs
      label="Interview Preparation steps"
      tabs={[
        { href: IP_BASE, label: "Overview" },
        ...IP_STEPS.map((s) => ({
          href: s.href,
          label: `${s.number} · ${s.short}`,
          marker: s.key === "job" && data.interview_job ? <CheckCircle2 aria-label="saved" className="size-3.5" /> : undefined,
        })),
      ]}
    />
  );
}

/** Page frame: the Phase 4 gate and tabs, breadcrumbs and the five-step navigation. */
export function InterviewPrepPage({
  title,
  description,
  crumb = title,
  children,
}: {
  title: string;
  description: string;
  /** Last breadcrumb; `null` on the overview. */
  crumb?: string | null;
  children: (data: Phase4Overview) => ReactNode;
}) {
  return (
    <Phase4Page title={title} description={description}>
      {(data) => (
        <>
          <Breadcrumbs current={crumb} />
          <InterviewPrepSteps data={data} />
          {children(data)}
        </>
      )}
    </Phase4Page>
  );
}

/** Top of every step page: "Step N of 5", the title and a one-line summary. */
export function StepHeader({ step: key, children }: { step: IpStepKey; children?: ReactNode }) {
  const step = ipStep(key);
  return (
    <section aria-labelledby={`${key}-title`} className="mb-6 rounded-2xl border border-primary/15 bg-gradient-to-br from-surface-tint via-white to-white px-5 py-5 shadow-card sm:px-6">
      <p className="text-eyebrow text-primary">
        Step {step.number} of {IP_STEPS.length}
      </p>
      <h2 id={`${key}-title`} className="text-section-title mt-1 text-foreground">
        {step.title}
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.summary}</p>
      {children}
    </section>
  );
}

/** Previous / next within Interview Preparation, plus ways back to the rest of the portal. */
export function StepFooter({ step: key }: { step: IpStepKey }) {
  const i = IP_STEPS.findIndex((s) => s.key === key);
  const prev = i > 0 ? IP_STEPS[i - 1] : null;
  const next = i < IP_STEPS.length - 1 ? IP_STEPS[i + 1] : null;
  const card = "group flex min-w-0 flex-1 flex-col gap-0.5 rounded-2xl border bg-white px-5 py-4 shadow-card transition-[border-color,box-shadow] duration-150 hover:border-primary/35";
  return (
    <>
      <nav aria-label="Step navigation" className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link href={prev ? prev.href : IP_BASE} className={card}>
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <ArrowLeft aria-hidden="true" className="size-3.5" /> {prev ? "Previous step" : "Back to"}
          </span>
          <span className="font-semibold text-foreground">{prev ? `${prev.number} · ${prev.title}` : "Interview Preparation overview"}</span>
        </Link>
        <Link href={next ? next.href : IP_BASE} className={cn(card, "sm:text-right")}>
          <span className="flex items-center gap-1 text-xs text-muted-foreground sm:justify-end">
            {next ? "Next step" : "Back to"} <ArrowRight aria-hidden="true" className="size-3.5" />
          </span>
          <span className="font-semibold text-foreground">{next ? `${next.number} · ${next.title}` : "Interview Preparation overview"}</span>
        </Link>
      </nav>
      <JourneyLinks />
    </>
  );
}

/** Ways out of any step, so a student is never stuck. */
export function JourneyLinks() {
  const links = [
    { href: IP_BASE, label: "Interview Preparation overview" },
    { href: PHASE4_OVERVIEW, label: "Phase 4 overview" },
    { href: PHASE4A_LINKS.communication, label: "Section A · Communication Excellence" },
    { href: PHASE1_LINKS.overview, label: "Phase 1 · Core Skills" },
  ];
  return (
    <nav aria-label="More places to go" className="mt-4 rounded-2xl border bg-white px-5 py-3">
      <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        {links.map((l) => (
          <li key={l.href}>
            <Link href={l.href} className="font-medium text-primary underline-offset-2 hover:underline">
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** A titled block of a step page. */
export function Block({ id, title, description, children }: { id: string; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-24 space-y-4">
      <div>
        <h2 id={`${id}-heading`} className="font-heading text-xl font-semibold">
          {title}
        </h2>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** A numbered list of plain instructions. */
export function NumberedList({ items, label }: { items: readonly ReactNode[]; label: string }) {
  return (
    <ol aria-label={label} className="space-y-2">
      {items.map((item, i) => (
        <li key={i} className="flex items-start gap-3 rounded-xl border bg-white px-4 py-3 text-sm">
          <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-bold text-primary">
            {i + 1}
          </span>
          <span className="min-w-0 pt-0.5">{item}</span>
        </li>
      ))}
    </ol>
  );
}

/** An informational note. */
export function Note({ tone = "info", children }: { tone?: "info" | "warning"; children: ReactNode }) {
  const Icon = tone === "warning" ? TriangleAlert : ShieldAlert;
  return (
    <div className={cn("flex items-start gap-2 rounded-lg border px-3 py-2 text-sm", tone === "warning" ? "border-warning/30 bg-warning-bg" : "border-primary/20 bg-surface-tint")}>
      <Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", tone === "warning" ? "text-warning" : "text-primary")} />
      <div className="min-w-0">{children}</div>
    </div>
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

/** Copies text to the clipboard. Nothing is saved or sent. */
export function CopyButton({ text, label, copiedMessage, className }: { text: string; label: string; copiedMessage: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      size="lg"
      className={className}
      variant={copied ? "secondary" : "default"}
      onClick={async () => {
        if (await copyText(text)) {
          setCopied(true);
          toast.success(copiedMessage);
          window.setTimeout(() => setCopied(false), 2500);
        } else {
          toast.error("Copy failed. Select the text and copy it manually (Ctrl+C or ⌘C).");
        }
      }}
    >
      {copied ? <Check aria-hidden="true" /> : <ClipboardCopy aria-hidden="true" />}
      {copied ? "Copied" : label}
    </Button>
  );
}

/** The saved Step 1 job in one line, or a prompt to save it. */
export function JobSummary({ job }: { job: InterviewJob | null }) {
  const step1 = ipStep("job");
  if (!job) {
    return (
      <div role="status" className="flex flex-col gap-3 rounded-2xl border border-dashed border-border-strong bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          No job saved yet. The Master Prompt works best with your target role, so save it in Step 1 first.
        </p>
        <Button asChild variant="outline" className={cn(WRAPPING_CTA, "shrink-0 sm:w-auto")}>
          <Link href={step1.href}>
            Go to Step 1 <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-success/30 bg-success-bg px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="flex items-start gap-2 text-sm">
        <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
        <span>
          Your job: <strong className="break-words">{job.role}</strong>
          {job.company ? <span className="break-words"> at {job.company}</span> : null}
        </span>
      </p>
      <Link href={step1.href} className="shrink-0 text-sm font-medium text-primary underline underline-offset-2">
        Edit in Step 1
      </Link>
    </div>
  );
}

/** Preferred role and core skills from the student's validated Phase 1 research (read-only). */
export function Phase1Snapshot() {
  const p1 = usePhase1Overview();
  if (p1.isPending) return <LoadingSkeleton label="Loading your Phase 1 research" />;
  if (p1.error || !p1.data) {
    return (
      <Note>
        Your Phase 1 research could not be loaded right now. You can still open it directly:{" "}
        <Link href={PHASE1_LINKS.listings} className="font-medium text-primary underline underline-offset-2">
          Phase 1 · Extracted data
        </Link>
        .
      </Note>
    );
  }
  const d = p1.data;
  if (!d.statuses.data_saved) return null;
  return (
    <SectionCard title="From your Phase 1 research">
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="text-eyebrow text-text-subtle">Preferred role</dt>
          <dd className="mt-1 flex items-center gap-1.5 font-medium">
            {d.preferred_role ? (
              <>
                <Star aria-hidden="true" className="size-4 shrink-0 fill-warning text-warning" /> {d.preferred_role.title}
              </>
            ) : (
              <span className="text-muted-foreground">Not chosen yet</span>
            )}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-eyebrow text-text-subtle">Core skills</dt>
          <dd className="mt-1">
            {d.core_skills.length ? (
              <ul className="flex flex-wrap gap-1.5" aria-label="Your core skills">
                {d.core_skills.map((s) => (
                  <li key={s} className="rounded-full border border-primary/30 bg-primary-soft/60 px-2.5 py-0.5 text-[13px] font-medium text-primary">
                    {s}
                  </li>
                ))}
              </ul>
            ) : (
              <span className="text-sm text-muted-foreground">Not chosen yet</span>
            )}
          </dd>
        </div>
      </dl>
    </SectionCard>
  );
}
