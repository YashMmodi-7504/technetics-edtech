"use client";

import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { Search } from "lucide-react";
import { Field, FormError, NativeSelect } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api/client";
import { useApiQuery } from "@/lib/api/hooks";
import type { Items, MentorRow, UserRef } from "@/lib/api/types";

type AdmissionDecision = "admit" | "hold" | "reject";

/** `POST /admin/students/{id}/admission` — admitting requires choosing a mentor. */
export function AdmissionDialog({
  student,
  trigger,
  defaultDecision = "admit",
}: {
  student: UserRef;
  trigger: ReactNode;
  defaultDecision?: AdmissionDecision;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [decision, setDecision] = useState<AdmissionDecision>(defaultDecision);
  const [mentorId, setMentorId] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mentors = useApiQuery<Items<MentorRow>>(["admin", "mentors"], "/admin/mentors", undefined, { enabled: open });

  const decide = useMutation({
    mutationFn: () =>
      api.post<{ enrolment_status: string }>(`/admin/students/${student.id}/admission`, {
        decision,
        ...(decision === "admit" ? { mentor_id: mentorId } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    onSuccess: (res) => {
      toast.success(`${student.full_name}: ${res.enrolment_status.replace(/_/g, " ")}.`);
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      void queryClient.invalidateQueries({ queryKey: ["staff", "students", student.id] });
    },
    onError: (e) => setError(errorMessage(e)),
  });

  function submit() {
    setError(null);
    if (decision === "admit" && !mentorId) {
      setError("Choose a mentor to admit this student.");
      return;
    }
    if (decision !== "admit" && !note.trim()) {
      setError("Add a note explaining this decision.");
      return;
    }
    decide.mutate();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setDecision(defaultDecision);
          setError(null);
        }
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Admission decision for {student.full_name}</DialogTitle>
          <DialogDescription>
            Admitting creates the student&apos;s four phases (Phase 1 unlocked) and assigns the mentor in one step.
          </DialogDescription>
        </DialogHeader>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Decision</legend>
          <div className="flex flex-wrap gap-2">
            {(["admit", "hold", "reject"] as const).map((d) => (
              <label key={d} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm capitalize">
                <input type="radio" name="admission-decision" checked={decision === d} onChange={() => setDecision(d)} className="size-4 accent-[var(--primary)]" />
                {d}
              </label>
            ))}
          </div>
        </fieldset>
        {decision === "admit" ? (
          <Field id="admit-mentor" label="Mentor" required>
            {(p) => (
              <NativeSelect {...p} value={mentorId} onChange={(e) => setMentorId(e.target.value)} disabled={mentors.isPending}>
                <option value="">{mentors.isPending ? "Loading mentors…" : "Choose a mentor…"}</option>
                {mentors.data?.items.map((m) => (
                  <option key={m.id} value={m.id} disabled={m.assigned >= m.max_students}>
                    {m.full_name} ({m.assigned}/{m.max_students}){m.assigned >= m.max_students ? " — full" : ""}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
        ) : null}
        {mentors.error ? <FormError message={errorMessage(mentors.error)} /> : null}
        <Field id="admit-note" label="Note" required={decision !== "admit"} hint={decision === "admit" ? "Optional" : "Shared with the audit log."}>
          {(p) => <Textarea {...p} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
        <FormError message={error} />
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={decide.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={decide.isPending}>
            {decide.isPending ? "Saving…" : decision === "admit" ? "Admit student" : decision === "hold" ? "Put on hold" : "Reject application"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Generic "reason required" action (suspend, reactivate, revoke guardian consent). */
export function ReasonActionDialog({
  trigger,
  title,
  description,
  confirmLabel,
  destructive,
  minLength = 5,
  onConfirm,
}: {
  trigger: ReactNode;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  minLength?: number;
  onConfirm: (reason: string) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function confirm() {
    setError(null);
    if (reason.trim().length < minLength) {
      setError(`Enter a reason of at least ${minLength} characters.`);
      return;
    }
    setPending(true);
    try {
      await onConfirm(reason.trim());
      setOpen(false);
      setReason("");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-2">{description}</div>
          </DialogDescription>
        </DialogHeader>
        <Field id="action-reason" label="Reason" required hint="Recorded in the audit log.">
          {(p) => <Textarea {...p} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
        <FormError message={error} />
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
            Cancel
          </Button>
          <Button variant={destructive ? "destructive" : "default"} onClick={() => void confirm()} disabled={pending}>
            {pending ? "Working…" : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Searchable checkbox list for choosing several ids (roles, skills). */
export function MultiCheckList({
  id,
  label,
  options,
  value,
  onChange,
  error,
  height = "max-h-56",
}: {
  id: string;
  label: string;
  options: { id: string; label: string; hint?: string }[];
  value: string[];
  onChange: (ids: string[]) => void;
  error?: string;
  height?: string;
}) {
  const [q, setQ] = useState("");
  const filtered = options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <fieldset className="space-y-2" aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="text-sm font-medium">
        {label} <span className="text-xs font-normal text-muted-foreground">({value.length} selected)</span>
      </legend>
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input aria-label={`Filter ${label.toLowerCase()}`} className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ul className={`${height} divide-y overflow-y-auto rounded-lg border`}>
        {filtered.length === 0 ? <li className="px-3 py-2 text-sm text-muted-foreground">No matches.</li> : null}
        {filtered.map((o) => (
          <li key={o.id}>
            <label className="flex min-h-10 cursor-pointer items-center gap-2.5 px-3 py-1.5 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-[var(--primary)]"
                checked={value.includes(o.id)}
                onChange={(e) => onChange(e.target.checked ? [...value, o.id] : value.filter((v) => v !== o.id))}
              />
              <span className="flex-1">{o.label}</span>
              {o.hint ? <span className="text-xs text-muted-foreground">{o.hint}</span> : null}
            </label>
          </li>
        ))}
      </ul>
      {error ? (
        <p id={`${id}-error`} className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

/** Small create-dialog wrapper used by the catalog pages. */
export function CreateDialog({
  trigger,
  title,
  description,
  children,
  open,
  onOpenChange,
}: {
  trigger: ReactNode;
  title: string;
  description?: string;
  children: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
