"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { AdmittedOnly } from "@/components/student/gates";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Field } from "@/components/shared/form";
import { DetailList, PageHeader, SectionCard } from "@/components/shared/page-header";
import { PhaseStepper } from "@/components/shared/phase-stepper";
import { EmptyState, LoadingSkeleton, QueryView } from "@/components/shared/states";
import { StatusBadge } from "@/components/shared/status-badge";
import { PhaseHistory, RequirementChecklist } from "@/components/shared/submissions";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api/client";
import { useApiQuery } from "@/lib/api/hooks";
import { keys } from "@/lib/api/keys";
import type { PhaseProgress, PhaseReviewOut } from "@/lib/api/types";
import { formatDate, formatDateTime } from "@/lib/format";

function SubmitPhase({ phase }: { phase: PhaseProgress }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const submit = useMutation({
    mutationFn: () => api.post<PhaseProgress>(`/student/phases/${phase.phase_number}/submit`, note.trim() ? { note: note.trim() } : {}),
    onSuccess: () => {
      toast.success(`Phase ${phase.phase_number} sent to your mentor for review.`);
      setOpen(false);
      setNote("");
      void queryClient.invalidateQueries({ queryKey: ["student"] });
    },
    // 409 requirements_not_met: the API's detail explains which requirement is missing.
    onError: (e) => {
      setOpen(false);
      toast.error(errorMessage(e));
    },
  });
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      trigger={<Button size="lg">Submit Phase {phase.phase_number} for review</Button>}
      title={`Submit Phase ${phase.phase_number}?`}
      description={<p>Your mentor reviews everything in this phase. If they approve it, the next phase unlocks.</p>}
      confirmLabel="Submit for review"
      pending={submit.isPending}
      onConfirm={() => submit.mutate()}
    >
      <Field id={`phase-note-${phase.phase_number}`} label="Note for your mentor" hint="Optional">
        {(p) => <Textarea {...p} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>
    </ConfirmDialog>
  );
}

function PhasePanel({ phase }: { phase: PhaseProgress }) {
  const history = useApiQuery<PhaseReviewOut[]>(keys.phaseHistory(phase.phase_number), `/student/phases/${phase.phase_number}/history`, undefined, {
    enabled: phase.status !== "locked",
  });
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <SectionCard
          title={`Phase ${phase.phase_number}: ${phase.name}`}
          actions={<StatusBadge status={phase.status} />}
        >
          <div className="space-y-5">
            <DetailList
              items={[
                { label: "Progress", value: `${Math.round(phase.progress_pct)}%` },
                { label: "Unlocked", value: formatDate(phase.unlocked_at) },
                { label: "Due", value: formatDate(phase.due_at, "No deadline") },
                { label: "Submitted", value: formatDateTime(phase.submitted_at) },
                { label: "Completed", value: formatDateTime(phase.completed_at) },
              ]}
            />
            <div>
              <h3 className="mb-2 text-sm font-semibold">What you need to complete</h3>
              <RequirementChecklist requirements={phase.requirements} />
            </div>
            {phase.allowed_actions.includes("submit") ? (
              <SubmitPhase phase={phase} />
            ) : phase.status === "pending_review" ? (
              <p className="text-sm text-muted-foreground">Your mentor is reviewing this phase.</p>
            ) : phase.status === "locked" ? (
              <p className="text-sm text-muted-foreground">This phase unlocks after the previous phase is approved.</p>
            ) : null}
          </div>
        </SectionCard>
      </div>
      <SectionCard title="History and mentor comments">
        {phase.status === "locked" ? (
          <p className="text-sm text-muted-foreground">No activity yet.</p>
        ) : (
          <QueryView query={history} loading={<LoadingSkeleton rows={2} />}>
            {(h) => <PhaseHistory history={h} />}
          </QueryView>
        )}
      </SectionCard>
    </div>
  );
}

function Progress() {
  const phases = useApiQuery<PhaseProgress[]>(keys.phases, "/student/phases");
  return (
    <div className="space-y-6">
      <PageHeader title="Progress" description="Track each phase, see what's left and submit a phase when you're ready." />
      <QueryView
        query={phases}
        loading={<LoadingSkeleton variant="page" />}
        isEmpty={(p) => p.length === 0}
        empty={<EmptyState title="No phases yet" description="Your phases appear once you're admitted to the programme." />}
      >
        {(list) => {
          const sorted = [...list].sort((a, b) => a.phase_number - b.phase_number);
          const current = sorted.find((p) => p.status !== "completed" && p.status !== "locked") ?? sorted[0];
          return (
            <div className="space-y-6">
              <PhaseStepper phases={sorted} />
              <Tabs defaultValue={String(current.phase_number)}>
                <TabsList className="flex-wrap">
                  {sorted.map((p) => (
                    <TabsTrigger key={p.phase_number} value={String(p.phase_number)}>
                      Phase {p.phase_number}
                    </TabsTrigger>
                  ))}
                </TabsList>
                {sorted.map((p) => (
                  <TabsContent key={p.phase_number} value={String(p.phase_number)} className="pt-4">
                    <PhasePanel phase={p} />
                  </TabsContent>
                ))}
              </Tabs>
            </div>
          );
        }}
      </QueryView>
    </div>
  );
}

export default function ProgressPage() {
  return (
    <AdmittedOnly>
      <Progress />
    </AdmittedOnly>
  );
}
