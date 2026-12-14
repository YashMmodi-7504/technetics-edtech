"use client";

import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { useStudentPhases } from "@/components/layout/nav";
import { AdmissionBanner, Banner, GuardianConsentBanner, JobReadyBanner, blockedReason, isJobReady } from "@/components/student/gates";
import { RecentNotificationsCard } from "@/components/notifications/recent-notifications";
import { JourneyHero, JourneySummaryCard, NextStepCard, PhaseCard, PreferredRoleCard } from "@/components/student/journey";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState, LoadingSkeleton, QueryView } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { useApiQuery } from "@/lib/api/hooks";
import { usePhase1Overview } from "@/lib/api/phase1";
import type { MeOut, StudentDashboard } from "@/lib/api/types";
import { useMe } from "@/lib/hooks/use-me";
import { canOpenPhase } from "@/lib/phase-access";

function AdmittedDashboard({ me }: { me: MeOut }) {
  const dashboard = useApiQuery<StudentDashboard>(["student", "dashboard"], "/student/dashboard");
  // The server's access decision per phase (shared with the sidebar). Under the all-phase access
  // policy a phase still locked in the sequence can be opened (shown as "Open", never completed).
  const access = useStudentPhases(true);
  // Real core skills chosen in Phase 1 (if any); the dashboard works without them.
  const phase1 = usePhase1Overview();
  const firstName = me.full_name.split(" ")[0];
  const jobReady = isJobReady(me);

  return (
    <QueryView query={dashboard} loading={<LoadingSkeleton variant="page" />}>
      {(d) => {
        const phases = [...d.phases].sort((a, b) => a.phase_number - b.phase_number);
        const accessible = new Map((access.data ?? []).map((p) => [p.phase_number, canOpenPhase(p)]));
        const current = phases.find((p) => p.phase_number === me.student?.current_phase);
        // Just unlocked: Phase 1 is open and the student hasn't chosen a target role yet.
        const justUnlocked = !jobReady && current?.phase_number === 1 && current.status === "in_progress" && !d.selected_role;
        return (
          <div className="space-y-7">
            <JourneyHero firstName={firstName} phases={phases} jobReady={jobReady} />
            {jobReady ? <JobReadyBanner /> : null}
            {justUnlocked ? (
              <Banner
                icon={<CheckCircle2 aria-hidden="true" className="size-5 text-success" />}
                title="Profile completed — Phase 1 is now available"
                action={
                  <Button asChild>
                    <Link href="/student/phase-1">
                      Start Phase 1 <ArrowRight aria-hidden="true" />
                    </Link>
                  </Button>
                }
              >
                Start building your core skills: research your target roles in Phase 1 · Core Skills.
              </Banner>
            ) : null}
            <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-3">
              <div className="lg:col-span-2">
                <NextStepCard phase={current} label={d.next_action.label} href={d.next_action.href} jobReady={jobReady} phases={phases} />
              </div>
              <RecentNotificationsCard />
            </div>
            <section aria-labelledby="phases-heading" className="space-y-4">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="text-eyebrow text-primary">Programme</p>
                  <h2 id="phases-heading" className="mt-1 font-heading text-xl font-bold tracking-tight">
                    Your four phases
                  </h2>
                  <p className="mt-0.5 text-sm text-muted-foreground">Status and progress are checked on the server.</p>
                </div>
                <Button asChild variant="ghost" size="sm" className="shrink-0 text-primary">
                  <Link href="/student/progress">
                    All details <ArrowRight aria-hidden="true" />
                  </Link>
                </Button>
              </div>
              <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
                {phases.map((p) => (
                  <PhaseCard key={p.phase_number} phase={p} accessible={accessible.get(p.phase_number) ?? false} />
                ))}
              </div>
            </section>
            <div className="grid grid-cols-1 items-stretch gap-5 xl:grid-cols-2">
              <PreferredRoleCard
                role={d.selected_role?.title ?? phase1.data?.preferred_role?.title ?? null}
                coreSkills={phase1.data?.core_skills ?? []}
                action={
                  <Button asChild variant="outline" size="sm">
                    <Link href={d.selected_role ? "/student/phase-1/analysis" : "/student/phase-1"}>
                      {d.selected_role ? "View details" : "Open Phase 1"}
                    </Link>
                  </Button>
                }
              />
              <JourneySummaryCard phases={phases.map((p) => ({ ...p, accessible: accessible.get(p.phase_number) ?? false }))} />
            </div>
          </div>
        );
      }}
    </QueryView>
  );
}

export default function StudentDashboardPage() {
  const me = useMe();
  if (me.isPending) return <LoadingSkeleton variant="page" />;
  if (me.error || !me.data) return <ErrorState error={me.error} onRetry={() => void me.refetch()} />;
  const reason = blockedReason(me.data);
  const firstName = me.data.full_name.split(" ")[0];

  if (!reason) return <AdmittedDashboard me={me.data} />;
  return (
    <div className="space-y-6">
      <PageHeader title={`Welcome, ${firstName}`} description="Your path to job readiness, one phase at a time." />
      {reason === "consent" ? <GuardianConsentBanner /> : <AdmissionBanner me={me.data} />}
    </div>
  );
}
