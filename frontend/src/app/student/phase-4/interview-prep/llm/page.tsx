"use client";

import { ExternalLink } from "lucide-react";
import { AI_TOOLS, LLM_INSTRUCTIONS, LLM_PRIVACY } from "@/components/phase4/interview-prep/content";
import { Block, InterviewPrepPage, Note, NumberedList, StepFooter, StepHeader } from "@/components/phase4/interview-prep/ui";
import { Button } from "@/components/ui/button";

function Step2() {
  return (
    <>
      <StepHeader step="llm" />
      <div className="space-y-8">
        <Block id="how" title="How to open your LLM">
          <NumberedList label="Steps to open your LLM" items={LLM_INSTRUCTIONS} />
        </Block>
        <Block id="choose" title="Choose one" description="Each button opens the tool's official website in a new tab. Use your own account.">
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="LLM options">
            {AI_TOOLS.map((t) => (
              <li key={t.key} className="flex min-w-0 flex-col gap-3 rounded-2xl border bg-white p-5 shadow-card">
                <div>
                  <p className="font-heading text-lg font-semibold">{t.name}</p>
                  <p className="text-sm text-muted-foreground">by {t.maker}</p>
                </div>
                <Button asChild variant="outline" className="mt-auto">
                  <a href={t.url} target="_blank" rel="noopener noreferrer">
                    Open {t.name} <ExternalLink aria-hidden="true" />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                </Button>
              </li>
            ))}
          </ul>
        </Block>
        <Note tone="warning">{LLM_PRIVACY}</Note>
      </div>
      <StepFooter step="llm" />
    </>
  );
}

export default function InterviewPrepLlmPage() {
  return (
    <InterviewPrepPage title="Step 2 · Open Your Preferred LLM" crumb="Step 2 · Open an LLM" description="Open ChatGPT, Claude or Gemini in a new tab.">
      {() => <Step2 />}
    </InterviewPrepPage>
  );
}
