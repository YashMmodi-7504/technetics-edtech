"use client";

import { useState } from "react";
import { CheckCircle2, Circle, Download, ExternalLink, Link2, Plus, Trash2 } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FileUploader } from "@/components/shared/file-uploader";
import { Field, FormError, NativeSelect } from "@/components/shared/form";
import { PlainText } from "@/components/shared/markdown";
import { ProvenanceLabel } from "@/components/shared/provenance-label";
import { StatusBadge } from "@/components/shared/status-badge";
import { errorMessage } from "@/lib/api/client";
import type {
  FileOut,
  PhaseRequirement,
  PhaseReviewOut,
  ReviewOut,
  RubricCriterion,
  SubmissionIn,
  SubmissionLink,
  SubmissionOut,
} from "@/lib/api/types";
import { formatBytes, formatDateTime, formatPct, humanize } from "@/lib/format";

/** "How you'll be graded" — plain-language rubric view for students (doc 06 §7). */
export function RubricView({ rubric, title = "How you'll be graded" }: { rubric: RubricCriterion[]; title?: string }) {
  if (rubric.length === 0) return null;
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      <ul className="divide-y rounded-lg border bg-white">
        {rubric.map((c) => (
          <li key={c.id} className="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <p className="text-sm font-medium">{c.title}</p>
              {c.description ? <p className="text-xs text-muted-foreground">{c.description}</p> : null}
            </div>
            <span className="shrink-0 text-xs text-muted-foreground">
              {c.max_points} points{c.weight !== 1 ? ` · weight ${c.weight}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ReviewView({ review }: { review: ReviewOut }) {
  return (
    <div className="space-y-3 rounded-lg border border-success/30 bg-white p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={review.decision} />
        <span className="text-sm font-semibold">Score {formatPct(review.score_pct)}</span>
        <ProvenanceLabel provenance={review.provenance} />
      </div>
      <p className="text-xs text-muted-foreground">
        Reviewed by {review.reviewer.full_name} · {formatDateTime(review.finalized_at)}
      </p>
      {review.scores.length > 0 ? (
        <ul className="divide-y rounded-lg border">
          {review.scores.map((s) => (
            <li key={s.criterion_id} className="px-3 py-2 text-sm">
              <div className="flex justify-between gap-3">
                <span className="font-medium">{s.title}</span>
                <span className="shrink-0 text-muted-foreground">
                  {s.points} / {s.max_points}
                </span>
              </div>
              {s.comment ? <p className="mt-1 text-xs text-muted-foreground">{s.comment}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {review.feedback ? (
        <div>
          <p className="text-xs font-semibold text-muted-foreground uppercase">Feedback</p>
          <PlainText>{review.feedback}</PlainText>
        </div>
      ) : null}
      {review.strengths ? (
        <div>
          <p className="text-xs font-semibold text-muted-foreground uppercase">Strengths</p>
          <PlainText>{review.strengths}</PlainText>
        </div>
      ) : null}
      {review.improvements ? (
        <div>
          <p className="text-xs font-semibold text-muted-foreground uppercase">To improve</p>
          <PlainText>{review.improvements}</PlainText>
        </div>
      ) : null}
    </div>
  );
}

export function FileList({ files }: { files: FileOut[] }) {
  if (files.length === 0) return null;
  return (
    <ul className="space-y-1.5">
      {files.map((f) => (
        <li key={f.id}>
          <a
            href={f.download_url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 rounded-lg border bg-white px-3 py-2 text-sm hover:border-primary/40"
          >
            <Download aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{f.original_name}</span>
            <span className="text-xs text-muted-foreground">{formatBytes(f.size_bytes)}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function LinkList({ links }: { links: SubmissionLink[] }) {
  if (links.length === 0) return null;
  return (
    <ul className="space-y-1.5">
      {links.map((l, i) => (
        <li key={`${l.url}-${i}`} className="flex items-center gap-2 text-sm">
          <Link2 aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <span className="text-xs text-muted-foreground">{humanize(l.kind)}</span>
          <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" className="min-w-0 truncate text-primary underline">
            {l.url}
          </a>
          <ExternalLink aria-hidden="true" className="size-3 shrink-0 text-muted-foreground" />
        </li>
      ))}
    </ul>
  );
}

export function SubmissionView({ submission, showReview = true }: { submission: SubmissionOut; showReview?: boolean }) {
  return (
    <article className="space-y-3 rounded-xl border bg-surface-subtle p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-semibold">Attempt {submission.attempt_no}</h4>
        <span className="text-xs text-muted-foreground">Submitted {formatDateTime(submission.submitted_at)}</span>
        {submission.is_late ? <StatusBadge status="expired" label="Late" /> : null}
        {!submission.review ? <StatusBadge status="submitted" label="Awaiting review" /> : null}
      </div>
      <PlainText>{submission.text_content}</PlainText>
      <LinkList links={submission.links} />
      <FileList files={submission.files} />
      {showReview && submission.review ? <ReviewView review={submission.review} /> : null}
    </article>
  );
}

export function SubmissionHistory({ submissions, emptyText = "Nothing submitted yet." }: { submissions: SubmissionOut[]; emptyText?: string }) {
  if (submissions.length === 0) return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  const sorted = [...submissions].sort((a, b) => b.attempt_no - a.attempt_no);
  return (
    <div className="space-y-3">
      {sorted.map((s) => (
        <SubmissionView key={s.id} submission={s} />
      ))}
    </div>
  );
}

const LINK_KINDS = ["github", "live", "document", "video", "other"] as const;

/** Submission form: text, links and files (doc 16 §3 task / attempt submission body). */
export function SubmissionForm({
  onSubmit,
  submitLabel = "Submit",
  pending,
  disabled,
  textLabel = "Your response",
  requireSomething = true,
}: {
  onSubmit: (body: SubmissionIn) => Promise<unknown>;
  submitLabel?: string;
  pending?: boolean;
  disabled?: boolean;
  textLabel?: string;
  requireSomething?: boolean;
}) {
  const [text, setText] = useState("");
  const [links, setLinks] = useState<SubmissionLink[]>([]);
  const [files, setFiles] = useState<FileOut[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [linkErrors, setLinkErrors] = useState<Record<number, string>>({});

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const cleanLinks = links.filter((l) => l.url.trim() !== "").map((l) => ({ ...l, url: l.url.trim() }));
    const errs: Record<number, string> = {};
    cleanLinks.forEach((l, i) => {
      try {
        const u = new URL(l.url);
        if (u.protocol !== "https:" && u.protocol !== "http:") errs[i] = "Use an http(s) link.";
      } catch {
        errs[i] = "Enter a full link, for example https://github.com/you/project";
      }
    });
    setLinkErrors(errs);
    if (Object.keys(errs).length > 0) return;
    if (requireSomething && !text.trim() && cleanLinks.length === 0 && files.length === 0) {
      setError("Add a written response, a link or a file before submitting.");
      return;
    }
    const body: SubmissionIn = {};
    if (text.trim()) body.text_content = text.trim();
    if (cleanLinks.length) body.links = cleanLinks;
    if (files.length) body.file_ids = files.map((f) => f.id);
    try {
      await onSubmit(body);
      setText("");
      setLinks([]);
      setFiles([]);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <Field id="submission-text" label={textLabel}>
        {(p) => (
          <Textarea {...p} rows={6} value={text} onChange={(e) => setText(e.target.value)} disabled={disabled || pending} />
        )}
      </Field>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Links</legend>
        {links.map((link, i) => (
          <div key={i} className="flex flex-col gap-2 sm:flex-row sm:items-start">
            <div className="sm:w-36">
              <label htmlFor={`link-kind-${i}`} className="sr-only">
                Link type {i + 1}
              </label>
              <NativeSelect
                id={`link-kind-${i}`}
                value={link.kind}
                onChange={(e) => setLinks((ls) => ls.map((l, j) => (j === i ? { ...l, kind: e.target.value } : l)))}
              >
                {LINK_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {humanize(k)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex-1 space-y-1">
              <label htmlFor={`link-url-${i}`} className="sr-only">
                Link URL {i + 1}
              </label>
              <Input
                id={`link-url-${i}`}
                type="url"
                inputMode="url"
                placeholder="https://"
                value={link.url}
                aria-invalid={Boolean(linkErrors[i])}
                aria-describedby={linkErrors[i] ? `link-url-${i}-error` : undefined}
                onChange={(e) => setLinks((ls) => ls.map((l, j) => (j === i ? { ...l, url: e.target.value } : l)))}
              />
              {linkErrors[i] ? (
                <p id={`link-url-${i}-error`} className="text-xs text-danger">
                  {linkErrors[i]}
                </p>
              ) : null}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove link ${i + 1}`}
              onClick={() => setLinks((ls) => ls.filter((_, j) => j !== i))}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => setLinks((ls) => [...ls, { kind: "github", url: "" }])}>
          <Plus aria-hidden="true" /> Add link
        </Button>
      </fieldset>
      <div className="space-y-2">
        <p className="text-sm font-medium">Files</p>
        <FileUploader purpose="submission" files={files} onChange={setFiles} disabled={disabled || pending} />
      </div>
      <FormError message={error} />
      <Button type="submit" size="lg" disabled={disabled || pending}>
        {pending ? "Submitting…" : submitLabel}
      </Button>
    </form>
  );
}

export function RequirementChecklist({ requirements }: { requirements: PhaseRequirement[] }) {
  if (requirements.length === 0) return <p className="text-sm text-muted-foreground">No requirements listed for this phase.</p>;
  return (
    <ul className="space-y-2">
      {requirements.map((r) => (
        <li key={r.code} className="flex items-start gap-2.5 text-sm">
          {r.met ? (
            <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
          ) : (
            <Circle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          )}
          <span className={cn("flex-1", r.met && "text-foreground")}>
            {r.title}
            <span className="sr-only">{r.met ? " (done)" : " (not done yet)"}</span>
          </span>
          {r.target !== undefined && r.target !== null ? (
            <span className="shrink-0 text-xs text-muted-foreground">
              {r.current ?? 0} / {r.target}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function PhaseHistory({ history }: { history: PhaseReviewOut[] }) {
  if (history.length === 0) return <p className="text-sm text-muted-foreground">No activity yet.</p>;
  return (
    <ol className="space-y-3 border-l-2 border-border pl-4">
      {history.map((h, i) => (
        <li key={`${h.created_at}-${i}`} className="relative">
          <span aria-hidden="true" className="absolute top-1.5 -left-[1.4rem] size-2.5 rounded-full bg-primary" />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">{humanize(h.action)}</span>
            <StatusBadge status={h.to_status} />
          </div>
          <p className="text-xs text-muted-foreground">
            {h.actor ? `${h.actor.full_name} · ` : ""}
            {formatDateTime(h.created_at)}
          </p>
          {h.comment ? (
            <blockquote className="mt-1 rounded-lg border bg-surface-subtle px-3 py-2">
              <PlainText>{h.comment}</PlainText>
            </blockquote>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
