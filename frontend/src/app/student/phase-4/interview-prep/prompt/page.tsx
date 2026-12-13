"use client";

import { PROMPT_INSTRUCTIONS, buildMasterPrompt } from "@/components/phase4/interview-prep/content";
import { Block, CopyButton, InterviewPrepPage, JobSummary, Note, NumberedList, StepFooter, StepHeader } from "@/components/phase4/interview-prep/ui";
import type { Phase4Overview } from "@/lib/api/phase4";

function Step3({ data }: { data: Phase4Overview }) {
  const job = data.interview_job;
  const prompt = buildMasterPrompt(job ?? { role: "", company: "", description: "", details: "" });
  return (
    <>
      <StepHeader step="prompt" />
      <div className="space-y-8">
        <JobSummary job={job} />
        <Block id="master-prompt" title="Your Master Prompt" description="Your saved job details are filled in below. The prompt asks for exactly 100 questions, with no answers.">
          <div className="rounded-2xl border bg-white shadow-card">
            <pre
              tabIndex={0}
              aria-label="Master Prompt text"
              className="max-h-[28rem] overflow-auto rounded-t-2xl bg-surface-tint/50 px-4 py-4 font-mono text-[13px] leading-relaxed whitespace-pre-wrap break-words text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {prompt}
            </pre>
            <div className="flex flex-col gap-2 border-t px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-muted-foreground">Copying puts the prompt on your clipboard only. Nothing is sent anywhere.</p>
              <CopyButton text={prompt} label="Copy Master Prompt" copiedMessage="Master Prompt copied. Paste it into your LLM chat." className="shrink-0" />
            </div>
          </div>
        </Block>
        <Block id="how" title="How to use it">
          <NumberedList label="How to use the Master Prompt" items={PROMPT_INSTRUCTIONS} />
        </Block>
        <Note>
          The platform never receives your questions. Keep them in your LLM chat or your own notes, then return here and continue with Step 4.
        </Note>
      </div>
      <StepFooter step="prompt" />
    </>
  );
}

export default function InterviewPrepPromptPage() {
  return (
    <InterviewPrepPage title="Step 3 · Generate Your 100 Interview Questions" crumb="Step 3 · 100 questions" description="Copy the Master Prompt and paste it into your LLM.">
      {(data) => <Step3 data={data} />}
    </InterviewPrepPage>
  );
}
