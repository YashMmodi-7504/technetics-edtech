"use client";

import { useId, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import { CheckCircle2, Download, FileText, FileUp, Info, Loader2, Pencil, Trash2, XCircle } from "lucide-react";
import { cn } from "cn";
import { Phase2Page, ReadOnlyNotice, useSelectedProject } from "@/components/phase2/shared";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Field, NativeSelect } from "@/components/shared/form";
import { SectionCard } from "@/components/shared/page-header";
import { EmptyState, LoadingSkeleton } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/api/client";
import {
  EVIDENCE_KIND_LABEL,
  evidenceFileUrl,
  useDeleteEvidence,
  useEditEvidence,
  useEvidence,
  useProject,
  useTasks,
  useUploadEvidence,
  type Evidence,
  type EvidenceKind,
  type Phase2Overview,
  type UploadResult,
} from "@/lib/api/phase2";
import { formatBytes, formatDate } from "@/lib/format";

const KINDS = Object.keys(EVIDENCE_KIND_LABEL) as EvidenceKind[];

function Uploader({ data, projectId }: { data: Phase2Overview; projectId: string }) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const project = useProject(projectId);
  const tasks = useTasks(projectId);
  const upload = useUploadEvidence();
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [kind, setKind] = useState<EvidenceKind>("report");
  const [title, setTitle] = useState("");
  const [milestoneId, setMilestoneId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const limits = data.limits;
  const accept = limits.file_types.flatMap((t) => t.extensions).join(",");

  const pick = (list: FileList | null) => {
    setProblem(null);
    setResult(null);
    const chosen = Array.from(list ?? []);
    if (chosen.length > limits.files_per_upload) {
      setProblem(`Choose at most ${limits.files_per_upload} files at a time.`);
      return;
    }
    setFiles(chosen);
  };

  return (
    <SectionCard
      title="Upload evidence"
      description="Reports, screenshots, dashboards, notebooks, spreadsheets, documents and presentations from your project."
    >
      <div className="space-y-4">
        <label
          htmlFor={inputId}
          className={cn(
            "group flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-colors duration-150",
            dragging ? "border-primary bg-primary-soft/60" : "border-primary/30 bg-surface-tint hover:border-primary/60 hover:bg-primary-soft/40",
          )}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!upload.isPending) pick(e.dataTransfer.files);
          }}
        >
          <span className="flex size-12 items-center justify-center rounded-full bg-white text-primary shadow-card transition-transform duration-150 group-hover:scale-105">
            <FileUp aria-hidden="true" className="size-6" />
          </span>
          <span className="text-sm font-semibold">
            {files.length ? `${files.length} file${files.length === 1 ? "" : "s"} chosen` : `Choose up to ${limits.files_per_upload} files or drag them here`}
          </span>
          <span className="text-xs text-muted-foreground">
            {limits.file_types.map((t) => `${t.type.toUpperCase()} ≤ ${t.max_mb} MB`).join(" · ")}
          </span>
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            multiple
            accept={accept}
            className="sr-only"
            aria-label="Evidence files"
            disabled={upload.isPending}
            onChange={(e) => pick(e.target.files)}
          />
        </label>
        {files.length ? (
          <ul className="space-y-0.5 text-xs text-muted-foreground">
            {files.map((f) => <li key={`${f.name}-${f.size}`}>{f.name} · {formatBytes(f.size)}</li>)}
          </ul>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="kind" label="Type">
            {(p) => (
              <NativeSelect {...p} value={kind} onChange={(e) => setKind(e.target.value as EvidenceKind)}>
                {KINDS.map((k) => <option key={k} value={k}>{EVIDENCE_KIND_LABEL[k]}</option>)}
              </NativeSelect>
            )}
          </Field>
          <Field id="ev-title" label="Title" hint="Optional; the file name is used if empty">
            {(p) => <Input {...p} value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} />}
          </Field>
          <Field id="ev-milestone" label="Link to milestone" hint="Optional">
            {(p) => (
              <NativeSelect {...p} value={milestoneId} onChange={(e) => setMilestoneId(e.target.value)}>
                <option value="">None</option>
                {(project.data?.milestones ?? []).map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
              </NativeSelect>
            )}
          </Field>
          <Field id="ev-task" label="Link to task" hint="Optional">
            {(p) => (
              <NativeSelect {...p} value={taskId} onChange={(e) => setTaskId(e.target.value)}>
                <option value="">None</option>
                {(tasks.data?.items ?? []).filter((t) => !t.archived).map((t) => (
                  <option key={t.id} value={t.id}>{t.title} ({t.cadence})</option>
                ))}
              </NativeSelect>
            )}
          </Field>
        </div>
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" /> Uploading does not complete a task or milestone.
          Tick your tasks and milestones yourself when the work is done.
        </p>
        {problem ? <p role="alert" className="text-sm text-danger">{problem}</p> : null}
        <Button
          size="lg"
          disabled={!files.length || upload.isPending}
          onClick={() =>
            upload.mutate(
              { projectId, files, kind, title: title || undefined, milestoneId: milestoneId || null, taskId: taskId || null },
              {
                onSuccess: (res) => {
                  setResult(res);
                  setFiles([]);
                  if (inputRef.current) inputRef.current.value = "";
                  if (res.rejected) toast.error(`${res.uploaded} uploaded, ${res.rejected} not accepted. See below.`);
                  else toast.success(`${res.uploaded} file${res.uploaded === 1 ? "" : "s"} uploaded.`);
                },
                onError: (e) => setProblem(errorMessage(e)),
              },
            )
          }
        >
          {upload.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <FileUp aria-hidden="true" />}
          {upload.isPending ? "Uploading and checking…" : "Upload"}
        </Button>
        {result ? (
          <ul className="space-y-1" aria-label="Upload results">
            {result.results.map((r, i) => (
              <li key={`${r.file}-${i}`} className={cn("flex items-start gap-2 text-sm", r.ok ? "text-success" : "text-danger")}>
                {r.ok ? <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4" /> : <XCircle aria-hidden="true" className="mt-0.5 size-4" />}
                <span className="text-foreground">
                  {r.file}: {r.ok ? "uploaded" : r.message}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </SectionCard>
  );
}

function EvidenceActions({ item, readOnly }: { item: Evidence; readOnly: boolean }) {
  const edit = useEditEvidence();
  const remove = useDeleteEvidence();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(item.title);
  const [kind, setKind] = useState(item.kind);
  if (readOnly) return null;
  if (editing) {
    return (
      <form
        className="mt-2 flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          edit.mutate({ id: item.id, title, kind }, { onSuccess: () => setEditing(false), onError: (err) => toast.error(errorMessage(err)) });
        }}
      >
        <Input aria-label="Evidence title" value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} />
        <NativeSelect aria-label="Evidence type" value={kind} onChange={(e) => setKind(e.target.value as EvidenceKind)}>
          {KINDS.map((k) => <option key={k} value={k}>{EVIDENCE_KIND_LABEL[k]}</option>)}
        </NativeSelect>
        <div className="flex gap-2">
          <Button size="sm" type="submit">Save</Button>
          <Button size="sm" type="button" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
        </div>
      </form>
    );
  }
  return (
    <span className="flex gap-1">
      <Button size="icon" variant="ghost" aria-label={`Edit ${item.title}`} onClick={() => setEditing(true)}>
        <Pencil aria-hidden="true" />
      </Button>
      <ConfirmDialog
        trigger={
          <Button size="icon" variant="ghost" aria-label={`Remove ${item.title}`}>
            <Trash2 aria-hidden="true" />
          </Button>
        }
        title="Remove this evidence?"
        description="The file is deleted from storage. This doesn't change any task or milestone."
        confirmLabel="Remove"
        destructive
        onConfirm={() => remove.mutateAsync(item.id).catch((e: unknown) => toast.error(errorMessage(e)))}
      />
    </span>
  );
}

function Library({ projectId, readOnly }: { projectId: string; readOnly: boolean }) {
  const evidence = useEvidence(projectId);
  const [filter, setFilter] = useState<EvidenceKind | "all">("all");
  if (evidence.isPending) return <LoadingSkeleton />;
  const items = (evidence.data?.items ?? []).filter((e) => filter === "all" || e.kind === filter);
  const images = items.filter((e) => e.previewable);
  const files = items.filter((e) => !e.previewable);
  const present = new Set((evidence.data?.items ?? []).map((e) => e.kind));
  return (
    <SectionCard title={`Your evidence (${evidence.data?.items.length ?? 0})`}>
      <div className="mb-4 flex flex-wrap gap-1.5" role="group" aria-label="Filter evidence">
        {(["all", ...KINDS.filter((k) => present.has(k))] as const).map((k) => (
          <Button key={k} size="xs" variant={filter === k ? "default" : "outline"} onClick={() => setFilter(k)}>
            {k === "all" ? "All" : EVIDENCE_KIND_LABEL[k]}
          </Button>
        ))}
      </div>
      {items.length === 0 ? <EmptyState title="No evidence yet" /> : null}
      {images.length ? (
        <ul className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
          {images.map((e) => (
            <li key={e.id} className="overflow-hidden rounded-xl border bg-white">
              <a href={evidenceFileUrl(e.id)} target="_blank" rel="noopener noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element -- authenticated same-origin file */}
                <img src={evidenceFileUrl(e.id)} alt={e.title} className="aspect-video w-full bg-muted object-cover" loading="lazy" />
              </a>
              <div className="p-2">
                <p className="truncate text-sm font-medium" title={e.title}>{e.title}</p>
                <p className="text-xs text-muted-foreground">{EVIDENCE_KIND_LABEL[e.kind]} · {formatBytes(e.size_bytes)}</p>
                <EvidenceActions item={e} readOnly={readOnly} />
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {files.length ? (
        <ul className="space-y-2">
          {files.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-3 rounded-lg border bg-white px-3 py-2">
              <FileText aria-hidden="true" className="size-5 text-primary" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{e.title}</p>
                <p className="text-xs text-muted-foreground">
                  {EVIDENCE_KIND_LABEL[e.kind]} · {e.file_type.toUpperCase()} · {formatBytes(e.size_bytes)} · {formatDate(e.created_at)}
                </p>
              </div>
              <Button asChild size="sm" variant="outline">
                <a href={evidenceFileUrl(e.id)}>
                  <Download aria-hidden="true" /> Download
                </a>
              </Button>
              <EvidenceActions item={e} readOnly={readOnly} />
            </li>
          ))}
        </ul>
      ) : null}
    </SectionCard>
  );
}

function Content({ data }: { data: Phase2Overview }) {
  const { projectId, viewingArchived } = useSelectedProject(data);
  const bundle = useProject(projectId);
  if (!projectId) return <EmptyState title="Set up your project first" description="Evidence belongs to your industry simulation project." />;
  // Render controls only once the project's status (active or archived) is known.
  if (bundle.isPending || !bundle.data) return <LoadingSkeleton variant="page" />;
  const readOnly = bundle.data.project.status === "archived";
  return (
    <div className="space-y-5">
      {viewingArchived || readOnly ? <ReadOnlyNotice /> : null}
      {!readOnly ? <Uploader data={data} projectId={projectId} /> : null}
      <Library projectId={projectId} readOnly={readOnly} />
    </div>
  );
}

export default function Phase2EvidencePage() {
  return (
    <Phase2Page title="Evidence" description="Supporting files for your project. Files are checked and stored securely and are only downloaded, never run.">
      {(data) => <Content data={data} />}
    </Phase2Page>
  );
}
