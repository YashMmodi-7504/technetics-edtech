"use client";

import Link from "next/link";
import { useEffect } from "react";
import { ArrowLeft, ArrowRight, BookOpen, CheckCircle2, CircleDashed, Clock, Lightbulb, ListChecks, Mic, Target, ThumbsUp, TriangleAlert } from "lucide-react";
import { cn } from "cn";
import { SectionCard } from "@/components/shared/page-header";
import { ProgressBar } from "@/components/shared/progress-bar";
import type { Phase4Overview } from "@/lib/api/phase4";
import { LEARNING, RECORDING_PLACEHOLDER, type Exercise, type Guide, type StepKey } from "./learning-content";
import { COMMUNICATION_STEPS, PHASE4_HREF, useSectionB } from "./shared";

type StepState = "complete" | "in_progress" | "not_started";

/** Status of one Section A step, from the server-evaluated modules (never computed from inputs). */
export function stepStatus(data: Phase4Overview, key: StepKey) {
  const step = COMMUNICATION_STEPS.find((s) => s.key === key)!;
  const modules = data.modules.filter((m) => step.modules.includes(m.key));
  const current = modules.reduce((n, m) => n + m.current, 0);
  const target = modules.reduce((n, m) => n + m.target, 0);
  const state: StepState = modules.length > 0 && modules.every((m) => m.met) ? "complete" : current > 0 ? "in_progress" : "not_started";
  return { step, modules, current, target, state, pct: target ? (100 * current) / target : 0 };
}

const STATE_LABEL: Record<StepState, string> = { complete: "Complete", in_progress: "In progress", not_started: "Not started" };

export function StepStateBadge({ state }: { state: StepState }) {
  return (
    <span
      className={cn(
        "inline-flex w-fit shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
        state === "complete" ? "border-success/30 bg-success-bg text-success" : state === "in_progress" ? "border-primary/25 bg-primary-soft text-primary" : "border-border bg-white text-muted-foreground",
      )}
    >
      {state === "complete" ? <CheckCircle2 aria-hidden="true" className="size-3.5" /> : <CircleDashed aria-hidden="true" className="size-3.5" />}
      {STATE_LABEL[state]}
    </span>
  );
}

/** Top of every step page: what, why, what to complete, and progress from the server. */
export function StepOverview({ data, step: key }: { data: Phase4Overview; step: StepKey }) {
  const s = stepStatus(data, key);
  const learning = LEARNING[key];
  const index = COMMUNICATION_STEPS.findIndex((x) => x.key === key);
  return (
    <section aria-labelledby={`${key}-overview`} className="mb-6 overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-surface-tint via-white to-white shadow-card">
      <div className="flex flex-col gap-3 border-b border-primary/10 px-5 py-5 sm:flex-row sm:items-start sm:justify-between sm:px-6">
        <div className="space-y-1">
          <p className="text-eyebrow text-primary">
            Step {s.step.step} of {COMMUNICATION_STEPS.length} · Communication Excellence
          </p>
          <h2 id={`${key}-overview`} className="text-section-title text-foreground">
            {learning.tagline}
          </h2>
        </div>
        <StepStateBadge state={s.state} />
      </div>
      <div className="grid gap-5 px-5 py-5 sm:px-6 md:grid-cols-3">
        <div>
          <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
            <BookOpen aria-hidden="true" className="size-4 text-primary" /> What you will learn
          </h3>
          <ul className="space-y-1.5 text-sm text-muted-foreground">
            {learning.learn.map((l) => (
              <li key={l} className="flex gap-2">
                <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-primary/60" />
                {l}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
            <Lightbulb aria-hidden="true" className="size-4 text-primary" /> Why it matters
          </h3>
          <p className="text-sm leading-relaxed text-muted-foreground">{learning.why}</p>
        </div>
        <div>
          <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
            <Target aria-hidden="true" className="size-4 text-primary" /> What to complete
          </h3>
          <ul className="space-y-1.5 text-sm text-muted-foreground">
            {learning.complete.map((l) => (
              <li key={l} className="flex gap-2">
                <ListChecks aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-primary/70" />
                {l}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="space-y-2 border-t border-primary/10 bg-white/70 px-5 py-4 sm:px-6">
        {s.modules.map((m) => (
          <div key={m.key} className="grid items-center gap-1 sm:grid-cols-[14rem_1fr_6rem] sm:gap-3">
            <span className="text-sm font-medium">{m.title}</span>
            <ProgressBar value={m.target ? (100 * m.current) / m.target : 0} label={`${m.title} progress`} tone={m.met ? "success" : "primary"} size="sm" />
            <span className="text-xs text-muted-foreground sm:text-right">
              {m.current} of {m.target}
              {m.met ? " · done" : ""}
            </span>
          </div>
        ))}
        <p className="pt-1 text-xs text-muted-foreground">
          {index === COMMUNICATION_STEPS.length - 1 ? "Showcase is the final step of Communication Excellence." : "Progress is checked on the server each time you save."}
        </p>
      </div>
    </section>
  );
}

/** In-page jump links (keyboard friendly) for long step pages. */
export function OnThisPage({ items }: { items: { id: string; label: string }[] }) {
  return (
    <nav aria-label="On this page" className="mb-6 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">On this page</span>
      {items.map((i) => (
        <a
          key={i.id}
          href={`#${i.id}`}
          className="rounded-full border border-primary/20 bg-white px-3 py-1 font-medium text-primary transition-colors hover:bg-primary-soft"
        >
          {i.label}
        </a>
      ))}
    </nav>
  );
}

/** A titled block of the step page (Learn, Practise, Your work), reachable from OnThisPage. */
export function StepBlock({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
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

function GuideCard({ guide }: { guide: Guide }) {
  return (
    <li className="flex flex-col rounded-2xl border bg-white p-5 shadow-card">
      <h3 className="text-card-title">{guide.title}</h3>
      <ul className="mt-3 space-y-2 text-sm leading-relaxed">
        {guide.points.map((p) => (
          <li key={p} className="flex gap-2">
            <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-sky-strong" />
            {p}
          </li>
        ))}
      </ul>
      {guide.examples?.length ? (
        <div className="mt-4 space-y-2">
          {guide.examples.map((e) => (
            <p
              key={e.text}
              className={cn(
                "flex gap-2 rounded-xl border px-3 py-2 text-[13px] leading-relaxed",
                e.tone === "good" ? "border-success/25 bg-success-bg/70" : "border-warning/30 bg-warning-bg/70",
              )}
            >
              {e.tone === "good" ? (
                <ThumbsUp aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-success" />
              ) : (
                <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-warning" />
              )}
              <span>
                <span className="sr-only">{e.tone === "good" ? "Good example: " : "Avoid: "}</span>
                {e.text}
              </span>
            </p>
          ))}
        </div>
      ) : null}
    </li>
  );
}

export function GuideList({ guides, label }: { guides: Guide[]; label: string }) {
  return (
    <ul aria-label={label} className="grid gap-4 lg:grid-cols-2">
      {guides.map((g) => (
        <GuideCard key={g.key} guide={g} />
      ))}
    </ul>
  );
}

function ExerciseCard({ exercise }: { exercise: Exercise }) {
  return (
    <li className="flex flex-col rounded-2xl border border-primary/15 bg-surface-tint/60 p-5">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-card-title">{exercise.title}</h3>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-2 py-0.5 text-xs font-medium text-muted-foreground">
          <Clock aria-hidden="true" className="size-3" /> {exercise.minutes} min
        </span>
      </div>
      <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed marker:font-semibold marker:text-primary">
        {exercise.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
    </li>
  );
}

export function ExerciseList({ exercises, label }: { exercises: Exercise[]; label: string }) {
  return (
    <>
      <ul aria-label={label} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {exercises.map((e) => (
          <ExerciseCard key={e.key} exercise={e} />
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">These exercises are practice aloud and are not saved. What you write in the forms on this page is saved to your account.</p>
    </>
  );
}

/** Showcase only: explains that recording is a later stage. Never touches the microphone. */
export function RecordingPlaceholder() {
  return (
    <SectionCard>
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
          <Mic aria-hidden="true" className="size-5" />
        </span>
        <div className="space-y-1">
          <p className="font-semibold">{RECORDING_PLACEHOLDER.title}</p>
          <p className="text-sm text-muted-foreground">{RECORDING_PLACEHOLDER.body}</p>
        </div>
      </div>
    </SectionCard>
  );
}

/** Previous / next within Section A. After Showcase, Phase 4 continues with Section B. */
export function StepFooterNav({ step: key }: { step: StepKey }) {
  const i = COMMUNICATION_STEPS.findIndex((s) => s.key === key);
  const prev = i > 0 ? COMMUNICATION_STEPS[i - 1] : null;
  const next = i < COMMUNICATION_STEPS.length - 1 ? COMMUNICATION_STEPS[i + 1] : null;
  const sectionB = useSectionB();
  const card = "group flex flex-1 flex-col gap-0.5 rounded-2xl border bg-white px-5 py-4 shadow-card transition-[border-color,box-shadow] duration-150 hover:border-primary/35";
  return (
    <nav aria-label="Step navigation" className="mt-8 flex flex-col gap-3 sm:flex-row">
      <Link href={prev ? prev.href : PHASE4_HREF.communication} className={card}>
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <ArrowLeft aria-hidden="true" className="size-3.5" /> {prev ? "Previous step" : "Back to"}
        </span>
        <span className="font-semibold text-foreground">{prev ? `${prev.step} · ${prev.title}` : "All Communication Excellence steps"}</span>
      </Link>
      <Link href={next ? next.href : sectionB.href} className={cn(card, "sm:text-right")}>
        <span className="flex items-center gap-1 text-xs text-muted-foreground sm:justify-end">
          {next ? "Next step" : "Next in Phase 4"} <ArrowRight aria-hidden="true" className="size-3.5" />
        </span>
        <span className="font-semibold text-foreground">{next ? `${next.step} · ${next.title}` : sectionB.title}</span>
      </Link>
    </nav>
  );
}

/**
 * Common layout of a Section A step: overview, jump links, Learn, Practise, then the student's
 * existing work (the unchanged module components, which save through the existing API).
 */
export function StepLayout({
  data,
  step,
  work,
  beforeWork,
}: {
  data: Phase4Overview;
  step: StepKey;
  work: { id: string; title: string; description?: string; node: React.ReactNode }[];
  beforeWork?: React.ReactNode;
}) {
  const learning = LEARNING[step];
  const title = COMMUNICATION_STEPS.find((s) => s.key === step)!.title;
  useScrollToHash();
  return (
    <>
      <StepOverview data={data} step={step} />
      <OnThisPage items={[{ id: "learn", label: "Learn" }, { id: "practise", label: "Practise" }, ...work.map((w) => ({ id: w.id, label: w.title }))]} />
      <div className="space-y-12">
        <StepBlock id="learn" title="Learn" description="Short lessons with examples. Examples are hypothetical and labelled “Example only”.">
          <GuideList guides={learning.guides} label={`${title} lessons`} />
        </StepBlock>
        <StepBlock id="practise" title="Practise" description="Quick exercises to do aloud before or after you write.">
          <ExerciseList exercises={learning.exercises} label={`${title} exercises`} />
        </StepBlock>
        {beforeWork}
        {work.map((w) => (
          <StepBlock key={w.id} id={w.id} title={w.title} description={w.description}>
            {w.node}
          </StepBlock>
        ))}
      </div>
      <StepFooterNav step={step} />
    </>
  );
}

/** Content loads after the page, so the browser's own jump to a #fragment can miss; redo it. */
export function useScrollToHash() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);
}
