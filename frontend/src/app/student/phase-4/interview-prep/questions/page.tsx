"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { ArrowRight, Check, CircleAlert, ListChecks, Lock, Upload } from "lucide-react";
import { cn } from "cn";
import { MAX_PASTE_CHARS, PREPARATION_AREAS, PREPARED_TARGET, QUESTION_CHECKLIST, categoryTitle, ipStep } from "@/components/phase4/interview-prep/content";
import { parseQuestionList, type ParsedList } from "@/components/phase4/interview-prep/question-check";
import { isLocked, progressOf, useInterviewPrepSession } from "@/components/phase4/interview-prep/session";
import { ABOUT_SECTION, Block, CentralRule, InterviewPrepPage, NeedsStep, Note, ResetHint, StepFooter, StepIntro, StepLayout } from "@/components/phase4/interview-prep/ui";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { SectionCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/** The student's own checklist for the AI tool's reply (kept in this tab only). */
function Checklist() {
  const id = useId();
  const { state, dispatch } = useInterviewPrepSession();
  const done = QUESTION_CHECKLIST.filter((_, i) => state.questionChecklist[i]).length;
  return (
    <SectionCard title="Question-generation checklist" description={`${done} of ${QUESTION_CHECKLIST.length} checked. Tick each item when it is true for your list.`}>
      <ul className="space-y-2">
        {QUESTION_CHECKLIST.map((item, i) => (
          <li key={item}>
            <label htmlFor={`${id}-${i}`} className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-tint">
              <input id={`${id}-${i}`} type="checkbox" checked={Boolean(state.questionChecklist[i])} onChange={() => dispatch({ type: "toggleQuestionCheck", index: i })} className="mt-0.5 size-4 shrink-0 accent-primary" />
              {item}
            </label>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-muted-foreground">If the reply is not right, ask the AI tool again: &ldquo;Give me exactly 100 interview questions only, with no answers.&rdquo;</p>
    </SectionCard>
  );
}

function problemsOf(r: ParsedList): string[] {
  const out: string[] = [];
  const n = r.questions.length;
  if (n !== PREPARED_TARGET.total) out.push(`We found ${n} question${n === 1 ? "" : "s"}. You need exactly ${PREPARED_TARGET.total}. Ask your AI tool for exactly ${PREPARED_TARGET.total} interview questions.`);
  if (r.answerLines.length) {
    const lines = r.answerLines.slice(0, 8).join(", ") + (r.answerLines.length > 8 ? " and others" : "");
    out.push(`${r.answerLines.length === 1 ? "Line" : "Lines"} ${lines} look like answers or explanations. Ask for questions only, then prepare the answers yourself.`);
  }
  for (const [a, b] of r.duplicates.slice(0, 5)) out.push(`Question ${b} is the same as question ${a}.`);
  if (r.duplicates.length > 5) out.push(`${r.duplicates.length - 5} more repeated questions.`);
  return out;
}

function Review({ list }: { list: ParsedList }) {
  const [all, setAll] = useState(false);
  const rows = all ? list.questions : list.questions.slice(0, 10);
  const uncategorised = list.questions.filter((q) => !q.category).length;
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[480px] text-left text-sm">
          <caption className="sr-only">Your questions, as read from the pasted list</caption>
          <thead className="bg-surface-tint text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="w-12 px-3 py-2 font-semibold">
                No.
              </th>
              <th scope="col" className="w-36 px-3 py-2 font-semibold">
                Category
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Question
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((q, i) => (
              <tr key={`${q.line}-${i}`} className="border-t align-top">
                <td className="px-3 py-2 font-medium">{i + 1}</td>
                <td className={cn("px-3 py-2", q.category ? "" : "text-muted-foreground")}>{categoryTitle(q.category)}</td>
                <td className="px-3 py-2 break-words">{q.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.questions.length > 10 ? (
        <Button type="button" variant="outline" size="sm" onClick={() => setAll((v) => !v)} aria-expanded={all}>
          {all ? "Show the first 10" : `Show all ${list.questions.length}`}
        </Button>
      ) : null}
      {uncategorised ? (
        <p className="text-xs text-muted-foreground">
          {uncategorised} question{uncategorised === 1 ? " has" : "s have"} no category. Category labels or headings in the list are read automatically; you can also set categories in Step 6.
        </p>
      ) : null}
    </div>
  );
}

/** Paste, check and review the AI tool's list, then use it for tracking. Runs in the browser only. */
function QuestionImport() {
  const id = useId();
  const { state, dispatch } = useInterviewPrepSession();
  const [text, setText] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const list = useMemo(() => parseQuestionList(text), [text]);
  const problems = problemsOf(list);
  const empty = text.trim() === "";
  const valid = !empty && problems.length === 0;
  const locked = isLocked(state);
  const p = progressOf(state.questions);

  if (state.questions && !replacing) {
    return (
      <SectionCard>
        <div className="space-y-3">
          <p className="flex items-center gap-2 font-semibold">
            <Check aria-hidden="true" className="size-5 text-success" /> {PREPARED_TARGET.total} questions ready
          </p>
          <p className="text-sm text-muted-foreground">
            {p.prepared} prepared · {p.inProgress} in progress · {p.notStarted} not started.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button asChild>
              <Link href={ipStep("progress").href}>
                Track them in Step 6 <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
            {locked ? null : (
              <Button type="button" variant="outline" onClick={() => setReplacing(true)}>
                Replace with a new list
              </Button>
            )}
          </div>
          {locked ? (
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" /> You have started preparing, so this question set is locked and cannot be replaced.
            </p>
          ) : null}
        </div>
      </SectionCard>
    );
  }

  const use = () => {
    dispatch({ type: "importQuestions", questions: list.questions.map((q) => ({ text: q.text, category: q.category })) });
    setText("");
    setReplacing(false);
  };

  return (
    <SectionCard>
      <div className="space-y-3">
        {replacing ? <Note tone="warning">Using a new list replaces your current 100 questions and their statuses.</Note> : null}
        <p className="text-sm leading-relaxed text-muted-foreground">
          Paste the full reply from your AI tool. Keep one question per line; numbers and category labels are fine. This check runs on your device only: your questions are not saved or sent anywhere.
        </p>
        <Label htmlFor={`${id}-paste`}>Questions from your AI tool</Label>
        <Textarea
          id={`${id}-paste`}
          value={text}
          maxLength={MAX_PASTE_CHARS}
          onChange={(e) => setText(e.target.value)}
          rows={12}
          className="max-h-[22rem] overflow-y-auto font-mono text-[13px]"
          aria-describedby={`${id}-result ${id}-limit`}
          placeholder={"Technical\n1. What is the difference between INNER JOIN and LEFT JOIN?\n2. …"}
        />
        <p id={`${id}-limit`} className="text-xs text-muted-foreground">
          {text.length.toLocaleString("en-IN")} / {MAX_PASTE_CHARS.toLocaleString("en-IN")} characters.
          {text.length >= MAX_PASTE_CHARS ? " The list is at the limit; anything longer was cut off." : ""}
        </p>
        <div id={`${id}-result`} role="status" aria-live="polite">
          {empty ? (
            <p className="text-sm text-muted-foreground">Paste your list to check it.</p>
          ) : valid ? (
            <p className="flex items-center gap-2 rounded-lg border border-success/30 bg-success-bg px-3 py-2 text-sm font-medium">
              <Check aria-hidden="true" className="size-4 text-success" /> About 100 questions detected, and no answers. Review them below, then use them in Step 6.
            </p>
          ) : (
            <div className="space-y-1 rounded-lg border border-warning/30 bg-warning-bg px-3 py-2 text-sm">
              <p className="flex items-center gap-1.5 font-medium">
                <CircleAlert aria-hidden="true" className="size-4 text-warning" /> About {list.questions.length} question{list.questions.length === 1 ? "" : "s"} detected.
              </p>
              <ul className="list-disc space-y-0.5 pl-5">
                {problems.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
        {!state.target ? (
          <NeedsStep step="target" title="Add your target job before using your questions">
            A job title is enough. You can still check your list here.
          </NeedsStep>
        ) : null}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button
            type="button"
            disabled={!valid || !state.target}
            onClick={() => (state.questions ? setConfirmOpen(true) : use())}
          >
            <Upload aria-hidden="true" /> Use these 100 questions in Step 6
          </Button>
          {replacing ? (
            <Button type="button" variant="ghost" onClick={() => setReplacing(false)}>
              Cancel
            </Button>
          ) : null}
        </div>
        {!empty && list.questions.length ? <div className="border-t pt-4"><Review list={list} /></div> : null}
        <ResetHint />
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title={`Replace all ${PREPARED_TARGET.total} questions?`}
          description={`This removes your current questions${p.inProgress ? ` and ${p.inProgress} "In Progress" status${p.inProgress === 1 ? "" : "es"}` : ""}. This cannot be undone.`}
          confirmLabel="Replace questions"
          destructive
          onConfirm={() => {
            use();
            setConfirmOpen(false);
          }}
        />
      </div>
    </SectionCard>
  );
}

/** "On this page" (UX-M7): the step's own sections, in page order. */
const SECTIONS = [ABOUT_SECTION, { id: "central-rule", label: "The central rule" }, { id: "check", label: "Review your questions" }, { id: "areas", label: "The four preparation categories" }, { id: "checklist", label: "Before you continue" }];

function Questions() {
  return (
    <StepLayout sections={SECTIONS}>
      <StepIntro step="questions" />
      <div className="space-y-12">
        <section aria-labelledby="exact-100" className="rounded-2xl border-2 border-primary bg-primary-soft/50 px-5 py-5 text-center shadow-card sm:px-6">
          <p id="exact-100" className="font-heading text-lg font-bold tracking-wide text-primary uppercase sm:text-xl">
            Generate exactly 100 interview questions — questions only, no answers.
          </p>
          <p className="mt-2 text-sm text-foreground">The AI tool should write questions that match your target job and, if you gave one, your job description.</p>
        </section>
        <CentralRule />
        <Block id="check" title="Review your questions" description={<><ListChecks aria-hidden="true" className="mr-1 inline size-4 text-primary" />Paste the AI tool&apos;s list to check that it has exactly 100 questions and no answers.</>}>
          <QuestionImport />
        </Block>
        <Block id="areas" title="The four preparation categories" description="Your 100 questions should cover these categories.">
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {PREPARATION_AREAS.map((a) => (
              <li key={a.key} className="min-w-0 rounded-2xl border bg-white p-4 shadow-card">
                <p className="font-semibold">{a.title}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{a.detail}</p>
              </li>
            ))}
          </ul>
          <Note>How many questions to include from each category will be confirmed by Technetics. Until then, aim for a balanced mix that fits your target job.</Note>
        </Block>
        <Block id="checklist" title="Before you continue">
          <Checklist />
        </Block>
      </div>
      <StepFooter step="questions" />
    </StepLayout>
  );
}

export default function InterviewPrepQuestionsPage() {
  const s = ipStep("questions");
  return (
    <InterviewPrepPage title={s.title} description="Section B of Phase 4 · Interview Preparation">
      {() => <Questions />}
    </InterviewPrepPage>
  );
}
