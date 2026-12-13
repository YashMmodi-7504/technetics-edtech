"use client";

import { useState, type FormEvent } from "react";
import { CheckCircle2, ExternalLink, Pencil, Save, Trash2 } from "lucide-react";
import { EXAMPLE_ROLES, FIELD_LIMITS, jobErrors, type JobErrors as Errors } from "@/components/phase4/interview-prep/content";
import { InterviewPrepPage, Note, Phase1Snapshot, StepFooter, StepHeader } from "@/components/phase4/interview-prep/ui";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Field } from "@/components/shared/form";
import { SectionCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage, isApiError } from "@/lib/api/client";
import { useClearInterviewJob, useSaveInterviewJob, type InterviewJob, type InterviewJobInput, type Phase4Overview } from "@/lib/api/phase4";
import { toast } from "@/lib/toast";

const EMPTY: InterviewJobInput = { role: "", company: "", description: "", details: "", link: "" };

function fromJob(job: InterviewJob | null): InterviewJobInput {
  return job ? { role: job.role, company: job.company, description: job.description, details: job.details, link: job.link } : EMPTY;
}

function Counter({ value, max }: { value: string; max: number }) {
  return (
    <span className="tabular-nums">
      {value.trim().length.toLocaleString("en-IN")} / {max.toLocaleString("en-IN")} characters
    </span>
  );
}

function SavedJob({ job, editable, onEdit }: { job: InterviewJob; editable: boolean; onEdit: () => void }) {
  const clear = useClearInterviewJob();
  const rows: { label: string; value: string }[] = [
    { label: "Company", value: job.company },
    { label: "Job description", value: job.description },
    { label: "Additional details", value: job.details },
  ];
  return (
    <SectionCard title="Your saved job">
      <div role="status" className="mb-4 flex items-start gap-2 rounded-lg border border-success/30 bg-success-bg px-3 py-2 text-sm">
        <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
        <span>Job details saved. You can come back and edit them at any time.</span>
      </div>
      <dl className="space-y-4">
        <div>
          <dt className="text-eyebrow text-text-subtle">Role / designation</dt>
          <dd className="mt-1 text-lg font-semibold break-words">{job.role}</dd>
        </div>
        {rows.map((r) => (
          <div key={r.label}>
            <dt className="text-eyebrow text-text-subtle">{r.label}</dt>
            <dd className="mt-1 text-sm whitespace-pre-line break-words">{r.value || <span className="text-muted-foreground">Not added</span>}</dd>
          </div>
        ))}
        <div>
          <dt className="text-eyebrow text-text-subtle">Application link</dt>
          <dd className="mt-1 text-sm break-all">
            {job.link ? (
              <a href={job.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-2">
                {job.link} <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            ) : (
              <span className="text-muted-foreground">Not added</span>
            )}
          </dd>
        </div>
      </dl>
      {editable ? (
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          <Button type="button" onClick={onEdit}>
            <Pencil aria-hidden="true" /> Edit Details
          </Button>
          <ConfirmDialog
            trigger={
              <Button type="button" variant="outline">
                <Trash2 aria-hidden="true" /> Clear Details
              </Button>
            }
            title="Clear your job details?"
            description="Your saved role, company, job description, additional details and link are removed. You can add a job again at any time."
            confirmLabel="Clear Details"
            destructive
            pending={clear.isPending}
            onConfirm={() =>
              clear.mutateAsync().then(
                () => toast.success("Job details cleared."),
                (e: unknown) => toast.error(errorMessage(e)),
              )
            }
          />
        </div>
      ) : null}
    </SectionCard>
  );
}

function JobForm({ job, onDone }: { job: InterviewJob | null; onDone: () => void }) {
  const save = useSaveInterviewJob();
  const [form, setForm] = useState<InterviewJobInput>(() => fromJob(job));
  const [errors, setErrors] = useState<Errors>({});
  const set = (k: keyof InterviewJobInput) => (v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    const e = jobErrors(form);
    setErrors(e);
    if (Object.keys(e).length) {
      document.getElementById(`job-${Object.keys(e)[0]}`)?.focus();
      return;
    }
    save.mutate(form, {
      onSuccess: () => {
        toast.success("Job details saved.");
        onDone();
      },
      onError: (err) => {
        if (isApiError(err) && err.errors.length) {
          const next: Errors = {};
          for (const fe of err.errors) if (fe.field in EMPTY) next[fe.field as keyof InterviewJobInput] = fe.message;
          setErrors(next);
        }
        toast.error(errorMessage(err));
      },
    });
  };

  return (
    <SectionCard title={job ? "Edit your job details" : "Your job details"} description="Only the role is required. Add more details for more specific questions.">
      <form noValidate onSubmit={submit} className="space-y-5" aria-label="Job details">
        <Field id="job-role" label="Role / designation" required error={errors.role} hint={`For example: ${EXAMPLE_ROLES.join(", ")}.`}>
          {(p) => <Input {...p} value={form.role} onChange={(e) => set("role")(e.target.value)} maxLength={FIELD_LIMITS.role.max + 20} autoComplete="off" />}
        </Field>
        <div className="flex flex-wrap gap-2" aria-label="Example roles">
          {EXAMPLE_ROLES.map((r) => (
            <Button key={r} type="button" size="sm" variant="outline" onClick={() => set("role")(r)}>
              {r}
            </Button>
          ))}
        </div>
        <Field id="job-company" label="Company (optional)" error={errors.company}>
          {(p) => <Input {...p} value={form.company} onChange={(e) => set("company")(e.target.value)} maxLength={FIELD_LIMITS.company.max + 20} autoComplete="organization" />}
        </Field>
        <Field id="job-description" label="Job description (optional)" error={errors.description} hint={<Counter value={form.description} max={FIELD_LIMITS.description.max} />}>
          {(p) => <Textarea {...p} rows={6} value={form.description} onChange={(e) => set("description")(e.target.value)} placeholder="Paste the job description, if you have one." />}
        </Field>
        <Field id="job-details" label="Additional details (optional)" error={errors.details} hint={<Counter value={form.details} max={FIELD_LIMITS.details.max} />}>
          {(p) => <Textarea {...p} rows={3} value={form.details} onChange={(e) => set("details")(e.target.value)} placeholder="For example: experience level, location, interview rounds you know about." />}
        </Field>
        <Field id="job-link" label="Application link (optional)" error={errors.link} hint="The full web address of the job advert or application page.">
          {(p) => <Input {...p} type="url" inputMode="url" value={form.link} onChange={(e) => set("link")(e.target.value)} placeholder="https://" autoComplete="url" />}
        </Field>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="submit" size="lg" disabled={save.isPending}>
            <Save aria-hidden="true" /> {save.isPending ? "Saving…" : "Save Job Details"}
          </Button>
          {job ? (
            <Button type="button" size="lg" variant="outline" onClick={onDone} disabled={save.isPending}>
              Cancel
            </Button>
          ) : null}
        </div>
      </form>
    </SectionCard>
  );
}

function Step1({ data }: { data: Phase4Overview }) {
  const job = data.interview_job;
  const [editing, setEditing] = useState(false);
  const showForm = data.editable && (!job || editing);
  return (
    <>
      <StepHeader step="job" />
      <div className="space-y-6">
        <Note>Only these job details are saved to your account. Your interview questions and answers are never saved on the platform.</Note>
        {showForm ? <JobForm job={job} onDone={() => setEditing(false)} /> : job ? <SavedJob job={job} editable={data.editable} onEdit={() => setEditing(true)} /> : <Note>No job was saved before Phase 4 was completed.</Note>}
        <Phase1Snapshot />
      </div>
      <StepFooter step="job" />
    </>
  );
}

export default function InterviewPrepJobPage() {
  return (
    <InterviewPrepPage title="Step 1 · Add Your Job Opportunity" crumb="Step 1 · Your job" description="Save the job role you are preparing for. Everything else is optional.">
      {(data) => <Step1 data={data} />}
    </InterviewPrepPage>
  );
}
