"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";
import { CalendarClock, Lock, Unlock } from "lucide-react";
import { PageHeader, SectionCard } from "@/components/shared/page-header";
import { PhaseStepper } from "@/components/shared/phase-stepper";
import { EmptyState, LoadingSkeleton, QueryView } from "@/components/shared/states";
import { StatusBadge } from "@/components/shared/status-badge";
import { AdmittedOnly } from "@/components/student/gates";
import { Button } from "@/components/ui/button";
import { useApiQuery } from "@/lib/api/hooks";
import { keys } from "@/lib/api/keys";
import type { PhaseProgress } from "@/lib/api/types";
import { formatDate } from "@/lib/format";
import { canOpenPhase, isOpenedEarly } from "@/lib/phase-access";

/**
 * Phases 2-4 status. Their workflows have not been specified by Technetics yet, so this page
 * shows only the server-side lock state and never invents tasks or content.
 */
export default function PhaseStatusPage() {
  const params = useParams<{ n: string }>();
  const n = Number(params.n);
  const router = useRouter();
  const phases = useApiQuery<PhaseProgress[]>(keys.phases, "/student/phases");
  useEffect(() => {
    if (n === 2) router.replace("/student/phase-2"); // Phases 2-4 have their own workspaces
    if (n === 3) router.replace("/student/phase-3");
    if (n === 4) router.replace("/student/phase-4");
  }, [n, router]);
  if (n === 1) {
    return (
      <>
        <h1 className="sr-only">Phase 1</h1>
        <EmptyState
          title="Phase 1 has its own workspace"
          action={
            <Button asChild>
              <Link href="/student/phase-1">Open Phase 1</Link>
            </Button>
          }
        />
      </>
    );
  }
  return (
    <AdmittedOnly>
      <QueryView query={phases} loading={<LoadingSkeleton variant="page" />}>
        {(data) => {
          const phase = data.find((p) => p.phase_number === n);
          if (!phase || n < 2 || n > 4) return <EmptyState title="Phase not found" />;
          const locked = !canOpenPhase(phase);
          const openedEarly = isOpenedEarly(phase);
          return (
            <div className="space-y-6">
              <PageHeader
                title={`Phase ${n} · ${phase.name}`}
                meta={<StatusBadge status={phase.status} label={openedEarly ? "Open" : undefined} />}
              />
              <PhaseStepper phases={data} />
              {locked ? (
                <SectionCard>
                  <div className="flex items-start gap-3">
                    <Lock aria-hidden="true" className="mt-0.5 size-5 text-muted-foreground" />
                    <div className="space-y-1">
                      <p className="font-semibold">Phase {n} is locked</p>
                      <p className="text-sm text-muted-foreground">
                        {n === 2
                          ? "It unlocks automatically when your Phase 1 consolidated PDF passes validation."
                          : `It unlocks when Phase ${n - 1} is completed.`}
                      </p>
                      {n === 2 ? (
                        <Button asChild variant="outline" size="sm" className="mt-2">
                          <Link href="/student/phase-1">Go to Phase 1</Link>
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </SectionCard>
              ) : (
                <SectionCard>
                  <div className="flex items-start gap-3">
                    <Unlock aria-hidden="true" className="mt-0.5 size-5 text-success" />
                    <div className="space-y-1">
                      <p className="font-semibold">{openedEarly ? `Phase ${n} is open` : `Phase ${n} is unlocked`}</p>
                      {phase.unlocked_at ? (
                        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                          <CalendarClock aria-hidden="true" className="size-4" /> Unlocked on {formatDate(phase.unlocked_at)}
                        </p>
                      ) : null}
                      <p className="text-sm text-muted-foreground">
                        Technetics will publish the {phase.name} activities here. Your mentor will guide you on what
                        to do next.
                      </p>
                    </div>
                  </div>
                </SectionCard>
              )}
            </div>
          );
        }}
      </QueryView>
    </AdmittedOnly>
  );
}
