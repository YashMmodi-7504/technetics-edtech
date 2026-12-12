"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import { ArrowRight, CheckCircle2, Download, FileText, FileUp, Loader2, ShieldCheck, XCircle } from "lucide-react";
import { cn } from "cn";
import { ValidationReportView } from "@/components/phase1/shared";
import { SectionCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { errorMessage, isApiError } from "@/lib/api/client";
import { submissionFileUrl, useUploadPdf, type Phase1Overview, type Submission } from "@/lib/api/phase1";
import { formatBytes, formatDateTime } from "@/lib/format";

/** The consolidated PDF upload: the main data entry of Phase 1. */
export function PdfUploader({ data, compact = false }: { data: Phase1Overview; compact?: boolean }) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const upload = useUploadPdf();
  const maxBytes = data.settings.pdf_max_mb * 1024 * 1024;

  if (!data.upload.ready) {
    if (!data.upload.missing.length) return null;
    return (
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
        {data.upload.missing.join(" ")}
      </p>
    );
  }

  const pick = (f: File | null) => {
    setProblem(null);
    if (!f) return setFile(null);
    if (!f.name.toLowerCase().endsWith(".pdf")) return setProblem("Choose a .pdf file.");
    if (f.size === 0) return setProblem("The file is empty.");
    if (f.size > maxBytes) return setProblem(`The file must be ${data.settings.pdf_max_mb} MB or smaller.`);
    setFile(f);
  };

  const body = (
    <div className="space-y-4">
      <ul className="grid gap-2 text-sm text-muted-foreground sm:grid-cols-2">
        <li>• Headings Role 1: … to Role {data.roles.limit}: …, one per role.</li>
        <li>• Each listing has Company Name, Job Title, Job Description and Key Skills.</li>
        <li>
          • At least {data.settings.min_records_per_role} complete listing per role; job descriptions of{" "}
          {data.settings.min_description_chars}+ characters; no duplicates.
        </li>
        <li>• Each role ends with its Top 5 Skills and Top 5 Tools from Master Prompt 2.</li>
      </ul>
      <label
        htmlFor={inputId}
        className={cn(
          "group flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 py-9 text-center transition-colors duration-150",
          dragging ? "border-primary bg-primary-soft/60" : file ? "border-success/40 bg-success-bg" : "border-primary/30 bg-surface-tint hover:border-primary/60 hover:bg-primary-soft/40",
        )}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!upload.isPending) pick(e.dataTransfer.files?.[0] ?? null);
        }}
      >
        <span className={cn("flex size-12 items-center justify-center rounded-full bg-white shadow-card transition-transform duration-150 group-hover:scale-105", file ? "text-success" : "text-primary")}>
          {file ? <FileText aria-hidden="true" className="size-6" /> : <FileUp aria-hidden="true" className="size-6" />}
        </span>
        <span className="max-w-full truncate text-sm font-semibold">{file ? file.name : "Choose a PDF or drag it here"}</span>
        <span className="text-xs text-muted-foreground">
          {file ? `${formatBytes(file.size)} · ready to upload` : `Text-readable PDF (not scanned), up to ${data.settings.pdf_max_mb} MB`}
        </span>
        {!file ? (
          <span className="mt-1 flex flex-wrap justify-center gap-1.5" aria-hidden="true">
            {[".pdf only", "Text-readable", `Max ${data.settings.pdf_max_mb} MB`].map((t) => (
              <span key={t} className="rounded-full border bg-white px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                {t}
              </span>
            ))}
          </span>
        ) : null}
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept=".pdf,application/pdf"
          className="sr-only"
          aria-label="Consolidated research PDF"
          disabled={upload.isPending}
          onChange={(e) => pick(e.target.files?.[0] ?? null)}
        />
      </label>
      {problem ? (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="lg"
          disabled={!file || upload.isPending}
          onClick={() => {
            if (!file) return;
            upload.mutate(file, {
              onSuccess: (res) => {
                setFile(null);
                if (inputRef.current) inputRef.current.value = "";
                if (res.submission.status === "approved")
                  toast.success("Your PDF passed validation and your information is saved.");
                else toast.error("Your PDF needs changes. Nothing was saved. See what to fix below.");
              },
              onError: (err) => {
                const detail = isApiError(err) && err.errors.length ? err.errors.map((x) => x.message).join(" ") : "";
                setProblem(`${errorMessage(err)} ${detail}`.trim());
              },
            });
          }}
        >
          {upload.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <ShieldCheck aria-hidden="true" />}
          {upload.isPending ? "Uploading and validating…" : "Upload and validate"}
        </Button>
        {upload.isPending ? (
          <p className="text-sm text-muted-foreground" aria-live="polite">
            Checking every role, listing and analysis. This usually takes a few seconds.
          </p>
        ) : null}
      </div>
    </div>
  );

  if (compact) return body;
  return (
    <SectionCard
      title="Upload your consolidated PDF"
      description={`One PDF containing all ${data.roles.limit} roles. Nothing is saved until the whole PDF passes.`}
    >
      {body}
    </SectionCard>
  );
}

/** Result of the latest upload with its validation report. */
export function LatestResult({ submission, dataSaved }: { submission: Submission; dataSaved: boolean }) {
  const approved = submission.status === "approved";
  return (
    <SectionCard
      title={`Latest result · Attempt ${submission.attempt_no}`}
      description={`${submission.original_name} · ${formatBytes(submission.size_bytes)} · submitted ${formatDateTime(submission.submitted_at)}`}
      actions={
        <Button asChild variant="outline" size="sm">
          <a href={submissionFileUrl(submission.id)}>
            <Download aria-hidden="true" /> Download
          </a>
        </Button>
      }
    >
      <div
        className={
          approved
            ? "mb-5 flex flex-col gap-3 rounded-lg border border-success/30 bg-success-bg p-4 sm:flex-row sm:items-start sm:justify-between"
            : "mb-5 flex items-start gap-3 rounded-lg border border-danger/30 bg-danger-bg p-4"
        }
      >
        <div className="flex min-w-0 items-start gap-3">
          {approved ? (
            <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 text-success" />
          ) : (
            <XCircle aria-hidden="true" className="mt-0.5 size-5 text-danger" />
          )}
          <div className="min-w-0">
            <p className="font-semibold">
              {approved ? "Validated" : submission.status === "rejected" ? "Needs changes" : "Under validation"}
            </p>
            <p className="text-sm text-muted-foreground">
              {approved
                ? dataSaved
                  ? "Every role, listing and analysis passed. Your roles, listings, skills and tools are saved to your account."
                  : "Every role, listing and analysis passed."
                : "Nothing from this file was saved. Fix the items below in your Word document, export it to PDF again and upload the corrected file."}
            </p>
          </div>
        </div>
        {approved && dataSaved ? (
          <Button asChild size="sm" className="w-full shrink-0 sm:w-auto max-w-full max-sm:h-auto max-sm:min-h-9 max-sm:whitespace-normal max-sm:py-1.5">
            <Link href="/student/phase-1/roles">
              View extracted data <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        ) : null}
      </div>
      <ValidationReportView
        report={submission.report}
        errors={submission.errors ?? []}
        warnings={submission.warnings ?? []}
      />
    </SectionCard>
  );
}
