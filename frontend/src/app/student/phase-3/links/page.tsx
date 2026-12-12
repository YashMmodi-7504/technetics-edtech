"use client";

import { useState } from "react";
import { toast } from "@/lib/toast";
import { CheckCircle2, ExternalLink, Info, Loader2, Lock, Send, XCircle } from "lucide-react";
import { cn } from "cn";
import { Phase3Page } from "@/components/phase3/shared";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { SectionCard } from "@/components/shared/page-header";
import { ProgressBar } from "@/components/shared/progress-bar";
import { LoadingSkeleton } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorMessage, isApiError } from "@/lib/api/client";
import {
  CATEGORY_LABEL,
  REPO_CATEGORIES,
  useClearRepository,
  useRepositories,
  useSaveRepository,
  useSubmitPhase3,
  type Phase3Overview,
  type RepoCategory,
  type RepoRecord,
} from "@/lib/api/phase3";

function RepoRow({ category, slot, record, editable }: { category: RepoCategory; slot: number; record: RepoRecord | null; editable: boolean }) {
  const save = useSaveRepository();
  const clear = useClearRepository();
  const [title, setTitle] = useState(record?.title ?? "");
  const [url, setUrl] = useState(record?.url ?? "");
  const [errors, setErrors] = useState<{ title?: string; url?: string; form?: string }>({});
  const label = `${CATEGORY_LABEL[category]} project ${slot}`;
  const dirty = title !== (record?.title ?? "") || url !== (record?.url ?? "");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    save.mutate(
      { category, slot, title, url },
      {
        onSuccess: (res) => {
          setTitle(res.record.title);
          setUrl(res.record.url); // show the clean link the server stored
          toast.success(`${label} saved.`);
        },
        onError: (err) => {
          if (isApiError(err) && err.errors.length) {
            const next: typeof errors = {};
            for (const fe of err.errors) {
              if (fe.field === "title") next.title = fe.message;
              else if (fe.field === "url") next.url = fe.message;
            }
            setErrors(Object.keys(next).length ? next : { form: errorMessage(err) });
          } else setErrors({ form: errorMessage(err) });
        },
      },
    );
  }

  return (
    <li className={cn("rounded-xl border bg-white p-3 transition-[border-color,box-shadow] duration-150 hover:border-primary/30 hover:shadow-card sm:p-3.5", record && !dirty && "border-mint-strong/25 bg-mint/40")}>
      <form onSubmit={submit} className="grid gap-2 md:grid-cols-[2rem_1fr_1.4fr_auto] md:items-start" noValidate aria-label={label}>
        <span className={cn("mt-1.5 flex size-7 items-center justify-center rounded-lg font-heading text-xs font-bold", record && !dirty ? "bg-mint-strong text-white" : "bg-surface-subtle text-muted-foreground")}>{slot}</span>
        <div>
          <Input
            aria-label={`${label}: title`}
            placeholder="Project title"
            value={title}
            maxLength={150}
            disabled={!editable}
            aria-invalid={Boolean(errors.title)}
            onChange={(e) => setTitle(e.target.value)}
          />
          {errors.title ? <p className="mt-1 text-xs text-danger">{errors.title}</p> : null}
        </div>
        <div>
          <Input
            aria-label={`${label}: GitHub repository URL`}
            placeholder="https://github.com/your-name/repository"
            value={url}
            maxLength={500}
            inputMode="url"
            disabled={!editable}
            aria-invalid={Boolean(errors.url)}
            onChange={(e) => setUrl(e.target.value)}
          />
          {errors.url ? (
            <p className="mt-1 flex items-start gap-1 text-xs text-danger">
              <XCircle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" /> {errors.url}
            </p>
          ) : record && !dirty ? (
            <p className="mt-1 flex items-center gap-1 text-xs text-success">
              <CheckCircle2 aria-hidden="true" className="size-3.5" /> Saved ·{" "}
              <a href={record.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-primary underline">
                open on GitHub <ExternalLink aria-hidden="true" className="size-3" />
              </a>
            </p>
          ) : null}
          {errors.form ? <p className="mt-1 text-xs text-danger">{errors.form}</p> : null}
        </div>
        {editable ? (
          <div className="flex gap-1.5">
            <Button type="submit" size="sm" disabled={save.isPending || !dirty || !title.trim() || !url.trim()}>
              {save.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              Save
            </Button>
            {record ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={clear.isPending}
                onClick={() =>
                  clear.mutate(
                    { category, slot },
                    {
                      onSuccess: () => {
                        setTitle("");
                        setUrl("");
                      },
                      onError: (e) => toast.error(errorMessage(e)),
                    },
                  )
                }
              >
                Clear
              </Button>
            ) : null}
          </div>
        ) : null}
      </form>
    </li>
  );
}

function SubmitCard({ data }: { data: Phase3Overview }) {
  const submit = useSubmitPhase3();
  const state = data.submission.state;
  return (
    <SectionCard title="Submit Phase 3">
      <div className="space-y-3">
        <p
          className={cn(
            "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm",
            state === "completed" || state === "ready" ? "border-success/30 bg-success-bg" : state === "ready_not_eligible" ? "border-warning/30 bg-warning-bg" : "bg-white",
          )}
        >
          {state === "ready_not_eligible" ? (
            <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
          ) : (
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
          )}
          {data.submission.message}
        </p>
        {state === "ready" ? (
          <ConfirmDialog
            trigger={
              <Button size="lg">
                <Send aria-hidden="true" /> Submit Phase 3
              </Button>
            }
            title="Submit Phase 3?"
            description="All 30 links are checked again on the server. After submitting, your links can no longer be changed."
            confirmLabel="Submit Phase 3"
            pending={submit.isPending}
            onConfirm={() =>
              submit.mutateAsync().then(
                () => toast.success("Phase 3 is complete."),
                (e: unknown) => toast.error(errorMessage(e)),
              )
            }
          />
        ) : state !== "completed" ? (
          <Button size="lg" disabled>
            <Send aria-hidden="true" /> Submit Phase 3
          </Button>
        ) : null}
      </div>
    </SectionCard>
  );
}

function Links({ data }: { data: Phase3Overview }) {
  const repos = useRepositories();
  return (
    <div className="space-y-5">
      <p className="flex items-start gap-2.5 rounded-2xl border border-cyan-strong/15 bg-cyan-soft px-4 py-3 text-sm leading-relaxed">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-cyan-strong" />
        <span>
          We collect only your GitHub repository links: publish your project files on GitHub and share them on LinkedIn
          yourself. {data.validation_note}
        </span>
      </p>
      {repos.isPending || !repos.data ? (
        <LoadingSkeleton variant="page" />
      ) : (
        REPO_CATEGORIES.map((c) => (
          <SectionCard
            key={c}
            title={`${CATEGORY_LABEL[c]} projects · ${data.statuses.links[c].valid} of ${data.statuses.links[c].total}`}
            description={`Ten GitHub repositories, one per ${CATEGORY_LABEL[c]} project.`}
          >
            <ProgressBar
              value={(data.statuses.links[c].valid / Math.max(1, data.statuses.links[c].total)) * 100}
              label={`${CATEGORY_LABEL[c]} links validated`}
              tone={data.statuses.links[c].valid === data.statuses.links[c].total ? "success" : "primary"}
              size="sm"
              className="-mt-2 mb-4"
            />
            <ol className="space-y-2">
              {repos.data.categories[c].map((record, i) => (
                <RepoRow key={`${c}-${i}-${record?.url ?? ""}`} category={c} slot={i + 1} record={record} editable={data.editable} />
              ))}
            </ol>
          </SectionCard>
        ))
      )}
      <SubmitCard data={data} />
    </div>
  );
}

export default function Phase3LinksPage() {
  return (
    <Phase3Page
      title="GitHub links"
      description="Add the title and GitHub repository link of each of your 30 projects: 10 SQL, 10 Python and 10 Power BI."
    >
      {(data) => <Links data={data} />}
    </Phase3Page>
  );
}
