"use client";

/**
 * Shared building blocks for Phase 4B · Interview Preparation (behind the release guard; see
 * `@/lib/interview-prep-guard`). Reuses the Phase 4 page frame and the 4A visual language without
 * changing any Phase 4A component.
 *
 * Nothing here writes to the API. The only API calls are existing reads: GET /student/phase-4 (by
 * `Phase4Page`) and, on some steps, GET /student/phase-1, /student/phase-1/roles and
 * /student/phase-1/roles/{id}/listings. The student's work is kept in the in-memory session (`./session`).
 */

import Link from "next/link";
import { useId, useState, type ReactNode, type RefObject } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardCopy,
  FlaskConical,
  Hourglass,
  Lightbulb,
  ListChecks,
  RotateCcw,
  ShieldAlert,
  Star,
  Target,
  TriangleAlert,
} from "lucide-react";
import { cn } from "cn";
import { CopyPrompt } from "@/components/phase1/shared";
import { Phase4Page } from "@/components/phase4/shared";
import { SectionCard } from "@/components/shared/page-header";
import { SectionTabs } from "@/components/shared/section-tabs";
import { ErrorState, LoadingSkeleton } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { usePhase1Overview, usePhase1Roles, useRoleListings, type RoleListing } from "@/lib/api/phase1";
import type { Phase4Overview } from "@/lib/api/phase4";
import { toast } from "@/lib/toast";
import {
  AI_PRIVACY,
  CENTRAL_RULE,
  FIELD_LIMITS,
  INTERVIEW_MASTER_PROMPT,
  IP_BASE,
  IP_STEPS,
  PHASE1_LINKS,
  PHASE4A_LINKS,
  PHASE4_OVERVIEW,
  PREPARED_TARGET,
  PREVIEW_NOTICE,
  PREVIEW_NOTICE_SHORT,
  PROMPT_PENDING,
  QUESTION_STATUSES,
  SESSION_NOTICE,
  ipStep,
  type IpStepKey,
  type StatusKey,
} from "./content";
import { progressOf, useInterviewPrepSession, type Progress, type SessionState } from "./session";

/** Full-width call to action whose label may wrap on narrow screens (same rule as the 4A landing, H-1). */
export const WRAPPING_CTA = "h-auto min-h-11 w-full whitespace-normal py-2 text-center leading-snug";

const SHORT_LABEL: Record<IpStepKey, string> = {
  target: "Target job",
  companies: "Companies",
  ai_tool: "AI tool",
  questions: "100 questions",
  prepare: "Your answers",
  progress: "Progress",
  apply: "Apply",
};

export type StepState = "not_started" | "in_progress" | "complete";

/**
 * Where the student is in the journey (this tab only). Steps 2, 5 and 7 are guidance and have no state
 * (UX §3.0). Step 6 is complete at 80 of 100 Prepared.
 */
export function journeyState(s: SessionState): Partial<Record<IpStepKey, StepState>> {
  const p = progressOf(s.questions);
  return {
    target: s.target ? "complete" : "not_started",
    ai_tool: s.tool ? "complete" : "not_started",
    questions: s.questions ? "complete" : "not_started",
    progress: !s.questions || p.prepared + p.inProgress === 0 ? "not_started" : p.met ? "complete" : "in_progress",
  };
}

/**
 * The preview disclosure on every Interview Preparation page. From 640 px it is shown in full; on phones
 * (UX-M6) one line carries the key facts and the full text is under "More about this preview".
 */
export function PreviewNotice() {
  return (
    <div role="note" className="mb-4 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-bg px-3 py-2 text-sm text-foreground">
      <FlaskConical aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
      <p className="hidden sm:block">
        {PREVIEW_NOTICE} <span className="font-medium">{SESSION_NOTICE}</span>
      </p>
      <div className="min-w-0 sm:hidden">
        <p className="font-medium">{PREVIEW_NOTICE_SHORT}</p>
        <details className="mt-1">
          <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1 font-medium text-primary underline underline-offset-2">
            More about this preview
          </summary>
          <p className="mt-1">
            {PREVIEW_NOTICE} {SESSION_NOTICE}
          </p>
        </details>
      </div>
    </div>
  );
}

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

/** Step navigation inside Interview Preparation; complete steps get a tick. */
export function InterviewPrepSteps() {
  const { state } = useInterviewPrepSession();
  const js = journeyState(state);
  return (
    <SectionTabs
      label="Interview Preparation steps"
      tabs={[
        { href: IP_BASE, label: "Overview" },
        ...IP_STEPS.map((s) => ({
          href: s.href,
          label: `${s.number} · ${SHORT_LABEL[s.key]}`,
          marker: js[s.key] === "complete" ? <CheckCircle2 aria-label="complete" className="size-3.5" /> : undefined,
        })),
      ]}
    />
  );
}

/**
 * Page frame: the existing Phase 4 gate (admission, phase access, read-only banner, Section B tab), the
 * preview notice, breadcrumbs and the Interview Preparation step navigation.
 */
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
          <PreviewNotice />
          <Breadcrumbs current={crumb} />
          <InterviewPrepSteps />
          {children(data)}
        </>
      )}
    </Phase4Page>
  );
}

/** Top of every step page: what you'll do, why it matters, and when the step is complete. */
export function StepIntro({ step: key }: { step: IpStepKey }) {
  const step = ipStep(key);
  const { state } = useInterviewPrepSession();
  const st = journeyState(state)[key];
  const columns = [
    { icon: BookOpen, title: "What you'll do", items: step.what },
    { icon: Lightbulb, title: "Why it matters", text: step.why },
    { icon: Target, title: "When this step is complete", items: step.done },
  ];
  return (
    <section id="about" aria-labelledby={`${key}-intro`} className="mb-6 scroll-mt-24 overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-surface-tint via-white to-white shadow-card">
      <div className="flex flex-col gap-2 border-b border-primary/10 px-5 py-5 sm:flex-row sm:items-start sm:justify-between sm:px-6">
        <div className="min-w-0">
          <p className="text-eyebrow text-primary">
            Step {step.number} of {IP_STEPS.length} · Interview Preparation
          </p>
          <h2 id={`${key}-intro`} className="text-section-title mt-1 text-foreground">
            {step.summary}
          </h2>
        </div>
        {st ? <StepBadge state={st} /> : null}
      </div>
      <div className="grid grid-cols-1 gap-5 px-5 py-5 sm:px-6 md:grid-cols-3">
        {columns.map((c) => (
          <div key={c.title} className="min-w-0">
            <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
              <c.icon aria-hidden="true" className="size-4 text-primary" /> {c.title}
            </h3>
            {c.items ? (
              <ul className="space-y-1.5 text-sm text-muted-foreground">
                {c.items.map((l) => (
                  <li key={l} className="flex gap-2">
                    <ListChecks aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-primary/70" />
                    {l}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm leading-relaxed text-muted-foreground">{c.text}</p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

const STEP_BADGE: Record<StepState, { label: string; cls: string }> = {
  not_started: { label: "Not started", cls: "border-border bg-white text-muted-foreground" },
  in_progress: { label: "In progress", cls: "border-primary/25 bg-primary-soft text-primary" },
  complete: { label: "Complete", cls: "border-success/30 bg-success-bg text-success" },
};

/** Interview Preparation's own step badge (the 4A `StepStateBadge` is unchanged). */
export function StepBadge({ state }: { state: StepState }) {
  const b = STEP_BADGE[state];
  return <span className={cn("inline-flex w-fit shrink-0 items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold", b.cls)}>{b.label}</span>;
}

export interface PageSection {
  id: string;
  label: string;
}

/** The step hero is the first entry of every "On this page" panel. */
export const ABOUT_SECTION: PageSection = { id: "about", label: "About this step" };

/**
 * Step page layout (UX §4, UX-M7): from 1280 px wide, the step content sits beside a sticky "On this
 * page" panel that links to the page's own sections. Below 1280 px the panel is not shown and the page
 * is a single column, as before.
 */
export function StepLayout({ sections, children }: { sections: PageSection[]; children: ReactNode }) {
  return (
    <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_13rem] xl:items-start xl:gap-8">
      <div className="min-w-0">{children}</div>
      <aside className="hidden xl:sticky xl:top-24 xl:block">
        <nav aria-label="On this page" className="rounded-2xl border bg-white p-4 shadow-card">
          <p className="text-eyebrow text-text-subtle">On this page</p>
          <ul className="mt-2 space-y-0.5 text-sm">
            {sections.map((s) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="block rounded-lg px-2 py-1.5 font-medium text-muted-foreground transition-colors hover:bg-surface-tint hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </aside>
    </div>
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

/** The central rule: exactly 100 questions, and nothing else. */
export function CentralRule({ compact = false }: { compact?: boolean }) {
  return (
    <section aria-labelledby="central-rule" className="rounded-2xl border-2 border-primary/30 bg-white p-5 shadow-card sm:p-6">
      <p className="text-eyebrow text-primary">The central rule</p>
      <h2 id="central-rule" className="font-heading mt-1 scroll-mt-28 text-xl font-semibold text-foreground sm:text-2xl">
        {CENTRAL_RULE.title}
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{CENTRAL_RULE.body}</p>
      {compact ? null : (
        <>
          <h3 className="mt-4 text-sm font-semibold">The AI tool must not give you:</h3>
          <ul className="mt-2 flex flex-wrap gap-2" aria-label="Not allowed in the AI tool's reply">
            {CENTRAL_RULE.mustNot.map((m) => (
              <li key={m} className="inline-flex items-center gap-1.5 rounded-full border border-destructive/25 bg-destructive/5 px-3 py-1 text-[13px] font-medium text-foreground">
                <Ban aria-hidden="true" className="size-3.5 text-destructive" /> {m}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** An informational note. */
export function Note({ tone = "info", children }: { tone?: "info" | "warning"; children: ReactNode }) {
  const Icon = tone === "warning" ? TriangleAlert : ShieldAlert;
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm",
        tone === "warning" ? "border-warning/30 bg-warning-bg" : "border-primary/20 bg-surface-tint",
      )}
    >
      <Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", tone === "warning" ? "text-warning" : "text-primary")} />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A guided empty state pointing back to the step that is needed first (UX §2: never a dead end). */
export function NeedsStep({ step: key, title, children }: { step: IpStepKey; title: string; children: ReactNode }) {
  const s = ipStep(key);
  return (
    <div role="status" className="flex flex-col gap-3 rounded-2xl border border-dashed border-border-strong bg-white px-5 py-6 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <p className="font-semibold">{title}</p>
        <p className="text-sm text-muted-foreground">{children}</p>
      </div>
      <Button asChild variant="outline" className={cn(WRAPPING_CTA, "shrink-0 sm:w-auto")}>
        <Link href={s.href}>
          Go to Step {s.number} · {s.title} <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
    </div>
  );
}

/**
 * The Technetics Master Prompt. Until Technetics approves it (T-2) this shows an honest "being
 * finalised" state with no Copy button. When `INTERVIEW_MASTER_PROMPT` is set, the existing Phase 1
 * `CopyPrompt` shows it with a Copy button; the page needs no redesign.
 */
export function MasterPromptSlot({ prompt = INTERVIEW_MASTER_PROMPT }: { prompt?: { version: string; text: string } | null }) {
  if (!prompt) {
    return (
      <div role="status" className="flex items-start gap-3 rounded-2xl border border-dashed border-border-strong bg-white px-5 py-6">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
          <Hourglass aria-hidden="true" className="size-5" />
        </span>
        <div className="space-y-1">
          <p className="font-semibold">Master Prompt coming soon</p>
          <p className="text-sm text-muted-foreground">{PROMPT_PENDING}</p>
        </div>
      </div>
    );
  }
  return <CopyPrompt title={`Technetics interview Master Prompt (version ${prompt.version})`} text={prompt.text} />;
}

export function AiPrivacyNote() {
  return <Note tone="warning">{AI_PRIVACY}</Note>;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Copies text the student typed on this page. Nothing is saved. */
export function CopyButton({ text, label, disabled }: { text: string; label: string; disabled?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant={copied ? "secondary" : "default"}
      disabled={disabled}
      onClick={async () => {
        if (await copyText(text)) {
          setCopied(true);
          toast.success("Copied. Paste it into your AI tool together with the Master Prompt.");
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

/** The target job saved in this tab, or a guided empty state. */
export function TargetSummary({ editable = true }: { editable?: boolean }) {
  const { state } = useInterviewPrepSession();
  const t = state.target;
  if (!t) {
    return (
      <NeedsStep step="target" title="Add your target job first">
        The questions depend on the job. A job title is enough to begin.
      </NeedsStep>
    );
  }
  return (
    <SectionCard>
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="text-eyebrow text-text-subtle">Target job</dt>
          <dd className="mt-1 font-semibold break-words">{t.title}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-eyebrow text-text-subtle">Company</dt>
          <dd className="mt-1 break-words">{t.company || <span className="text-muted-foreground">Not added</span>}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-eyebrow text-text-subtle">Job description</dt>
          <dd className="mt-1">{t.jd ? `${t.jd.length.toLocaleString("en-IN")} characters` : <span className="text-muted-foreground">Job title only</span>}</dd>
        </div>
      </dl>
      {editable ? (
        <Link href={ipStep("target").href} className="mt-4 inline-block text-sm font-medium text-primary underline underline-offset-2">
          Change your target job
        </Link>
      ) : null}
    </SectionCard>
  );
}

export const STATUS_STYLE: Record<StatusKey, string> = {
  not_started: "border-border bg-white text-muted-foreground",
  in_progress: "border-primary/25 bg-primary-soft text-primary",
  prepared: "border-success/30 bg-success-bg text-success",
};

export function StatusBadge({ status }: { status: StatusKey }) {
  return (
    <span className={cn("inline-flex w-fit items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold", STATUS_STYLE[status])}>
      {QUESTION_STATUSES.find((s) => s.key === status)!.label}
    </span>
  );
}

/** "N of 100 marked Prepared" with a bar and the 80 marker (UX §3.0, §3.4). */
export function PreparedMeter({ progress: p }: { progress: Progress }) {
  return (
    <div className="space-y-2">
      <p className="font-heading text-3xl font-semibold">
        {p.prepared} <span className="text-base font-medium text-muted-foreground">of {PREPARED_TARGET.total} marked Prepared</span>
      </p>
      <div className="relative pb-5">
        <div
          role="progressbar"
          aria-label="Questions marked Prepared"
          aria-valuemin={0}
          aria-valuemax={PREPARED_TARGET.total}
          aria-valuenow={p.prepared}
          aria-valuetext={`${p.prepared} of ${PREPARED_TARGET.total} prepared; ${PREPARED_TARGET.min} needed`}
          className="h-3 w-full overflow-hidden rounded-full bg-sky"
        >
          <div className={cn("h-full rounded-full", p.met ? "bg-gradient-to-r from-emerald-500 to-mint-strong" : "bg-gradient-to-r from-sky-strong to-primary")} style={{ width: `${p.percent}%` }} />
        </div>
        <span aria-hidden="true" className="absolute top-[-3px] h-[18px] w-0.5 rounded bg-foreground/70" style={{ left: `${PREPARED_TARGET.min}%` }} />
        <span aria-hidden="true" className="absolute top-4 -translate-x-1/2 text-[11px] font-semibold text-foreground" style={{ left: `${PREPARED_TARGET.min}%` }}>
          {PREPARED_TARGET.min}
        </span>
      </div>
      <p className="text-sm" role="status">
        {p.met ? (
          <span className="font-medium text-success">You&apos;ve reached the {PREPARED_TARGET.min} needed for Phase 4. All 100 stay available.</span>
        ) : (
          <>
            You marked {p.prepared} of {PREPARED_TARGET.total} as prepared · {PREPARED_TARGET.min} needed to complete Phase 4
          </>
        )}
      </p>
    </div>
  );
}

/** Not Started / In Progress / Prepared counts. */
export function StatusCounts({ progress: p }: { progress: Progress }) {
  const items: { key: StatusKey; n: number }[] = [
    { key: "not_started", n: p.notStarted },
    { key: "in_progress", n: p.inProgress },
    { key: "prepared", n: p.prepared },
  ];
  return (
    <dl className="grid grid-cols-3 gap-2">
      {items.map((it) => (
        <div key={it.key} className="min-w-0 rounded-xl border bg-white px-3 py-2">
          <dt className="text-xs text-muted-foreground">{QUESTION_STATUSES.find((s) => s.key === it.key)!.label}</dt>
          <dd className="font-heading text-xl font-semibold">{it.n}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The student's Phase 1 Core Skills research, read-only: preferred role, core skills and listing
 * counts, with links to the existing Phase 1 pages. Phase 1 stores no application links, so none
 * are shown.
 */
export function Phase1Snapshot({ heading = "From your Phase 1 research" }: { heading?: string }) {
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
  if (!d.statuses.data_saved || d.roles.listings === 0) {
    return (
      <SectionCard title={heading}>
        <p className="text-sm text-muted-foreground">
          Your Phase 1 roles and job listings appear here after your research PDF passes validation. Until then, you can start with a job title on its own.
        </p>
        <Button asChild variant="outline" className="mt-4">
          <Link href={PHASE1_LINKS.overview}>
            Open Phase 1 · Core Skills <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </SectionCard>
    );
  }
  return (
    <SectionCard title={heading} description={`${d.roles.count} roles and ${d.roles.listings} job listings from your validated Phase 1 PDF.`}>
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
      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        <Button asChild>
          <Link href={PHASE1_LINKS.listings}>
            <Building2 aria-hidden="true" /> Review companies and job listings
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link href={PHASE1_LINKS.preferredRole}>Preferred role and core skills</Link>
        </Button>
      </div>
    </SectionCard>
  );
}

const skillsOf = (s: string) =>
  s
    .split(/[,;|\n]/)
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * Why a listing's job description cannot be used as it is (P-1 / O-4 limits), or null. `where` picks the
 * wording: Step 1's listing option (UX §3.1) or the Step 2 listings browser.
 */
export function listingJdProblem(jd: string, where: "step1" | "browser" = "browser"): string | null {
  const n = jd.trim().length;
  if (where === "step1") {
    const only = " Using this listing fills in the job title and company only.";
    if (n === 0) return `This listing has no job description.${only}`;
    if (n < FIELD_LIMITS.jd.min) return `This listing's description is shorter than ${FIELD_LIMITS.jd.min} characters, so it can't be used as the job description.${only}`;
    if (n > FIELD_LIMITS.jd.max) return `This listing's description is longer than 8,000 characters. Paste a shortened version instead.${only}`;
    return null;
  }
  if (n === 0) return "This listing has no job description, so the job title and company are used.";
  if (n < FIELD_LIMITS.jd.min) return `This listing's description is shorter than ${FIELD_LIMITS.jd.min} characters, so the job title and company are used.`;
  if (n > FIELD_LIMITS.jd.max) return "This listing's description is longer than 8,000 characters, so the job title and company are used. Paste a shortened version in Step 1.";
  return null;
}

function ListingCard({ listing, onUse }: { listing: RoleListing; onUse?: (l: RoleListing) => void }) {
  const skills = skillsOf(listing.key_skills);
  const problem = listingJdProblem(listing.job_description);
  return (
    <li className="min-w-0 rounded-2xl border bg-white p-4 shadow-card">
      <p className="text-eyebrow text-text-subtle">Listing {listing.listing_no}</p>
      <p className="mt-1 font-semibold break-words">{listing.job_title}</p>
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <Building2 aria-hidden="true" className="size-3.5 shrink-0" /> <span className="break-words">{listing.company_name}</span>
      </p>
      {skills.length ? (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={`Required skills for ${listing.job_title} at ${listing.company_name}`}>
          {skills.map((s) => (
            <li key={s} className="rounded-full border border-primary/30 bg-primary-soft/60 px-2.5 py-0.5 text-[13px] font-medium text-primary">
              {s}
            </li>
          ))}
        </ul>
      ) : null}
      {listing.job_description.trim() ? (
        <details className="mt-3 rounded-lg border bg-surface-tint/40 px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium text-primary">Job description</summary>
          <p className="mt-2 whitespace-pre-line break-words text-muted-foreground">{listing.job_description}</p>
        </details>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">No job description in your Phase 1 research for this listing.</p>
      )}
      {onUse ? (
        <div className="mt-3 space-y-1">
          <Button type="button" size="sm" variant="outline" onClick={() => onUse(listing)}>
            <Target aria-hidden="true" /> Use this job as my target
          </Button>
          {problem ? <p className="text-xs text-muted-foreground">{problem}</p> : null}
        </div>
      ) : null}
    </li>
  );
}

/**
 * The student's real Phase 1 roles and job listings (read-only). Shows the preferred role first. With
 * `canUse`, a listing can be set as the target job for this session (Step 1).
 */
/**
 * The student's Phase 1 roles that have job listings, the chosen role (the preferred role first) and that
 * role's listings. Read-only (existing GET endpoints); shared by Step 1's listing option and the listings
 * browser in Steps 2 and 7.
 */
export function usePhase1ListingChoice() {
  const roles = usePhase1Roles();
  const [picked, setPicked] = useState<string | null>(null);
  const withListings = (roles.data?.items ?? []).filter((r) => r.listings_count > 0);
  const roleId = picked ?? (withListings.find((r) => r.is_preferred) ?? withListings[0])?.id ?? null;
  const listings = useRoleListings(roleId);
  return { roles, withListings, roleId, setPicked, listings };
}

export type Phase1ListingChoice = ReturnType<typeof usePhase1ListingChoice>;

function RoleSelect({ id, choice, onChange, selectRef }: { id: string; choice: Phase1ListingChoice; onChange?: () => void; selectRef?: RefObject<HTMLSelectElement | null> }) {
  return (
    <div className="max-w-md space-y-1.5">
      <Label htmlFor={`${id}-role`}>Role from your Phase 1 research</Label>
      <select
        ref={selectRef}
        id={`${id}-role`}
        value={choice.roleId ?? ""}
        onChange={(e) => {
          choice.setPicked(e.target.value);
          onChange?.();
        }}
        className="h-11 w-full rounded-lg border border-input bg-white px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {choice.withListings.map((r) => (
          <option key={r.id} value={r.id}>
            {r.title}
            {r.is_preferred ? " (preferred role)" : ""} · {r.listings_count} listing{r.listings_count === 1 ? "" : "s"}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * Step 1 · "Use one of my Phase 1 job listings" (UX §3.1, O-3): choose a role, then one of its listings
 * (company · job title); the chosen listing's job description is shown read-only, and "Use this listing"
 * hands it to the form. Only real listings from the student's Phase 1 research are offered; nothing is
 * changed in Phase 1.
 */
export function ListingPicker({ choice, onUse, selectRef }: { choice: Phase1ListingChoice; onUse: (l: RoleListing) => void; selectRef?: RefObject<HTMLSelectElement | null> }) {
  const id = useId();
  const [selected, setSelected] = useState<string | null>(null);
  const items = choice.listings.data?.items ?? [];
  const listing = items.find((l) => l.id === selected) ?? null;
  const role = choice.withListings.find((r) => r.id === choice.roleId);
  const problem = listing ? listingJdProblem(listing.job_description, "step1") : null;
  return (
    <div className="space-y-4 rounded-2xl border bg-surface-tint/40 p-4">
      <RoleSelect id={id} choice={choice} selectRef={selectRef} onChange={() => setSelected(null)} />
      {choice.listings.isPending ? (
        <LoadingSkeleton label="Loading job listings" />
      ) : choice.listings.error ? (
        <ErrorState error={choice.listings.error} onRetry={() => void choice.listings.refetch()} />
      ) : (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Job listings for {role?.title ?? "this role"}</legend>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {items.map((l) => (
              <label
                key={l.id}
                htmlFor={`${id}-l-${l.id}`}
                className={cn(
                  "flex min-h-11 min-w-0 cursor-pointer items-start gap-2 rounded-xl border bg-white px-3 py-2.5 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                  selected === l.id ? "border-primary" : "border-border hover:border-primary/35",
                )}
              >
                <input id={`${id}-l-${l.id}`} type="radio" name={`${id}-listing`} value={l.id} checked={selected === l.id} onChange={() => setSelected(l.id)} className="mt-0.5 size-4 shrink-0 accent-primary" />
                <span className="min-w-0">
                  <span className="block font-medium break-words">
                    {l.company_name} · {l.job_title}
                  </span>
                  <span className="block text-xs text-muted-foreground">Listing {l.listing_no}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {listing ? (
        <div className="min-w-0 space-y-3 rounded-xl border bg-white p-4">
          <p className="font-semibold break-words">
            {listing.job_title} <span className="font-normal text-muted-foreground">at {listing.company_name}</span>
          </p>
          {skillsOf(listing.key_skills).length ? (
            <ul className="flex flex-wrap gap-1.5" aria-label={`Required skills for ${listing.job_title} at ${listing.company_name}`}>
              {skillsOf(listing.key_skills).map((s) => (
                <li key={s} className="rounded-full border border-primary/30 bg-primary-soft/60 px-2.5 py-0.5 text-[13px] font-medium text-primary">
                  {s}
                </li>
              ))}
            </ul>
          ) : null}
          {listing.job_description.trim() ? (
            <div
              role="region"
              aria-label={`Job description from listing ${listing.listing_no} (read-only)`}
              tabIndex={0}
              className="max-h-60 overflow-y-auto rounded-lg border bg-surface-tint/40 px-3 py-2 text-sm whitespace-pre-line break-words text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {listing.job_description}
            </div>
          ) : null}
          {problem ? <p className="text-sm text-muted-foreground">{problem}</p> : null}
          <Button type="button" variant="outline" onClick={() => onUse(listing)}>
            <Target aria-hidden="true" /> Use this listing
          </Button>
        </div>
      ) : null}
      <Link href={PHASE1_LINKS.listings} className="inline-flex items-center gap-1 text-sm font-medium text-primary underline underline-offset-2">
        See all roles and listings in Phase 1 <ArrowRight aria-hidden="true" className="size-3.5" />
      </Link>
    </div>
  );
}

export function ListingsBrowser({ canUse = false }: { canUse?: boolean }) {
  const id = useId();
  const choice = usePhase1ListingChoice();
  const { roles, withListings, listings } = choice;
  const { state, dispatch } = useInterviewPrepSession();
  const [used, setUsed] = useState<string | null>(null);

  if (roles.isPending) return <LoadingSkeleton label="Loading your Phase 1 roles" />;
  if (roles.error) return <ErrorState error={roles.error} onRetry={() => void roles.refetch()} />;
  if (withListings.length === 0) {
    return (
      <div role="status" className="flex flex-col gap-3 rounded-2xl border border-dashed border-border-strong bg-white px-5 py-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="font-semibold">No job listings yet</p>
          <p className="text-sm text-muted-foreground">Your companies and job listings appear here after your Phase 1 research PDF passes validation.</p>
        </div>
        <Button asChild variant="outline" className={cn(WRAPPING_CTA, "shrink-0 sm:w-auto")}>
          <Link href={PHASE1_LINKS.overview}>
            Open Phase 1 · Core Skills <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </div>
    );
  }

  const use = (l: RoleListing) => {
    const jdOk = listingJdProblem(l.job_description) === null;
    dispatch({
      type: "setTarget",
      target: { title: l.job_title.slice(0, FIELD_LIMITS.title.max), company: l.company_name.slice(0, FIELD_LIMITS.company.max), jd: jdOk ? l.job_description.trim() : "", extra: "", fromListing: { company: l.company_name, jobTitle: l.job_title } },
    });
    setUsed(l.id);
  };

  return (
    <div className="space-y-4">
      <RoleSelect id={id} choice={choice} onChange={() => setUsed(null)} />
      {used && state.target?.fromListing ? (
        <div role="status" className="flex flex-col gap-2 rounded-lg border border-success/30 bg-success-bg px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-start gap-2">
            <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
            <span>
              Target set: <strong>{state.target.title}</strong> at {state.target.company}. You can review or edit it in Step 1.
            </span>
          </span>
          <Link href={ipStep("target").href} className="shrink-0 font-medium text-primary underline underline-offset-2">
            Review in Step 1
          </Link>
        </div>
      ) : null}
      {listings.isPending ? (
        <LoadingSkeleton label="Loading job listings" />
      ) : listings.error ? (
        <ErrorState error={listings.error} onRetry={() => void listings.refetch()} />
      ) : (
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2" aria-label="Job listings">
          {listings.data.items.map((l) => (
            <ListingCard key={l.id} listing={l} onUse={canUse ? use : undefined} />
          ))}
        </ul>
      )}
      <Link href={PHASE1_LINKS.listings} className="inline-flex items-center gap-1 text-sm font-medium text-primary underline underline-offset-2">
        See all roles and listings in Phase 1 <ArrowRight aria-hidden="true" className="size-3.5" />
      </Link>
    </div>
  );
}

/** A plain reset link for parts of the in-memory session. */
export function ResetHint() {
  return (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <RotateCcw aria-hidden="true" className="size-3.5" /> Refreshing the page clears your work in this preview.
    </p>
  );
}
