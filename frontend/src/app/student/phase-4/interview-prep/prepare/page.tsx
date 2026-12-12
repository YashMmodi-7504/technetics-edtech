"use client";

import Link from "next/link";
import { ArrowRight, PlayCircle } from "lucide-react";
import { ANSWER_PRACTICE, CATEGORY_TIPS, IP_RESOURCES, PHASE4A_LINKS, PREPARATION_AREAS, ipStep } from "@/components/phase4/interview-prep/content";
import { progressOf, useInterviewPrepSession } from "@/components/phase4/interview-prep/session";
import { ABOUT_SECTION, Block, InterviewPrepPage, Note, StepFooter, StepIntro, StepLayout } from "@/components/phase4/interview-prep/ui";
import { SectionCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";

/** One card per approved category: what it covers, how to prepare it, and this tab's counts. */
function CategoryPlan() {
  const { state } = useInterviewPrepSession();
  const p = progressOf(state.questions);
  return (
    <ul className="grid grid-cols-1 gap-3 md:grid-cols-2" aria-label="Preparation by category">
      {PREPARATION_AREAS.map((a) => {
        const c = p.byCategory.find((x) => x.key === a.key)!;
        return (
          <li key={a.key} className="flex min-w-0 flex-col gap-3 rounded-2xl border bg-white p-5 shadow-card">
            <div>
              <h3 className="text-card-title">{a.title}</h3>
              <p className="mt-0.5 text-sm text-muted-foreground">{a.detail}</p>
            </div>
            <ul className="space-y-1.5 text-sm">
              {CATEGORY_TIPS[a.key].map((t) => (
                <li key={t} className="flex gap-2">
                  <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-primary/60" />
                  {t}
                </li>
              ))}
            </ul>
            <p className="mt-auto rounded-lg bg-surface-tint px-3 py-2 text-xs text-muted-foreground">
              {state.questions
                ? `${c.total} of your questions · ${c.prepared} prepared · ${c.inProgress} in progress`
                : "Your questions in this category appear here once you have used your 100 questions in Step 4."}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

/** "On this page" (UX-M7): the step's own sections, in page order. */
const SECTIONS = [ABOUT_SECTION, { id: "how", label: "How to prepare each answer" }, { id: "categories", label: "Prepare by category" }, { id: "section-a", label: "Use what you built in Section A" }, { id: "videos", label: "Videos to help you prepare" }];

function Prepare() {
  return (
    <StepLayout sections={SECTIONS}>
      <StepIntro step="prepare" />
      <div className="space-y-12">
        <section aria-labelledby="beginning" className="rounded-2xl border-2 border-primary/30 bg-white p-5 shadow-card sm:p-6">
          <p className="text-eyebrow text-primary">The most important step</p>
          <h2 id="beginning" className="font-heading mt-1 text-xl font-semibold sm:text-2xl">
            100 questions are only the beginning
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Having the questions does not mean you are prepared. You are prepared when you can answer each one clearly, in your own words, and explain why your answer is right.
          </p>
        </section>
        <Block id="how" title="How to prepare each answer" description="Work through your questions one at a time.">
          <ol className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {ANSWER_PRACTICE.map((a, i) => (
              <li key={a.title} className="flex min-w-0 gap-3 rounded-2xl border bg-white p-4 shadow-card">
                <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="font-semibold">{a.title}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{a.detail}</p>
                </div>
              </li>
            ))}
          </ol>
          <Note tone="warning">Do not ask an AI tool to write your answers. An answer you have not worked out yourself is hard to explain when an interviewer asks a follow-up question.</Note>
        </Block>
        <Block id="categories" title="Prepare by category" description="Each category needs a slightly different kind of preparation. These tips are a draft until Technetics confirms the category guidance.">
          <CategoryPlan />
          <Button asChild variant="outline">
            <Link href={ipStep("progress").href}>
              Mark your progress in Step 6 <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </Block>
        <Block id="section-a" title="Use what you built in Section A" description="Your Communication Excellence work helps you answer well.">
          <SectionCard>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button asChild variant="outline">
                <Link href={PHASE4A_LINKS.projectStories}>
                  Your project stories <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={PHASE4A_LINKS.speaking}>
                  Speaking practice <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">Project-related questions are easier when you can tell your project story clearly. Practise each answer aloud.</p>
          </SectionCard>
        </Block>
        <Block id="videos" title="Videos to help you prepare" description="Short videos selected and reviewed by Technetics.">
          <SectionCard>
            <Link href={IP_RESOURCES} className="inline-flex items-center gap-2 font-medium text-primary underline underline-offset-2">
              <PlayCircle aria-hidden="true" className="size-5" /> Learning resources
            </Link>
          </SectionCard>
        </Block>
      </div>
      <StepFooter step="prepare" />
    </StepLayout>
  );
}

export default function InterviewPrepPreparePage() {
  const s = ipStep("prepare");
  return (
    <InterviewPrepPage title={s.title} description="Section B of Phase 4 · Interview Preparation">
      {() => <Prepare />}
    </InterviewPrepPage>
  );
}
