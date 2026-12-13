"use client";

import Link from "next/link";
import { Fragment } from "react";
import { PHASE4A_LINKS, PREPARE_STEPS } from "@/components/phase4/interview-prep/content";
import { Block, InterviewPrepPage, Note, NumberedList, StepFooter, StepHeader } from "@/components/phase4/interview-prep/ui";

function Step4() {
  return (
    <>
      <StepHeader step="prepare" />
      <div className="space-y-8">
        <Block id="how" title="How to prepare" description="Work through your 100 questions at your own pace, outside the platform.">
          <NumberedList
            label="How to prepare for your interview"
            items={PREPARE_STEPS.map((s) => (
              <Fragment key={s.title}>
                <span className="font-semibold">{s.title}.</span> <span className="text-muted-foreground">{s.detail}</span>
              </Fragment>
            ))}
          />
        </Block>
        <Note>
          Aim to understand each answer, not to memorise it. Practise speaking with the timer and voice recorder in{" "}
          <Link href={PHASE4A_LINKS.speaking} className="font-medium text-primary underline underline-offset-2">
            Section A · Speaking practice
          </Link>
          , and use your{" "}
          <Link href={PHASE4A_LINKS.projectStories} className="font-medium text-primary underline underline-offset-2">
            project stories
          </Link>{" "}
          for project questions.
        </Note>
      </div>
      <StepFooter step="prepare" />
    </>
  );
}

export default function InterviewPrepPreparePage() {
  return (
    <InterviewPrepPage title="Step 4 · Prepare for Your Interview" crumb="Step 4 · Prepare" description="Study, understand and practise your own answers.">
      {() => <Step4 />}
    </InterviewPrepPage>
  );
}
