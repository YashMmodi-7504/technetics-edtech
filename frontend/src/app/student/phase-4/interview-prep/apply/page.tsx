"use client";

import { Fragment } from "react";
import { Compass } from "lucide-react";
import { APPLY_CLOSING, APPLY_STEPS } from "@/components/phase4/interview-prep/content";
import { InterviewPrepPage, NumberedList, StepFooter, StepHeader } from "@/components/phase4/interview-prep/ui";

/** Step 5: instructions only. No company listings, filters or job cards; no extra API calls. */
function Step5() {
  return (
    <>
      <StepHeader step="apply" />
      <div className="space-y-6">
        <NumberedList
          label="How to explore companies and apply"
          items={APPLY_STEPS.map((s) => (
            <Fragment key={s.title}>
              <span className="block font-semibold text-foreground">{s.title}</span>
              <span className="mt-0.5 block text-muted-foreground">{s.detail}</span>
            </Fragment>
          ))}
        />
        <p className="flex items-start gap-3 rounded-2xl border border-primary/20 bg-surface-tint px-5 py-4 text-sm leading-relaxed text-foreground">
          <Compass aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" />
          {APPLY_CLOSING}
        </p>
      </div>
      <StepFooter step="apply" />
    </>
  );
}

export default function InterviewPrepApplyPage() {
  return (
    <InterviewPrepPage title="Step 5 · Explore Companies and Apply" crumb="Step 5 · Apply" description="Use your Core Skills research to explore opportunities and apply.">
      {() => <Step5 />}
    </InterviewPrepPage>
  );
}
