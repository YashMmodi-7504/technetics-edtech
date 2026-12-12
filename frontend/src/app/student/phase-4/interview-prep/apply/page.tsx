"use client";

import { useId } from "react";
import { CheckCircle2 } from "lucide-react";
import { APPLY_CHECKLIST, PREPARED_TARGET, ipStep } from "@/components/phase4/interview-prep/content";
import { progressOf, useInterviewPrepSession } from "@/components/phase4/interview-prep/session";
import { ABOUT_SECTION, Block, InterviewPrepPage, ListingsBrowser, Note, Phase1Snapshot, StepFooter, StepIntro, StepLayout } from "@/components/phase4/interview-prep/ui";
import { SectionCard } from "@/components/shared/page-header";

const HOW_TO_APPLY = [
  { title: "Review the opportunities", detail: "Go back to the companies and job listings in your Phase 1 Core Skills research." },
  { title: "Match your preferred role", detail: "Pick the companies whose openings match your preferred role." },
  { title: "Check skills and qualifications", detail: "Compare each listing's required skills and qualifications with yours." },
  { title: "Prepare your resume and portfolio", detail: "Tailor your resume to the job, and have your Phase 3 GitHub portfolio ready to share." },
  { title: "Apply the employer's way", detail: "Use each employer's own application process: their careers page or the job site where you found the listing." },
  { title: "Track your applications", detail: "Keep your own simple record: company, role, date applied and the next step." },
] as const;

const PLAN = [
  { title: "Prepare", detail: "Finish preparing your answers and revise the questions you find hardest." },
  { title: "Practise", detail: "Answer questions aloud until you can explain them clearly." },
  { title: "Apply", detail: "Choose the openings you are ready for, and apply yourself." },
] as const;

function FinalChecklist() {
  const id = useId();
  const { state, dispatch } = useInterviewPrepSession();
  const done = APPLY_CHECKLIST.filter((_, i) => state.applyChecklist[i]).length;
  return (
    <SectionCard title="Final preparation checklist" description={`${done} of ${APPLY_CHECKLIST.length} ready. This checklist is for you; it is not saved and does not change your progress.`}>
      <ul className="space-y-2">
        {APPLY_CHECKLIST.map((item, i) => (
          <li key={item}>
            <label htmlFor={`${id}-${i}`} className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-tint">
              <input id={`${id}-${i}`} type="checkbox" checked={Boolean(state.applyChecklist[i])} onChange={() => dispatch({ type: "toggleApplyCheck", index: i })} className="mt-0.5 size-4 shrink-0 accent-primary" />
              {item}
            </label>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

/** "On this page" (UX-M7): the step's own sections, in page order. */
const SECTIONS = [ABOUT_SECTION, { id: "how", label: "How to apply" }, { id: "phase1", label: "Your Phase 1 companies and listings" }, { id: "checklist", label: "Before you apply" }];

function Apply() {
  const { state } = useInterviewPrepSession();
  const p = progressOf(state.questions);
  return (
    <StepLayout sections={SECTIONS}>
      <StepIntro step="apply" />
      <div className="space-y-12">
        <Block id="how" title="How to apply" description="You apply yourself, one employer at a time.">
          <ol className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {HOW_TO_APPLY.map((h, i) => (
              <li key={h.title} className="flex min-w-0 gap-3 rounded-2xl border bg-white p-4 shadow-card">
                <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="font-semibold">{h.title}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{h.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </Block>
        <Block id="phase1" title="Your Phase 1 companies and listings" description="The real opportunities from your Phase 1 Core Skills research.">
          <Phase1Snapshot heading="Your Phase 1 Core Skills research" />
          <ListingsBrowser />
        </Block>
        <Note>
          Your Phase 1 listings do not include application links. Apply through the employer&apos;s careers page or the job site where you found each listing. Technetics does not apply on
          your behalf, and preparation does not guarantee an interview or a job offer.
        </Note>
        <Block id="checklist" title="Before you apply">
          {state.questions ? (
            <p className="flex items-center gap-2 text-sm">
              <CheckCircle2 aria-hidden="true" className={p.met ? "size-4 text-success" : "size-4 text-muted-foreground"} />
              {p.met
                ? `You have marked ${p.prepared} of ${PREPARED_TARGET.total} questions as prepared.`
                : `You have marked ${p.prepared} of ${PREPARED_TARGET.total} questions as prepared. Keep preparing: ${PREPARED_TARGET.min} are needed for Phase 4.`}
            </p>
          ) : null}
          <FinalChecklist />
        </Block>
        <section aria-labelledby="ppa" className="rounded-2xl border border-primary/15 bg-gradient-to-br from-surface-tint via-white to-white p-5 text-center shadow-card sm:p-8">
          <h2 id="ppa" className="font-heading text-2xl font-semibold sm:text-3xl">
            Prepare. Practise. Apply.
          </h2>
          <ol className="mt-5 grid grid-cols-1 gap-3 text-left md:grid-cols-3">
            {PLAN.map((pl, i) => (
              <li key={pl.title} className="min-w-0 rounded-2xl border bg-white p-4">
                <p className="text-eyebrow text-primary">{i + 1}</p>
                <p className="mt-1 font-semibold">{pl.title}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{pl.detail}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>
      <StepFooter step="apply" />
    </StepLayout>
  );
}

export default function InterviewPrepApplyPage() {
  const s = ipStep("apply");
  return (
    <InterviewPrepPage title={s.title} description="Section B of Phase 4 · Interview Preparation">
      {() => <Apply />}
    </InterviewPrepPage>
  );
}
