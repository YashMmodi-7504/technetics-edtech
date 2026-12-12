"use client";

import Link from "next/link";
import { ArrowRight, CheckCircle2, Circle, GraduationCap, PartyPopper } from "lucide-react";
import { cn } from "cn";
import { SECTION_INTRO, LEARNING } from "@/components/phase4/learning-content";
import { StepStateBadge, stepStatus } from "@/components/phase4/learning";
import { COMMUNICATION_STEPS, Phase4Page, StorageNote, useSectionB } from "@/components/phase4/shared";
import { SectionCard } from "@/components/shared/page-header";
import { ProgressBar } from "@/components/shared/progress-bar";
import { Button } from "@/components/ui/button";
import type { Phase4Overview } from "@/lib/api/phase4";

/** Full-width call to action whose label may wrap on narrow screens instead of forcing the card wider
 *  (Button defaults to a fixed height and `whitespace-nowrap`). Height still matches the button size. */
const WRAPPING_CTA = "h-auto w-full whitespace-normal py-2 text-center leading-snug";

/** Section A landing: why it matters, overall progress, where to continue, and the four steps. */
function Communication({ data }: { data: Phase4Overview }) {
  const steps = COMMUNICATION_STEPS.map((s) => stepStatus(data, s.key));
  const modules = steps.flatMap((s) => s.modules);
  const done = modules.filter((m) => m.met).length;
  const next = steps.find((s) => s.state !== "complete");
  const sectionB = useSectionB();
  return (
    <div className="space-y-6">
      <section aria-labelledby="ce-intro" className="overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-surface-tint via-white to-white shadow-card">
        {/* grid-cols-1 is minmax(0, 1fr) and the children are min-w-0, so no long, unbreakable child can
            widen the single mobile column beyond this overflow-hidden card and get clipped. */}
        <div className="grid grid-cols-1 gap-6 px-5 py-6 sm:px-6 lg:grid-cols-[1.4fr_1fr]">
          <div className="min-w-0 space-y-3">
            <p className="text-eyebrow text-primary">Section A of Phase 4</p>
            <h2 id="ce-intro" className="text-section-title">
              Why communication matters
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground">{SECTION_INTRO.why}</p>
            <h3 className="pt-1 text-sm font-semibold">By the end of this section you will be able to:</h3>
            <ul className="space-y-1.5 text-sm">
              {SECTION_INTRO.outcomes.map((o) => (
                <li key={o} className="flex gap-2">
                  <GraduationCap aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
                  {o}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex min-w-0 flex-col gap-5 self-start rounded-2xl border border-primary/10 bg-white p-5">
            <div className="space-y-2">
              <p className="text-sm font-semibold">Your progress</p>
              <p className="font-heading text-3xl font-semibold text-foreground">
                {done} <span className="text-base font-medium text-muted-foreground">of {modules.length} modules complete</span>
              </p>
              <ProgressBar value={modules.length ? (100 * done) / modules.length : 0} label="Communication Excellence progress" tone={done === modules.length ? "success" : "primary"} />
            </div>
            {next ? (
              data.editable ? (
                <Button asChild size="lg" className={cn(WRAPPING_CTA, "min-h-11")}>
                  <Link href={next.step.href}>
                    {done === 0 && next.state === "not_started" ? "Start" : "Continue"}: {next.step.step} · {next.step.title} <ArrowRight aria-hidden="true" />
                  </Link>
                </Button>
              ) : null
            ) : (
              <div className="space-y-3">
                <p className="flex items-center gap-2 rounded-xl border border-success/30 bg-success-bg px-3 py-2 text-sm font-medium">
                  <PartyPopper aria-hidden="true" className="size-4 text-success" /> All four steps are complete.
                </p>
                <Button asChild variant="outline" className={cn(WRAPPING_CTA, "min-h-10")}>
                  <Link href={sectionB.href}>
                    {sectionB.integrated ? "Next" : "Next in Phase 4"}: {sectionB.title} <ArrowRight aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            )}
          </div>
        </div>
      </section>

      <SectionCard title="Four steps" description="Work through the steps in order. Each step shows the progress the server has checked for its modules.">
        <ol className="grid gap-3 md:grid-cols-2" aria-label="Communication Excellence steps">
          {steps.map(({ step, modules: mods, state }) => {
            const met = state === "complete";
            return (
              <li key={step.key}>
                <Link
                  href={step.href}
                  className={cn(
                    "group flex h-full flex-col gap-2.5 rounded-2xl border px-5 py-4 transition-[border-color,box-shadow] duration-150 hover:border-primary/35 hover:shadow-card",
                    met ? "border-mint-strong/20 bg-mint/60" : next?.step.key === step.key ? "border-primary/30 bg-white shadow-card" : "bg-white",
                  )}
                >
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    {met ? (
                      <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-success" />
                    ) : (
                      <Circle aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className="text-primary">{step.step}</span> {step.title}
                    <span className="sr-only">: {met ? "complete" : "not complete"}</span>
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {LEARNING[step.key].tagline}. {step.summary}
                  </span>
                  <div className="space-y-2">
                    {mods.map((m) => (
                      <div key={m.key}>
                        <p className="text-xs text-muted-foreground">
                          {m.title}: {m.current} of {m.target}
                          {m.met ? " · complete" : ""}
                        </p>
                        <ProgressBar value={m.target ? (100 * m.current) / m.target : 0} label={`${m.title} progress`} tone={m.met ? "success" : "primary"} size="sm" className="mt-1" />
                      </div>
                    ))}
                  </div>
                  <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                    <StepStateBadge state={state} />
                    <span className="flex items-center gap-1 text-sm font-medium text-primary">
                      Open <ArrowRight aria-hidden="true" className="size-4 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ol>
      </SectionCard>
      <StorageNote data={data} />
    </div>
  );
}

export default function Phase4CommunicationPage() {
  return (
    <Phase4Page
      section="communication"
      title="Communication Excellence"
      description="Section A of Phase 4: introduce yourself, explain your projects, build clear and professional speaking habits, and present your work."
    >
      {(data) => <Communication data={data} />}
    </Phase4Page>
  );
}
