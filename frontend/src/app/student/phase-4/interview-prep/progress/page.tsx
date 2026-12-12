"use client";

import Link from "next/link";
import { useId, useState, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight, Lock, PlayCircle, Search, X } from "lucide-react";
import { cn } from "cn";
import { IP_RESOURCES, PREPARATION_AREAS, PREPARED_TARGET, QUESTION_STATUSES, ipStep, type CategoryKey, type StatusKey } from "@/components/phase4/interview-prep/content";
import { isLocked, progressOf, useInterviewPrepSession, type Progress, type TrackedQuestion } from "@/components/phase4/interview-prep/session";
import { ABOUT_SECTION, Block, InterviewPrepPage, NeedsStep, Note, type PageSection, PreparedMeter, STATUS_STYLE, StatusBadge, StatusCounts, StepFooter, StepIntro, StepLayout } from "@/components/phase4/interview-prep/ui";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { SectionCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Questions per page (UX §3.3.2): 25 on desktop (at least 1024 px wide), 10 on smaller screens, plus "Show all".
 */
const PAGE_SIZE = { desktop: 25, mobile: 10 } as const;
const DESKTOP_QUERY = "(min-width: 1024px)";

function subscribeDesktop(onChange: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia(DESKTOP_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
/** True on desktop widths. Without `matchMedia` (server render, old browsers) the desktop size is used. */
function isDesktop() {
  return typeof window === "undefined" || !window.matchMedia ? true : window.matchMedia(DESKTOP_QUERY).matches;
}
function useDesktop(): boolean {
  return useSyncExternalStore(subscribeDesktop, isDesktop, () => true);
}

const CHECKPOINTS = [
  { title: "Target job understood", detail: "You know your target job title, and the job description if you have one." },
  { title: "100 questions generated", detail: "You have exactly 100 questions from your AI tool, with no answers." },
  { title: "Preparation across all categories", detail: `Technical, scenario-based, project-related and behavioural questions: ${PREPARATION_AREAS.length} categories.` },
  { title: "Final revision", detail: "Before each interview, revise your weakest questions." },
] as const;

function Summary({ p }: { p: Progress }) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.3fr_1fr]">
      <SectionCard title="Your preparation">
        <div className="space-y-4">
          <PreparedMeter progress={p} />
          <StatusCounts progress={p} />
        </div>
      </SectionCard>
      <SectionCard title="At a glance">
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div className="min-w-0 rounded-xl border bg-white px-3 py-2">
            <dt className="text-xs text-muted-foreground">Total questions</dt>
            <dd className="font-heading text-xl font-semibold">{p.total}</dd>
          </div>
          <div className="min-w-0 rounded-xl border bg-white px-3 py-2">
            <dt className="text-xs text-muted-foreground">Prepared</dt>
            <dd className="font-heading text-xl font-semibold">{p.percent}%</dd>
          </div>
          <div className="min-w-0 rounded-xl border bg-white px-3 py-2">
            <dt className="text-xs text-muted-foreground">Not yet prepared</dt>
            <dd className="font-heading text-xl font-semibold">{p.remaining}</dd>
          </div>
          <div className="min-w-0 rounded-xl border bg-white px-3 py-2">
            <dt className="text-xs text-muted-foreground">More needed to reach {PREPARED_TARGET.min}</dt>
            <dd className="font-heading text-xl font-semibold">{p.toTarget}</dd>
          </div>
        </dl>
        <p className="mt-3 text-xs text-muted-foreground">Having the questions is not the same as being prepared. Only questions you mark Prepared count.</p>
      </SectionCard>
    </div>
  );
}

function CategoryProgress({ p }: { p: Progress }) {
  return (
    <SectionCard title="Progress by category" description="A guide to where you need more work. There is no requirement per category.">
      <ul className="space-y-3" aria-label="Progress by category">
        {p.byCategory.map((c) => {
          const pct = c.total ? Math.round((100 * c.prepared) / c.total) : 0;
          return (
            <li key={c.key ?? "none"} className="space-y-1">
              <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <span className="font-medium">{c.title}</span>
                <span className="text-muted-foreground">
                  {c.prepared} of {c.total} prepared{c.inProgress ? ` · ${c.inProgress} in progress` : ""}
                </span>
              </p>
              <div role="progressbar" aria-label={`${c.title}: prepared`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-2 w-full overflow-hidden rounded-full bg-sky">
                <div className="h-full rounded-full bg-gradient-to-r from-sky-strong to-primary" style={{ width: `${pct}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}

function StatusPicker({ q, onPick }: { q: TrackedQuestion; onPick: (s: StatusKey) => void }) {
  const id = useId();
  return (
    <fieldset>
      <legend className="sr-only">Status of question {q.number}</legend>
      <div className="flex flex-wrap gap-2">
        {QUESTION_STATUSES.map((s) => {
          const checked = q.status === s.key;
          return (
            <label
              key={s.key}
              htmlFor={`${id}-${s.key}`}
              className={cn(
                "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-3 text-sm font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring sm:min-h-9",
                checked ? STATUS_STYLE[s.key] : "border-border bg-white text-muted-foreground hover:border-primary/35",
              )}
            >
              <input id={`${id}-${s.key}`} type="radio" name={`${id}-status`} value={s.key} checked={checked} onChange={() => onPick(s.key)} className="size-4 accent-primary" />
              {s.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function QuestionCard({ q, onStatus }: { q: TrackedQuestion; onStatus: (q: TrackedQuestion, s: StatusKey) => void }) {
  const id = useId();
  const { dispatch } = useInterviewPrepSession();
  return (
    <li className="min-w-0 rounded-2xl border bg-white px-4 py-3 shadow-card" aria-labelledby={`${id}-q`}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <p id={`${id}-q`} className="min-w-0 pt-1.5 text-sm break-words">
          <span className="font-heading mr-1.5 font-semibold">Q{q.number}</span>
          {q.text}
        </p>
        <label htmlFor={`${id}-cat`} className="sr-only">
          Category of question {q.number}
        </label>
        <select
          id={`${id}-cat`}
          value={q.category ?? ""}
          onChange={(e) => dispatch({ type: "setCategory", number: q.number, category: (e.target.value || null) as CategoryKey | null })}
          className="h-9 w-fit shrink-0 rounded-full border border-input bg-white px-3 text-xs font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <option value="">Not categorised</option>
          {PREPARATION_AREAS.map((a) => (
            <option key={a.key} value={a.key}>
              {a.title}
            </option>
          ))}
        </select>
      </div>
      <div className="mt-2">
        <StatusPicker q={q} onPick={(s) => onStatus(q, s)} />
      </div>
    </li>
  );
}

interface PagerProps {
  shown: number;
  pageSize: number;
  pages: number;
  current: number;
  first: number;
  last: number;
  showAll: boolean;
  setPage: (i: number) => void;
  toggleShowAll: () => void;
}

const positionText = ({ showAll, shown, first, last, current, pages }: PagerProps) =>
  showAll ? `Showing all ${shown} questions` : `Questions ${first}–${last} of ${shown} · page ${current + 1} of ${pages}`;

function PrevNext({ current, pages, setPage }: Pick<PagerProps, "current" | "pages" | "setPage">) {
  return (
    <>
      <Button type="button" size="sm" variant="outline" className="min-h-11 sm:min-h-9" disabled={current === 0} onClick={() => setPage(current - 1)}>
        <ChevronLeft aria-hidden="true" /> Previous page
      </Button>
      <Button type="button" size="sm" variant="outline" className="min-h-11 sm:min-h-9" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
        Next page <ChevronRight aria-hidden="true" />
      </Button>
    </>
  );
}

/**
 * Above the list (UX-M4): where you are, Previous / Next and Show all, so a student can page without
 * scrolling to the end of the list. Not a live region (the pager below the list announces changes).
 */
function TopPager(props: PagerProps) {
  return (
    <nav aria-label="Question list pages (top)" className="flex flex-col gap-2 rounded-2xl border bg-white px-3 py-2 shadow-card sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-muted-foreground">{positionText(props)}</p>
      <div className="flex flex-wrap items-center gap-2">
        {props.showAll ? null : <PrevNext {...props} />}
        <Button type="button" size="sm" variant="ghost" className="text-primary underline underline-offset-2" onClick={props.toggleShowAll}>
          {props.showAll ? `Show ${props.pageSize} per page` : `Show all ${props.shown}`}
        </Button>
      </div>
    </nav>
  );
}

/**
 * Below the list: on desktop a button for each page; on smaller screens (10 per page) Previous / Next and a
 * page list instead of ten buttons. Show all is on both.
 */
function BottomPager(props: PagerProps & { desktop: boolean }) {
  const id = useId();
  const { showAll, pages, current, setPage, desktop } = props;
  return (
    <nav aria-label="Question pages" className="flex flex-col gap-3 rounded-2xl border bg-white p-3 shadow-card sm:flex-row sm:items-center sm:justify-between">
      <p aria-live="polite" className="text-sm text-muted-foreground">
        {positionText(props)}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {showAll ? null : desktop ? (
          Array.from({ length: pages }, (_, i) => (
            <Button
              key={i}
              type="button"
              size="sm"
              className="min-w-11"
              variant={i === current ? "default" : "outline"}
              aria-current={i === current ? "page" : undefined}
              aria-label={`Page ${i + 1}`}
              onClick={() => setPage(i)}
            >
              {i + 1}
            </Button>
          ))
        ) : (
          <>
            <PrevNext {...props} />
            <label htmlFor={`${id}-page`} className="sr-only">
              Go to page
            </label>
            <select
              id={`${id}-page`}
              value={current}
              onChange={(e) => setPage(Number(e.target.value))}
              className="h-11 rounded-lg border border-input bg-white px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {Array.from({ length: pages }, (_, i) => (
                <option key={i} value={i}>
                  Page {i + 1} of {pages}
                </option>
              ))}
            </select>
          </>
        )}
        <Button type="button" size="sm" variant="ghost" className="text-primary underline underline-offset-2" onClick={props.toggleShowAll}>
          {showAll ? `Show ${props.pageSize} per page` : `Show all ${props.shown}`}
        </Button>
      </div>
    </nav>
  );
}

function Tracker() {
  const id = useId();
  const { state, dispatch } = useInterviewPrepSession();
  const qs = state.questions!;
  const p = progressOf(qs);
  const [status, setStatus] = useState<StatusKey | "all">("all");
  const [category, setCategory] = useState<CategoryKey | "none" | "all">("all");
  const [search, setSearch] = useState("");
  // The first question shown (not a page number), so switching between 10 and 25 per page keeps the same
  // questions in view.
  const [start, setStart] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const desktop = useDesktop();
  const pageSize = desktop ? PAGE_SIZE.desktop : PAGE_SIZE.mobile;
  const [pending, setPending] = useState<TrackedQuestion | null>(null);
  const locked = isLocked(state);

  const term = search.trim().toLowerCase();
  const shown = qs.filter(
    (q) =>
      (status === "all" || q.status === status) &&
      (category === "all" || (category === "none" ? q.category === null : q.category === category)) &&
      (!term || q.text.toLowerCase().includes(term)),
  );
  const pages = Math.max(1, Math.ceil(shown.length / pageSize));
  const current = Math.min(Math.floor(start / pageSize), pages - 1);
  const setPage = (i: number) => setStart(i * pageSize);
  const visible = showAll ? shown : shown.slice(current * pageSize, (current + 1) * pageSize);
  const first = showAll ? 1 : current * pageSize + 1;
  const last = first + visible.length - 1;
  const filtered = status !== "all" || category !== "all" || term !== "";
  const clear = () => {
    setStatus("all");
    setCategory("all");
    setSearch("");
    setStart(0);
  };
  const onStatus = (q: TrackedQuestion, s: StatusKey) => {
    // The first Prepared in the set locks replacement for good (UX §3.3.2): confirm it once.
    if (s === "prepared" && !locked) setPending(q);
    else dispatch({ type: "setStatus", number: q.number, status: s });
  };
  const pager: PagerProps = { shown: shown.length, pageSize, pages, current, first, last, showAll, setPage, toggleShowAll: () => setShowAll((v) => !v) };
  const counts: Record<StatusKey | "all", number> = { all: p.total, not_started: p.notStarted, in_progress: p.inProgress, prepared: p.prepared };

  return (
    <div className="space-y-6">
      <div id="your-preparation" className="scroll-mt-24">
        <Summary p={p} />
      </div>
      <CategoryProgress p={p} />
      {locked ? (
        <p className="flex items-start gap-2 rounded-lg border bg-white px-3 py-2 text-sm text-muted-foreground">
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" /> You have started preparing, so this question set is locked and cannot be replaced.
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          Want a different list?{" "}
          <Link href={ipStep("questions").href} className="font-medium text-primary underline underline-offset-2">
            Replace all questions in Step 4
          </Link>{" "}
          (possible until you mark your first question Prepared).
        </p>
      )}

      <section id="your-questions" aria-labelledby={`${id}-list`} className="scroll-mt-24 space-y-4">
        <h2 id={`${id}-list`} className="font-heading text-xl font-semibold">
          Your 100 questions
        </h2>
        <div className="space-y-3 rounded-2xl border bg-white p-4 shadow-card">
          <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2">
            {(["all", ...QUESTION_STATUSES.map((s) => s.key)] as const).map((k) => (
              <Button
                key={k}
                type="button"
                size="sm"
                variant={status === k ? "default" : "outline"}
                aria-pressed={status === k}
                onClick={() => {
                  setStatus(k);
                  setStart(0);
                }}
              >
                {k === "all" ? "All" : QUESTION_STATUSES.find((s) => s.key === k)!.label} ({counts[k]})
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-cat`}>Category</Label>
              <select
                id={`${id}-cat`}
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value as typeof category);
                  setStart(0);
                }}
                className="h-11 w-full rounded-lg border border-input bg-white px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <option value="all">All categories ({p.total})</option>
                {p.byCategory.map((c) => (
                  <option key={c.key ?? "none"} value={c.key ?? "none"}>
                    {c.title} ({c.total})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-search`}>Search your questions</Label>
              <div className="relative">
                <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id={`${id}-search`}
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setStart(0);
                  }}
                  className="h-11 pl-9"
                  placeholder="For example, SQL"
                />
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p role="status" aria-live="polite" className="text-muted-foreground">
              Showing {shown.length} of {p.total}
            </p>
            {filtered ? (
              <Button type="button" variant="ghost" size="sm" onClick={clear}>
                <X aria-hidden="true" /> Clear filters
              </Button>
            ) : null}
          </div>
        </div>

        {pages > 1 ? <TopPager {...pager} /> : null}
        {shown.length === 0 ? (
          <div role="status" className="rounded-2xl border border-dashed border-border-strong bg-white px-5 py-6 text-sm">
            <p className="font-semibold">No questions match these filters.</p>
            <Button type="button" variant="outline" size="sm" className="mt-3" onClick={clear}>
              Clear filters
            </Button>
          </div>
        ) : (
          <ul className="space-y-3" aria-label="Questions">
            {visible.map((q) => (
              <QuestionCard key={q.number} q={q} onStatus={onStatus} />
            ))}
          </ul>
        )}
        {pages > 1 ? <BottomPager {...pager} desktop={desktop} /> : null}
      </section>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(o) => (o ? null : setPending(null))}
        title="Mark your first question as prepared?"
        description="After this, your question set can't be replaced. You can still change statuses at any time."
        confirmLabel="Mark as prepared"
        onConfirm={() => {
          if (pending) dispatch({ type: "setStatus", number: pending.number, status: "prepared" });
          setPending(null);
        }}
      />
    </div>
  );
}

function ProgressStep() {
  const { state } = useInterviewPrepSession();
  /** "On this page" (UX-M7): the tracker's sections appear once there are questions to track. */
  const sections: PageSection[] = [
    ABOUT_SECTION,
    ...(state.questions
      ? [
          { id: "your-preparation", label: "Your preparation" },
          { id: "your-questions", label: "Your 100 questions" },
        ]
      : []),
    { id: "statuses", label: "How each question is tracked" },
    { id: "checkpoints", label: "Your preparation checkpoints" },
  ];
  return (
    <StepLayout sections={sections}>
      <StepIntro step="progress" />
      <div className="space-y-12">
        <Note tone="warning">
          Progress is not saved in this preview. It is kept in this browser tab only and resets when you refresh the page.
        </Note>
        {state.questions ? (
          <Tracker />
        ) : (
          <NeedsStep step="questions" title="Use your 100 questions first">
            Generate exactly 100 questions with your AI tool (Step 3), then check them and use them in Step 4. Tracking starts there.
          </NeedsStep>
        )}
        <Block id="statuses" title="How each question is tracked" description="You choose the status of each question yourself.">
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {QUESTION_STATUSES.map((s) => (
              <li key={s.key} className="min-w-0 rounded-2xl border bg-white p-4 shadow-card">
                <StatusBadge status={s.key} />
                <p className="mt-2 text-sm text-muted-foreground">{s.detail}</p>
              </li>
            ))}
          </ul>
          <SectionCard>
            <p className="text-sm leading-relaxed">
              Marking at least {PREPARED_TARGET.min} of your {PREPARED_TARGET.total} questions as Prepared is part of completing Phase 4. Prepared is your own honest judgement: mark a question
              prepared only when you can answer it clearly in your own words.
            </p>
          </SectionCard>
        </Block>
        <Block id="checkpoints" title="Your preparation checkpoints" description="Use these to plan your work. They are a guide, not extra requirements.">
          <ol className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {CHECKPOINTS.map((c, i) => (
              <li key={c.title} className="flex min-w-0 gap-3 rounded-2xl border bg-white p-4 shadow-card">
                <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="font-semibold">{c.title}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{c.detail}</p>
                </div>
              </li>
            ))}
          </ol>
          <Link href={IP_RESOURCES} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary underline underline-offset-2">
            <PlayCircle aria-hidden="true" className="size-4" /> Learning resources (videos)
          </Link>
        </Block>
      </div>
      <StepFooter step="progress" />
    </StepLayout>
  );
}

export default function InterviewPrepProgressPage() {
  const s = ipStep("progress");
  return (
    <InterviewPrepPage title={s.title} description="Section B of Phase 4 · Interview Preparation">
      {() => <ProgressStep />}
    </InterviewPrepPage>
  );
}
