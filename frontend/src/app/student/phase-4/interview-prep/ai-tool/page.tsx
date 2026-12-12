"use client";

import { useId } from "react";
import { Bot, ExternalLink } from "lucide-react";
import { cn } from "cn";
import { AI_TOOLS, AI_TOOL_STEPS, ipStep, jobDetailsText } from "@/components/phase4/interview-prep/content";
import { useInterviewPrepSession } from "@/components/phase4/interview-prep/session";
import { ABOUT_SECTION, AiPrivacyNote, Block, CentralRule, CopyButton, InterviewPrepPage, MasterPromptSlot, Note, StepFooter, StepIntro, StepLayout, TargetSummary } from "@/components/phase4/interview-prep/ui";
import { SectionCard } from "@/components/shared/page-header";

/** Choose an external AI tool. The choice is kept in this tab only; nothing is sent to any tool. */
function ToolChooser() {
  const id = useId();
  const { state, dispatch } = useInterviewPrepSession();
  return (
    <fieldset className="space-y-3">
      <legend className="sr-only">Choose an AI tool</legend>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {AI_TOOLS.map((t) => {
          const checked = state.tool === t.key;
          return (
            <div
              key={t.key}
              className={cn(
                "relative flex min-w-0 flex-col gap-3 rounded-2xl border bg-white p-4 shadow-card transition-[border-color,box-shadow] duration-150 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                checked ? "border-primary ring-1 ring-primary" : "hover:border-primary/35",
              )}
            >
              <label htmlFor={`${id}-${t.key}`} className="flex cursor-pointer items-start gap-3">
                <input
                  id={`${id}-${t.key}`}
                  type="radio"
                  name={`${id}-tool`}
                  value={t.key}
                  checked={checked}
                  onChange={() => dispatch({ type: "setTool", tool: t.key })}
                  className="mt-1 size-4 shrink-0 accent-primary"
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <Bot aria-hidden="true" className="size-4 text-primary" /> {t.name}
                  </span>
                  <span className="block text-sm text-muted-foreground">{t.maker}</span>
                </span>
              </label>
              {t.url ? (
                <a
                  href={t.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex w-fit items-center gap-1 text-sm font-medium text-primary underline underline-offset-2"
                >
                  Open {t.name} <ExternalLink aria-hidden="true" className="size-3.5" />
                  <span className="sr-only">(official website, opens in a new tab)</span>
                </a>
              ) : (
                <p className="text-sm text-muted-foreground">Use any other AI tool you trust. Follow the same steps.</p>
              )}
            </div>
          );
        })}
      </div>
      <p role="status" aria-live="polite" className="text-sm">
        {state.tool ? (
          <>
            You chose <strong>{AI_TOOLS.find((t) => t.key === state.tool)!.name}</strong>. You can change this at any time.
          </>
        ) : (
          <span className="text-muted-foreground">Choose the tool you will use. Any of them works the same way.</span>
        )}
      </p>
    </fieldset>
  );
}

/** "On this page" (UX-M7): the step's own sections, in page order. */
const SECTIONS = [ABOUT_SECTION, { id: "choose", label: "Choose your AI tool" }, { id: "how", label: "How to use it" }, { id: "details", label: "Your job details" }, { id: "master-prompt", label: "The Technetics Master Prompt" }];

function AiTool() {
  const { state } = useInterviewPrepSession();
  const t = state.target;
  return (
    <StepLayout sections={SECTIONS}>
      <StepIntro step="ai_tool" />
      <div className="space-y-12">
        <Block id="choose" title="Choose your AI tool" description="Technetics does not generate the questions for you, and nothing is sent to an AI tool from this platform. Each link opens the tool's official website.">
          <ToolChooser />
        </Block>
        <Block id="how" title="How to use it">
          <SectionCard>
            <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed marker:font-semibold marker:text-primary">
              {AI_TOOL_STEPS.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ol>
          </SectionCard>
        </Block>
        <Block id="details" title="Your job details" description="Copy these into the AI tool together with the Master Prompt.">
          <TargetSummary />
          {t ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <CopyButton text={jobDetailsText(t.title, t.company, t.jd, t.extra)} label="Copy job details" />
              <p className="text-xs text-muted-foreground">Copies your job title{t.company ? ", company" : ""}{t.jd ? ", job description" : ""}{t.extra ? " and additional information" : ""} as text.</p>
            </div>
          ) : null}
          <AiPrivacyNote />
        </Block>
        <Block id="master-prompt" title="The Technetics Master Prompt" description="Copy this prompt exactly as it is shown, once Technetics has approved it.">
          <MasterPromptSlot />
          <Note>Until the approved prompt is available, Technetics has not published any prompt wording. Don&apos;t use prompts from other sources for this step.</Note>
        </Block>
        <CentralRule compact />
      </div>
      <StepFooter step="ai_tool" />
    </StepLayout>
  );
}

export default function InterviewPrepAiToolPage() {
  const s = ipStep("ai_tool");
  return (
    <InterviewPrepPage title={s.title} description="Section B of Phase 4 · Interview Preparation">
      {() => <AiTool />}
    </InterviewPrepPage>
  );
}
