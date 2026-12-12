"use client";

import Link from "next/link";
import { ArrowRight, MessagesSquare, PlayCircle } from "lucide-react";
import { IP_INTRO, IP_RESOURCES, IP_STEPS, PHASE4A_LINKS, ipStep, type IpStepKey } from "@/components/phase4/interview-prep/content";
import { progressOf, useInterviewPrepSession, type SessionState } from "@/components/phase4/interview-prep/session";
import { CentralRule, InterviewPrepPage, PreparedMeter, StatusCounts, StepBadge, WRAPPING_CTA, journeyState } from "@/components/phase4/interview-prep/ui";
import { SectionCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";

/** First incomplete step (UX §3.0): no target → 1; no questions → 4; otherwise → 6. */
function continueTo(s: SessionState): { key: IpStepKey; label: string } {
  if (!s.target) return { key: "target", label: "Start" };
  if (!s.questions) return { key: s.tool ? "questions" : "ai_tool", label: "Continue" };
  return { key: "progress", label: "Continue" };
}

/** One-line summary on a step card, from this tab's work. */
function cardSummary(key: IpStepKey, s: SessionState): string | null {
  const p = progressOf(s.questions);
  if (key === "target" && s.target) return [s.target.title, s.target.company].filter(Boolean).join(" · ");
  if (key === "questions" && s.questions) return "100 questions ready";
  if (key === "progress" && s.questions) return `${p.prepared} of 100 prepared`;
  return null;
}

function Landing() {
  const { state } = useInterviewPrepSession();
  const next = continueTo(state);
  const step = ipStep(next.key);
  const js = journeyState(state);
  const progress = progressOf(state.questions);
  return (
    <div className="space-y-6">
      <section aria-labelledby="ip-intro" className="overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-surface-tint via-white to-white shadow-card">
        <div className="grid grid-cols-1 gap-6 px-5 py-6 sm:px-6 lg:grid-cols-[1.4fr_1fr]">
          <div className="min-w-0 space-y-3">
            <p className="text-eyebrow text-primary">Section B of Phase 4</p>
            <h2 id="ip-intro" className="text-section-title">
              Prepare for real interviews
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground">{IP_INTRO}</p>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Technetics does not write your questions or your answers. You use an AI tool yourself to get the questions, and the preparation is your own work.
            </p>
          </div>
          <div className="flex min-w-0 flex-col gap-4 self-start rounded-2xl border border-primary/10 bg-white p-5">
            <p className="text-sm font-semibold">Your preparation</p>
            {state.questions ? (
              <>
                <PreparedMeter progress={progress} />
                <StatusCounts progress={progress} />
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Seven steps, at your own pace. Start with the job you want. You can begin with a job title alone.</p>
            )}
            <Button asChild size="lg" className={WRAPPING_CTA}>
              <Link href={step.href}>
                {next.label}: {step.number} · {step.title} <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
            {next.key === "ai_tool" ? <p className="text-xs text-muted-foreground">Then generate your 100 questions in Step 4.</p> : null}
          </div>
        </div>
      </section>

      <CentralRule />

      <SectionCard title="Your journey" description="Each step explains what to do and why. You can open any step at any time.">
        <ol className="grid grid-cols-1 gap-3 md:grid-cols-2" aria-label="Interview Preparation steps">
          {IP_STEPS.map((s) => {
            const st = js[s.key];
            const summary = cardSummary(s.key, state);
            return (
              <li key={s.key} className="min-w-0">
                <Link
                  href={s.href}
                  className="group flex h-full flex-col gap-2 rounded-2xl border bg-white px-5 py-4 transition-[border-color,box-shadow] duration-150 hover:border-primary/35 hover:shadow-card"
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-semibold">
                      <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-bold text-primary">
                        {s.number}
                      </span>
                      <span className="sr-only">Step {s.number}: </span>
                      {s.title}
                    </span>
                    {st ? <StepBadge state={st} /> : null}
                  </span>
                  <span className="text-sm text-muted-foreground">{summary ?? s.summary}</span>
                  <span className="mt-auto flex items-center gap-1 pt-1 text-sm font-medium text-primary">
                    Open <ArrowRight aria-hidden="true" className="size-4 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
        <Link href={IP_RESOURCES} className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-primary underline underline-offset-2">
          <PlayCircle aria-hidden="true" className="size-4" /> Learning resources (videos)
        </Link>
      </SectionCard>

      <div className="flex items-start gap-2 rounded-lg border border-primary/20 bg-surface-tint px-3 py-2 text-sm text-muted-foreground">
        <MessagesSquare aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
        <p>
          Interview Preparation builds on Section A. Your introduction, project stories and speaking practice help you answer clearly.{" "}
          <Link href={PHASE4A_LINKS.communication} className="font-medium text-primary underline underline-offset-2">
            Go to Section A · Communication Excellence
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function InterviewPrepLandingPage() {
  return (
    <InterviewPrepPage title="Interview Preparation" crumb={null} description="Section B of Phase 4: get 100 interview questions for your target job, prepare your own answers, and apply.">
      {() => <Landing />}
    </InterviewPrepPage>
  );
}
