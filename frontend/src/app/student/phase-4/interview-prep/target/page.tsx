"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { ArrowRight, CheckCircle2, Eraser, Pencil, RotateCcw, Save, Star, Trash2 } from "lucide-react";
import { cn } from "cn";
import { EXAMPLE_ROLES, FIELD_LIMITS, STARTING_POINTS, ipStep, jobDetailsText } from "@/components/phase4/interview-prep/content";
import { useInterviewPrepSession, type TargetJob } from "@/components/phase4/interview-prep/session";
import { targetErrors } from "@/components/phase4/interview-prep/validation";
import { ABOUT_SECTION, Block, CopyButton, InterviewPrepPage, listingJdProblem, ListingPicker, Note, type Phase1ListingChoice, Phase1Snapshot, ResetHint, StepFooter, StepIntro, StepLayout, usePhase1ListingChoice } from "@/components/phase4/interview-prep/ui";
import { SectionCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { usePhase1Overview, type RoleListing } from "@/lib/api/phase1";

type StartingPoint = (typeof STARTING_POINTS)[number]["key"];

function startingPoint(title: string, company: string, jd: string): StartingPoint | null {
  if (jd.trim()) return "jd";
  if (company.trim()) return "company";
  if (title.trim()) return "title";
  return null;
}

/** How the job description is added (UX §3.1, O-3 and P-1): paste one, take it from a Phase 1 listing, or none. */
type JdMode = "paste" | "listing" | "title";

interface FormState {
  title: string;
  company: string;
  /** Text typed or pasted in "Paste a job description". Kept when another option is chosen. */
  jd: string;
  extra: string;
  mode: JdMode;
  /** The Phase 1 listing used in "Use one of my Phase 1 job listings", and its description if usable. */
  listing: TargetJob["fromListing"];
  listingJd: string;
}

const EMPTY: FormState = { title: "", company: "", jd: "", extra: "", mode: "paste", listing: null, listingJd: "" };

function initialFrom(t: TargetJob | null): FormState {
  if (!t) return EMPTY;
  const base = { ...EMPTY, title: t.title, company: t.company, jd: t.jd, extra: t.extra };
  return t.fromListing ? { ...base, mode: "listing", listing: t.fromListing, listingJd: t.jd } : base;
}

/** The job description that would be saved for the chosen option. */
const effectiveJd = (f: FormState) => (f.mode === "paste" ? f.jd : f.mode === "listing" ? f.listingJd : "");

const LISTING_REQUIRED = "Choose one of your Phase 1 job listings and select “Use this listing”, or choose another option.";

const pointDetail = (k: StartingPoint) => STARTING_POINTS.find((p) => p.key === k)!.detail;

/**
 * The one choice of how to start (UX-M2, DV-20): the three methods as radio cards. The explanations that
 * used to sit in a separate "Three ways to start" block are carried here, in the same words.
 */
const JD_MODES: { key: JdMode; label: string; hint: string; best?: boolean }[] = [
  { key: "paste", label: "Paste a job description", hint: pointDetail("jd"), best: true },
  { key: "listing", label: "Use one of my Phase 1 job listings", hint: "A real listing from your own research" },
  { key: "title", label: "Start with the job title only", hint: pointDetail("title") },
];

/** Why the listing option is not offered (no listings, still loading, or not loadable). */
function ListingUnavailable({ choice }: { choice: Phase1ListingChoice }) {
  if (choice.roles.isPending) return <p className="text-xs text-muted-foreground">Checking your Phase 1 job listings…</p>;
  if (choice.roles.error) {
    return (
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        Your Phase 1 job listings could not be loaded, so you can&apos;t choose one right now.
        <button type="button" onClick={() => void choice.roles.refetch()} className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-2">
          <RotateCcw aria-hidden="true" className="size-3" /> Try again
        </button>
      </p>
    );
  }
  return (
    <p className="text-xs text-muted-foreground">
      You have no Phase 1 job listings yet, so you can paste a job description or start with the job title. Your listings appear after your Phase 1 research PDF passes validation.{" "}
      <Link href="/student/phase-1" className="font-medium text-primary underline underline-offset-2">
        Open Phase 1 · Core Skills
      </Link>
    </p>
  );
}

function TargetForm({ initial, onDone }: { initial: FormState; onDone: () => void }) {
  const id = useId();
  const { state, dispatch } = useInterviewPrepSession();
  const p1 = usePhase1Overview();
  const choice = usePhase1ListingChoice();
  const preferred = p1.data?.preferred_role?.title ?? null;
  const [f, setF] = useState(initial);
  const [submitted, setSubmitted] = useState(false);
  const [titleTouched, setTitleTouched] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const jdRef = useRef<HTMLTextAreaElement>(null);
  const extraRef = useRef<HTMLTextAreaElement>(null);
  const listingRef = useRef<HTMLSelectElement>(null);
  const jd = effectiveJd(f);
  const errors = { ...targetErrors({ title: f.title, jd, extra: f.extra }), listing: f.mode === "listing" && !f.listing ? LISTING_REQUIRED : null };
  const titleError = (submitted || titleTouched) && errors.title;
  const jdLength = f.jd.trim().length;
  const point = startingPoint(f.title, f.company, jd);
  const set = (k: "title" | "company" | "jd" | "extra") => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const listingOffered = choice.withListings.length > 0 || f.mode === "listing";

  const applyListing = (l: RoleListing) => {
    const usable = listingJdProblem(l.job_description, "step1") === null;
    setF((x) => ({
      ...x,
      title: l.job_title.slice(0, FIELD_LIMITS.title.max),
      company: l.company_name.slice(0, FIELD_LIMITS.company.max),
      listing: { company: l.company_name, jobTitle: l.job_title },
      listingJd: usable ? l.job_description.trim() : "",
    }));
  };

  const save = () => {
    setSubmitted(true);
    const first = (["title", "listing", "jd", "extra"] as const).find((k) => errors[k]);
    if (first) {
      ({ title: titleRef, listing: listingRef, jd: jdRef, extra: extraRef })[first].current?.focus();
      return;
    }
    const target: TargetJob = {
      title: f.title.trim(),
      company: f.company.trim(),
      jd: jd.trim(),
      extra: f.extra.trim(),
      fromListing: f.mode === "listing" ? f.listing : null,
    };
    dispatch({ type: "setTarget", target });
    onDone();
  };

  return (
    <SectionCard title="Your target job" description="Fill in what you know. Only the job title is needed to begin.">
      <form
        noValidate
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="space-y-2">
          <p className="text-sm font-medium" id={`${id}-quick`}>
            Choose a starting role, or type your own
          </p>
          <div className="flex flex-wrap gap-2" role="group" aria-labelledby={`${id}-quick`}>
            {preferred ? (
              <Button type="button" size="sm" variant={f.title === preferred ? "default" : "outline"} aria-pressed={f.title === preferred} onClick={() => set("title")(preferred)}>
                <Star aria-hidden="true" /> My Phase 1 preferred role: {preferred}
              </Button>
            ) : null}
            {EXAMPLE_ROLES.map((r) => (
              <Button key={r} type="button" size="sm" variant={f.title === r ? "default" : "outline"} aria-pressed={f.title === r} onClick={() => set("title")(r)}>
                {r}
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${id}-title`}>Target job title (required)</Label>
          <Input
            ref={titleRef}
            id={`${id}-title`}
            value={f.title}
            maxLength={FIELD_LIMITS.title.max}
            onChange={(e) => set("title")(e.target.value)}
            onBlur={() => setTitleTouched(true)}
            aria-invalid={titleError ? true : undefined}
            aria-describedby={`${id}-title-help`}
            placeholder="For example, Data Analyst"
            autoComplete="off"
          />
          <p id={`${id}-title-help`} className={cn("text-xs", titleError ? "text-destructive" : "text-muted-foreground")}>
            {titleError || `${f.title.length} / ${FIELD_LIMITS.title.max} characters`}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${id}-company`}>Company (optional)</Label>
          <Input
            id={`${id}-company`}
            value={f.company}
            maxLength={FIELD_LIMITS.company.max}
            onChange={(e) => set("company")(e.target.value)}
            aria-describedby={`${id}-company-help`}
            placeholder="Leave blank if you are preparing for this role in general"
            autoComplete="off"
          />
          <p id={`${id}-company-help`} className="text-xs text-muted-foreground">
            {f.company.length} / {FIELD_LIMITS.company.max} characters. {pointDetail("company")}
          </p>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">How will you add the job description?</legend>
          <p className="text-xs text-muted-foreground">Optional. A job title alone is enough to begin; a complete job description gives the most relevant questions.</p>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
            {JD_MODES.filter((m) => m.key !== "listing" || listingOffered).map((m) => (
              <label
                key={m.key}
                htmlFor={`${id}-mode-${m.key}`}
                className={cn(
                  "flex min-h-11 min-w-0 cursor-pointer items-start gap-2 rounded-xl border bg-white px-3 py-2.5 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                  f.mode === m.key ? "border-primary bg-surface-tint" : "border-border hover:border-primary/35",
                )}
              >
                <input
                  id={`${id}-mode-${m.key}`}
                  type="radio"
                  name={`${id}-mode`}
                  value={m.key}
                  checked={f.mode === m.key}
                  onChange={() => setF((x) => ({ ...x, mode: m.key }))}
                  className="mt-0.5 size-4 shrink-0 accent-primary"
                />
                <span className="min-w-0">
                  <span className="block font-medium">{m.label}</span>
                  {m.best ? <span className="mt-1 inline-flex w-fit rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary">Most specific questions</span> : null}
                  <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{m.hint}</span>
                </span>
              </label>
            ))}
          </div>
          {listingOffered ? null : <ListingUnavailable choice={choice} />}
        </fieldset>

        {f.mode === "paste" ? (
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-jd`}>Job description (optional, recommended)</Label>
            <Textarea
              ref={jdRef}
              id={`${id}-jd`}
              value={f.jd}
              onChange={(e) => set("jd")(e.target.value)}
              rows={8}
              aria-invalid={errors.jd && (submitted || jdLength > 0) ? true : undefined}
              aria-describedby={`${id}-jd-count ${id}-jd-help`}
              placeholder="Paste the full job description from the listing"
            />
            <p id={`${id}-jd-count`} className={cn("text-xs", errors.jd ? "font-medium text-destructive" : "text-muted-foreground")} aria-live="polite">
              {jdLength.toLocaleString("en-IN")} / {FIELD_LIMITS.jd.max.toLocaleString("en-IN")} characters (at least {FIELD_LIMITS.jd.min} if you add one)
            </p>
            <p id={`${id}-jd-help`} className={cn("text-xs", errors.jd ? "text-destructive" : "text-muted-foreground")}>
              {errors.jd ?? "A complete job description gives the most relevant questions, because the AI tool sees the exact skills and duties the employer lists. Leave it empty to start with the job title only."}
            </p>
          </div>
        ) : f.mode === "listing" ? (
          <div className="space-y-3">
            {f.listing ? (
              <div role="status" className="flex items-start gap-2 rounded-lg border border-success/30 bg-success-bg px-3 py-2 text-sm">
                <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                <span>
                  Using your Phase 1 listing <strong>{f.listing.jobTitle}</strong> at {f.listing.company}.{" "}
                  {f.listingJd ? `Its job description (${f.listingJd.length.toLocaleString("en-IN")} characters) is included.` : "Its job description is not included."} Check the job title and company above, then save.
                </span>
              </div>
            ) : null}
            {errors.listing && submitted ? (
              <p id={`${id}-listing-error`} role="alert" className="text-sm font-medium text-destructive">
                {errors.listing}
              </p>
            ) : null}
            {choice.withListings.length > 0 ? <ListingPicker choice={choice} onUse={applyListing} selectRef={listingRef} /> : <ListingUnavailable choice={choice} />}
          </div>
        ) : (
          <p className="rounded-lg border bg-surface-tint/50 px-3 py-2 text-sm text-muted-foreground">
            You are starting with the job title only. That is enough to begin; you can add a job description later for more specific questions.
            {f.jd.trim() ? " The job description you pasted is kept here in case you switch back, but it will not be saved with this option." : null}
          </p>
        )}

        <div className="space-y-1.5">
          <Label htmlFor={`${id}-extra`}>Additional job information (optional)</Label>
          <Textarea
            ref={extraRef}
            id={`${id}-extra`}
            value={f.extra}
            onChange={(e) => set("extra")(e.target.value)}
            rows={3}
            aria-invalid={errors.extra ? true : undefined}
            aria-describedby={`${id}-extra-help`}
            placeholder="For example: the seniority level, the location, or the main tools the team uses"
          />
          <p id={`${id}-extra-help`} className={cn("text-xs", errors.extra ? "text-destructive" : "text-muted-foreground")}>
            {errors.extra ?? `${f.extra.length.toLocaleString("en-IN")} / ${FIELD_LIMITS.extra.max.toLocaleString("en-IN")} characters. Don't add personal details.`}
          </p>
        </div>

        <div role="status" aria-live="polite" className="text-sm">
          {point ? (
            <p className="flex items-start gap-2 rounded-lg border border-primary/20 bg-surface-tint px-3 py-2">
              <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>
                Your starting point: <strong>{STARTING_POINTS.find((s) => s.key === point)!.title.toLowerCase()}</strong>.
                {point === "title" ? " That is enough to begin. Add a job description later for more specific questions." : null}
              </span>
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-2 border-t pt-4 sm:flex-row sm:flex-wrap sm:items-center">
          <Button type="submit">
            <Save aria-hidden="true" /> Save target for this session
          </Button>
          <CopyButton text={jobDetailsText(f.title, f.company, jd, f.extra)} label="Copy job details" disabled={errors.title !== null} />
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setF(EMPTY);
              setSubmitted(false);
              setTitleTouched(false);
              titleRef.current?.focus();
            }}
          >
            <Eraser aria-hidden="true" /> Clear form
          </Button>
          {state.target ? (
            <Button type="button" variant="ghost" onClick={onDone}>
              Cancel
            </Button>
          ) : null}
        </div>
        <ResetHint />
      </form>
    </SectionCard>
  );
}

function SavedTarget({ onEdit }: { onEdit: () => void }) {
  const { state, dispatch } = useInterviewPrepSession();
  const [showAll, setShowAll] = useState(false);
  const t = state.target!;
  const jd = showAll || t.jd.length <= 300 ? t.jd : `${t.jd.slice(0, 300)}…`;
  return (
    <SectionCard title="Your target job" description={t.fromListing ? "Taken from one of your Phase 1 job listings." : "Saved for this session."}>
      <dl className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="text-eyebrow text-text-subtle">Job title</dt>
            <dd className="mt-1 font-semibold break-words">{t.title}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-eyebrow text-text-subtle">Company</dt>
            <dd className="mt-1 break-words">{t.company || <span className="text-muted-foreground">Not added (preparing for the role in general)</span>}</dd>
          </div>
        </div>
        <div className="min-w-0">
          <dt className="text-eyebrow text-text-subtle">Job description</dt>
          <dd className="mt-1 text-sm">
            {t.jd ? (
              <>
                <p className="whitespace-pre-line break-words text-muted-foreground">{jd}</p>
                {t.jd.length > 300 ? (
                  <button type="button" className="mt-1 text-sm font-medium text-primary underline underline-offset-2" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
                    {showAll ? "Show less" : "Show all"}
                  </button>
                ) : null}
              </>
            ) : (
              <span className="text-muted-foreground">None: you are starting with the job title only. That is enough to begin.</span>
            )}
          </dd>
        </div>
        {t.extra ? (
          <div className="min-w-0">
            <dt className="text-eyebrow text-text-subtle">Additional information</dt>
            <dd className="mt-1 text-sm whitespace-pre-line break-words text-muted-foreground">{t.extra}</dd>
          </div>
        ) : null}
      </dl>
      <div className="mt-5 flex flex-col gap-2 border-t pt-4 sm:flex-row sm:flex-wrap sm:items-center">
        <Button asChild>
          <Link href={ipStep("companies").href}>
            Continue to Step 2 · Explore companies <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
        <Button type="button" variant="outline" onClick={onEdit}>
          <Pencil aria-hidden="true" /> Edit
        </Button>
        <CopyButton text={jobDetailsText(t.title, t.company, t.jd, t.extra)} label="Copy job details" />
        <Button type="button" variant="ghost" onClick={() => dispatch({ type: "clearTarget" })}>
          <Trash2 aria-hidden="true" /> Remove target
        </Button>
      </div>
      {state.questions ? (
        <p className="mt-3 text-xs text-muted-foreground">Changing your target does not change your 100 questions or their statuses.</p>
      ) : null}
    </SectionCard>
  );
}

function TargetWorksheet() {
  const { state } = useInterviewPrepSession();
  const [editing, setEditing] = useState(false);
  if (state.target && !editing) return <SavedTarget onEdit={() => setEditing(true)} />;
  const t = state.target;
  return <TargetForm key={t ? "edit" : "new"} initial={initialFrom(t)} onDone={() => setEditing(false)} />;
}

/** "On this page" (UX-M7): the step's own sections, in page order. */
const SECTIONS = [ABOUT_SECTION, { id: "worksheet", label: "Write down your target" }, { id: "phase1", label: "Use your Phase 1 research" }];

function Target() {
  return (
    <StepLayout sections={SECTIONS}>
      <StepIntro step="target" />
      <div className="space-y-12">
        <Block id="worksheet" title="Write down your target">
          <TargetWorksheet />
        </Block>
        <Block id="phase1" title="Use your Phase 1 research" description="Your Phase 1 job listings include real job descriptions. Choose “Use one of my Phase 1 job listings” above, or browse them in Step 2.">
          <Phase1Snapshot />
          <Link href={ipStep("companies").href} className="inline-flex items-center gap-1 text-sm font-medium text-primary underline underline-offset-2">
            Browse your Phase 1 companies and listings (Step 2) <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </Block>
        <Note>Job listings come from your own Phase 1 research. Technetics does not add companies or jobs for you.</Note>
      </div>
      <StepFooter step="target" />
    </StepLayout>
  );
}

export default function InterviewPrepTargetPage() {
  const s = ipStep("target");
  return (
    <InterviewPrepPage title={s.title} description="Section B of Phase 4 · Interview Preparation">
      {() => <Target />}
    </InterviewPrepPage>
  );
}
