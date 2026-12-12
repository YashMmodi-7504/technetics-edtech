"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "@/lib/toast";
import { AlertTriangle, CheckCircle2, ExternalLink, Lightbulb, Loader2 } from "lucide-react";
import { cn } from "cn";
import { HumilityHint, useUnsavedWarning } from "@/components/phase4/inputs";
import { StepLayout } from "@/components/phase4/learning";
import { ModuleIntro, Phase4Page } from "@/components/phase4/shared";
import { SectionCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage, isApiError } from "@/lib/api/client";
import {
  CATEGORY_LABEL,
  REPO_CATEGORIES,
  useClearStory,
  useSaveStory,
  wordCount,
  type Phase4Overview,
  type ProjectStory,
  type RepoCategory,
  type StoryStatus,
} from "@/lib/api/phase4";

const STATUS_LABEL: Record<StoryStatus, string> = {
  missing: "Not started",
  incomplete: "In progress",
  needs_review: "Needs review",
  complete: "Complete",
};

/** The six 5W1H questions; every other story field is a project detail. Presentation only. */
const FIVE_W_ONE_H = new Set(["what", "why", "who", "when_text", "where_text", "how"]);

const FIELD_SECTIONS = [
  { key: "w5h1", title: "5W1H", description: "What, Why, Who, When, Where and How: the core of your story." },
  { key: "details", title: "Project Details", description: "The problem, data, tools, method, challenges, results and limitations." },
] as const;

function StatusBadge({ status }: { status: StoryStatus }) {
  return (
    <span
      className={cn(
        "rounded-full border px-2 py-0.5 text-xs font-medium",
        status === "complete" && "border-success/30 bg-success-bg text-success",
        status === "needs_review" && "border-warning/30 bg-warning-bg text-warning",
        (status === "incomplete" || status === "missing") && "bg-white text-muted-foreground",
      )}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

function StoryForm({ category, story, data }: { category: RepoCategory; story: ProjectStory | null; data: Phase4Overview }) {
  const save = useSaveStory();
  const clear = useClearStory();
  const options = data.project_options[category];
  const fieldsSpec = data.content.story_fields;
  const initialFields = Object.fromEntries(fieldsSpec.map((f) => [f.key, story?.fields[f.key] ?? ""]));
  const [slot, setSlot] = useState<number | "">(story?.repo_slot ?? "");
  const [fields, setFields] = useState<Record<string, string>>(initialFields);
  const [honest, setHonest] = useState(story?.honesty_confirmed ?? false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const editable = data.editable;
  const label = CATEGORY_LABEL[category];
  const dirty =
    slot !== (story?.repo_slot ?? "") || honest !== (story?.honesty_confirmed ?? false) || fieldsSpec.some((f) => fields[f.key] !== initialFields[f.key]);
  useUnsavedWarning(dirty);
  const status: StoryStatus = story?.status ?? "missing";
  const selected = options.find((o) => o.slot === slot);

  if (!options.length) {
    return (
      <p className="rounded-lg border border-dashed px-3 py-3 text-sm text-muted-foreground">
        You have no {label} repositories in Phase 3 yet.{" "}
        <Link href="/student/phase-3/links" className="font-medium text-primary underline">
          Add your {label} GitHub links in Phase 3
        </Link>{" "}
        first, then come back to write this story.
      </p>
    );
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (slot === "") {
      setErrors({ repo_slot: `Choose one of your ${label} repositories.` });
      return;
    }
    setErrors({});
    save.mutate(
      { category, repo_slot: slot, honesty_confirmed: honest, ...fields },
      {
        onSuccess: (view) => {
          const s = view.stories[category];
          toast.success(s?.status === "complete" ? `${label} story complete.` : `${label} story saved as a draft.`);
        },
        onError: (err) => {
          if (isApiError(err) && err.errors.length) setErrors(Object.fromEntries(err.errors.map((fe) => [fe.field ?? "form", fe.message])));
          else setErrors({ form: errorMessage(err) });
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate aria-label={`${label} project story`} className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={status} />
        {dirty ? <span className="text-xs font-medium text-warning">Unsaved changes</span> : null}
      </div>
      {story?.status === "needs_review" && story.review_reason ? (
        <p className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-bg px-3 py-2 text-sm" role="alert">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            {story.review_reason} Your written story is kept. Select the repository below and save to reconnect it.
          </span>
        </p>
      ) : null}
      <div className="space-y-1">
        <label htmlFor={`${category}-repo`} className="text-sm font-medium">
          {label} repository (from your Phase 3 links)
        </label>
        <select
          id={`${category}-repo`}
          className="h-10 w-full rounded-[10px] border border-input bg-white px-3 text-base lg:text-sm shadow-[0_1px_1px_rgba(11,27,52,0.03)] focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/12 focus-visible:outline-none disabled:opacity-60"
          value={slot}
          disabled={!editable}
          aria-invalid={Boolean(errors.repo_slot)}
          onChange={(e) => setSlot(e.target.value ? Number(e.target.value) : "")}
        >
          <option value="">Choose a repository…</option>
          {options.map((o) => (
            <option key={o.slot} value={o.slot}>
              {o.slot}. {o.title}
            </option>
          ))}
        </select>
        {selected ? (
          <a href={selected.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-primary underline">
            {selected.url} <ExternalLink aria-hidden="true" className="size-3" />
          </a>
        ) : null}
        {errors.repo_slot ? <p className="text-xs text-danger">{errors.repo_slot}</p> : null}
      </div>
      {FIELD_SECTIONS.map((section) => {
        const sectionFields = fieldsSpec.filter((f) => FIVE_W_ONE_H.has(f.key) === (section.key === "w5h1"));
        if (!sectionFields.length) return null;
        const headingId = `${category}-${section.key}-heading`;
        return (
          <section key={section.key} aria-labelledby={headingId} className="space-y-3 border-t pt-4 first-of-type:border-t-0 first-of-type:pt-0">
            <div>
              <h3 id={headingId} className="font-heading text-sm font-semibold text-primary">
                {section.title}
              </h3>
              <p className="text-xs text-muted-foreground">{section.description}</p>
            </div>
            <div className="grid gap-3 lg:grid-cols-2">
              {sectionFields.map((f) => {
                const words = wordCount(fields[f.key] ?? "");
                const ok = words >= f.min_words;
                const missing = story?.missing_fields.includes(f.key) && !dirty;
                return (
                  <div key={f.key} className="space-y-1">
                    <label htmlFor={`${category}-${f.key}`} className="text-sm font-medium">
                      {f.label}
                    </label>
                    <p className="text-xs text-muted-foreground">{f.prompt}</p>
                    <Textarea
                      id={`${category}-${f.key}`}
                      rows={3}
                      value={fields[f.key] ?? ""}
                      maxLength={f.max_chars}
                      disabled={!editable}
                      aria-invalid={Boolean(errors[f.key] || missing)}
                      onChange={(e) => setFields((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    />
                    <p className={cn("text-xs", ok ? "text-success" : "text-muted-foreground")}>
                      {words} words · at least {f.min_words}
                    </p>
                    {errors[f.key] ? <p className="text-xs text-danger">{errors[f.key]}</p> : null}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
      <HumilityHint texts={Object.values(fields)} data={data} />
      <label className="flex items-start gap-2 rounded-lg border bg-white px-3 py-2 text-sm">
        <Checkbox checked={honest} disabled={!editable} onCheckedChange={(v) => setHonest(v === true)} className="mt-0.5" />
        <span>
          I confirm this story describes my own work and actual results, without exaggerating my skills, experience or the
          project&apos;s impact.
        </span>
      </label>
      {errors.form ? <p className="text-xs text-danger">{errors.form}</p> : null}
      {editable ? (
        <div className="flex flex-wrap gap-1.5">
          <Button type="submit" disabled={save.isPending || (!dirty && status !== "needs_review")}>
            {save.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {status === "needs_review" ? "Reconnect and save" : "Save story"}
          </Button>
          {story ? (
            <Button
              type="button"
              variant="ghost"
              disabled={clear.isPending}
              onClick={() => clear.mutate(category, { onError: (e) => toast.error(errorMessage(e)) })}
            >
              Delete story
            </Button>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

function Stories({ data }: { data: Phase4Overview }) {
  return (
    <div className="space-y-5">
      <ModuleIntro data={data} module="project_stories" />
      <p className="flex items-start gap-2 rounded-lg border border-dashed bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        <Lightbulb aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-primary" /> {data.content.story_example}
      </p>
      {REPO_CATEGORIES.map((c) => {
        const story = data.stories[c];
        return (
          <SectionCard
            key={c}
            title={
              <span className="flex items-center gap-2">
                {CATEGORY_LABEL[c]} project story
                {story?.status === "complete" ? <CheckCircle2 aria-label="complete" className="size-4 text-success" /> : null}
              </span>
            }
            description={`Explain one of your ${CATEGORY_LABEL[c]} projects. Drafts can be saved at any time.`}
          >
            <StoryForm key={`${c}-${story?.updated_at ?? "new"}`} category={c} story={story} data={data} />
          </SectionCard>
        );
      })}
    </div>
  );
}

export default function Phase4StoriesPage() {
  return (
    <Phase4Page section="communication" title="My Project Stories" description="Explain one SQL, one Python and one Power BI project from your Phase 3 portfolio.">
      {(data) => (
        <StepLayout
          data={data}
          step="project_stories"
          work={[{ id: "your-work", title: "Your project stories", description: "Saved to your account. Drafts can be saved at any time.", node: <Stories data={data} /> }]}
        />
      )}
    </Phase4Page>
  );
}
