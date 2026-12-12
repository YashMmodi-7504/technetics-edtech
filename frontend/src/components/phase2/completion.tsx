"use client";

import Link from "next/link";
import { toast } from "@/lib/toast";
import { ArrowRight, CheckCircle2, Info, Lock, Send, XCircle } from "lucide-react";
import { cn } from "cn";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { SectionCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/api/client";
import { useSubmitPhase2, type Phase2Completion } from "@/lib/api/phase2";

/** The server-evaluated completion criteria and the submit action (the API is authoritative). */
export function CompletionCard({ completion }: { completion: Phase2Completion }) {
  const submit = useSubmitPhase2();
  const { state } = completion;
  return (
    <SectionCard
      title="Phase 2 completion"
      description="Checked on the server from your saved project, tasks, completed periods and evidence."
    >
      <div className="space-y-4">
        <div role="region" aria-label="Phase 2 completion criteria" tabIndex={0} className="overflow-x-auto focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15">
          <table className="w-full text-sm">
            <caption className="sr-only">Phase 2 completion criteria</caption>
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="py-1.5 pr-3 font-medium">Requirement</th>
                <th className="px-2 py-1.5 text-right font-medium">Target</th>
                <th className="px-2 py-1.5 text-right font-medium">Actual</th>
                <th className="py-1.5 pl-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {completion.criteria.map((c) => (
                <tr key={c.code} className="border-t align-top" data-testid={`criterion-${c.code}`}>
                  <td className="py-2 pr-3">
                    <span className="font-medium">{c.title}</span>
                    {c.hint ? <span className="mt-0.5 block text-xs text-muted-foreground">{c.hint}</span> : null}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">{c.target}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{c.current}</td>
                  <td className="py-2 pl-2 whitespace-nowrap">
                    {c.met ? (
                      <span className="inline-flex items-center gap-1 text-success">
                        <CheckCircle2 aria-hidden="true" className="size-4" /> Met
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <XCircle aria-hidden="true" className="size-4" /> Not met
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p
          role="status"
          className={cn(
            "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm",
            state === "completed" || state === "ready" ? "border-success/30 bg-success-bg" : state === "ready_not_eligible" ? "border-warning/30 bg-warning-bg" : "border-primary/20 bg-surface-tint",
          )}
        >
          {state === "completed" ? (
            <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
          ) : state === "ready_not_eligible" ? (
            <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
          ) : (
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
          )}
          {completion.message}
        </p>
        {state === "ready" ? (
          <ConfirmDialog
            trigger={
              <Button size="lg">
                <Send aria-hidden="true" /> Submit Phase 2
              </Button>
            }
            title="Submit Phase 2?"
            description="Every completion criterion is checked again on the server. After submitting, your Phase 2 project, tasks and evidence can no longer be changed, and Phase 3 opens."
            confirmLabel="Submit Phase 2"
            pending={submit.isPending}
            onConfirm={() =>
              submit.mutateAsync().then(
                () => toast.success("Phase 2 is complete. Phase 3 is unlocked."),
                (e: unknown) => toast.error(errorMessage(e)),
              )
            }
          />
        ) : state === "completed" ? (
          <Button asChild size="lg">
            <Link href="/student/phase-3">
              Go to Phase 3 <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        ) : (
          <Button size="lg" disabled>
            <Send aria-hidden="true" /> Submit Phase 2
          </Button>
        )}
      </div>
    </SectionCard>
  );
}
