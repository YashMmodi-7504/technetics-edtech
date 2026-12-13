"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { IP_INTRO, IP_STEPS, PHASE4A_LINKS, ipStep } from "@/components/phase4/interview-prep/content";
import { InterviewPrepPage, JobSummary, Note, WRAPPING_CTA } from "@/components/phase4/interview-prep/ui";
import { SectionCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import type { Phase4Overview } from "@/lib/api/phase4";

function Landing({ data }: { data: Phase4Overview }) {
  const job = data.interview_job;
  const start = job ? ipStep("llm") : ipStep("job");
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
              Only your target job is saved. The platform does not create, receive or store your interview questions or your answers.
            </p>
          </div>
          <div className="flex min-w-0 flex-col gap-4 self-start rounded-2xl border border-primary/10 bg-white p-5">
            <JobSummary job={job} />
            <Button asChild size="lg" className={WRAPPING_CTA}>
              <Link href={start.href}>
                {job ? "Continue" : "Start"}: Step {start.number} · {start.title} <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <SectionCard title="Five steps" description="Open any step at any time. Your job details from Step 1 stay saved.">
        <ol className="grid grid-cols-1 gap-3 md:grid-cols-2" aria-label="Interview Preparation steps overview">
          {IP_STEPS.map((s) => (
            <li key={s.key} className="min-w-0">
              <Link
                href={s.href}
                className="group flex h-full flex-col gap-2 rounded-2xl border bg-white px-5 py-4 transition-[border-color,box-shadow] duration-150 hover:border-primary/35 hover:shadow-card"
              >
                <span className="flex items-center gap-2 text-sm font-semibold">
                  <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-bold text-primary">
                    {s.number}
                  </span>
                  <span className="sr-only">Step {s.number}: </span>
                  {s.title}
                </span>
                <span className="text-sm text-muted-foreground">{s.summary}</span>
                <span className="mt-auto flex items-center gap-1 pt-1 text-sm font-medium text-primary">
                  Open <ArrowRight aria-hidden="true" className="size-4 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </SectionCard>

      <Note>
        Interview Preparation builds on Section A. Your introduction, project stories and voice practice help you answer clearly.{" "}
        <Link href={PHASE4A_LINKS.communication} className="font-medium text-primary underline underline-offset-2">
          Go to Section A · Communication Excellence
        </Link>
      </Note>
    </div>
  );
}

export default function InterviewPrepLandingPage() {
  return (
    <InterviewPrepPage title="Interview Preparation" crumb={null} description="Section B of Phase 4: five simple steps from your target job to applying.">
      {(data) => <Landing data={data} />}
    </InterviewPrepPage>
  );
}
