"use client";

import { useState, type ReactNode } from "react";
import { Download, Star } from "lucide-react";
import { ValidationReportView } from "@/components/phase1/shared";
import { GenericDetails } from "@/components/staff/generic-details";
import { DetailList, PageHeader, SectionCard } from "@/components/shared/page-header";
import { PhaseStepper } from "@/components/shared/phase-stepper";
import { EmptyState, ErrorState, LoadingSkeleton, QueryView } from "@/components/shared/states";
import { StatusBadge } from "@/components/shared/status-badge";
import { RequirementChecklist } from "@/components/shared/submissions";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useApiQuery } from "@/lib/api/hooks";
import { STATUS_LABEL, type Phase1Overview, type Phase1Role, type Submission } from "@/lib/api/phase1";
import type { StaffStudent } from "@/lib/api/types";
import { formatBytes, formatDate, formatDateTime } from "@/lib/format";

const staffKey = (id: string, part: string) => ["staff", "students", id, part] as const;

interface StaffPhase1 {
  overview: Phase1Overview;
  roles: Phase1Role[];
  submissions: Submission[];
}

function Overview({ s }: { s: StaffStudent }) {
  return (
    <div className="space-y-6">
      {s.phases.length ? <PhaseStepper phases={s.phases} /> : null}
      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard title="Enrolment">
          <DetailList
            items={[
              { label: "Email", value: s.email },
              { label: "Admission", value: <StatusBadge status={s.enrolment.status} /> },
              { label: "Applied", value: formatDate(s.enrolment.applied_at) },
              { label: "Decided", value: formatDate(s.enrolment.decided_at) },
              { label: "Mentor", value: s.mentor?.full_name ?? "Not assigned" },
              { label: "Minor", value: s.is_minor ? "Yes" : "No" },
              {
                label: "Guardian consent",
                value: s.is_minor ? <StatusBadge status={s.guardian_consent_status ?? "requested"} /> : "Not required",
              },
            ]}
          />
        </SectionCard>
        <SectionCard title="Profile">
          <GenericDetails data={s.profile} />
        </SectionCard>
      </div>
      {s.phases.length ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[...s.phases]
            .sort((a, b) => a.phase_number - b.phase_number)
            .map((p) => (
              <SectionCard key={p.phase_number} title={`Phase ${p.phase_number}: ${p.name}`} actions={<StatusBadge status={p.status} />}>
                <RequirementChecklist requirements={p.requirements} />
              </SectionCard>
            ))}
        </div>
      ) : (
        <EmptyState title="No phases yet" description="Phases are created when the student is admitted." />
      )}
    </div>
  );
}

/** Read-only view of the student's Phase 1 research (mentor: assigned only; admin: all). */
function Phase1Tab({ id }: { id: string }) {
  const data = useApiQuery<StaffPhase1>(staffKey(id, "phase-1"), `/staff/students/${id}/phase-1`);
  const [selected, setSelected] = useState<string | null>(null);
  const detail = useApiQuery<Submission>(
    staffKey(id, `phase-1-submission-${selected ?? "none"}`),
    `/staff/students/${id}/phase-1/submissions/${selected}`,
    undefined,
    { enabled: Boolean(selected) },
  );
  return (
    <QueryView query={data} loading={<LoadingSkeleton rows={4} />}>
      {(d) => (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-4">
            <SectionCard title="Steps done">
              <p className="font-heading text-xl font-semibold">
                {d.overview.steps.filter((s) => s.completed).length} / {d.overview.steps.length}
              </p>
            </SectionCard>
            <SectionCard title="Roles">
              <p className="font-heading text-xl font-semibold">
                {d.overview.roles.count} / {d.overview.roles.limit}
              </p>
            </SectionCard>
            <SectionCard title="Findings complete">
              <p className="font-heading text-xl font-semibold">
                {d.overview.roles.findings_complete} / {d.overview.roles.limit}
              </p>
            </SectionCard>
            <SectionCard title="PDF">
              <StatusBadge status={d.overview.submission.status} label={STATUS_LABEL[d.overview.submission.status]} />
            </SectionCard>
          </div>
          <SectionCard title="Preferred role and core skills">
            {d.overview.preferred_role ? (
              <p className="text-sm">
                <span className="font-semibold">{d.overview.preferred_role.title}</span>
                {d.overview.core_skills.length
                  ? ` · core skills: ${d.overview.core_skills.join(", ")}`
                  : " · no core skills selected"}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">Not chosen yet.</p>
            )}
          </SectionCard>
          <SectionCard title="Recorded roles">
            {d.roles.length === 0 ? (
              <p className="text-sm text-muted-foreground">No roles recorded yet.</p>
            ) : (
              <ol className="divide-y">
                {d.roles.map((r) => (
                  <li key={r.id} className="py-2 text-sm">
                    <p className="flex items-center gap-1.5 font-medium">
                      {r.sequence}. {r.title}
                      {r.is_preferred ? (
                        <Star aria-label="Preferred role" className="size-4 fill-warning text-warning" />
                      ) : null}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Skills: {r.skills.map((x) => x.name).join(", ") || "—"} · Tools:{" "}
                      {r.tools.map((x) => x.name).join(", ") || "—"}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </SectionCard>
          <SectionCard title="PDF submissions" description="Decided automatically by the rule-based validator. Read-only.">
            {d.submissions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No uploads yet.</p>
            ) : (
              <ul className="divide-y">
                {d.submissions.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <div>
                      <p className="font-medium">
                        Attempt {s.attempt_no} · {s.original_name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(s.submitted_at)} · {formatBytes(s.size_bytes)} · {s.error_count} issue(s)
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={s.status} label={STATUS_LABEL[s.status]} />
                      <Button size="xs" variant="ghost" onClick={() => setSelected(selected === s.id ? null : s.id)}>
                        {selected === s.id ? "Hide report" : "Report"}
                      </Button>
                      <Button asChild size="xs" variant="outline">
                        <a href={`/api/v1/staff/students/${id}/phase-1/submissions/${s.id}/file`}>
                          <Download aria-hidden="true" /> PDF
                        </a>
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {selected ? (
              <div className="mt-4">
                {detail.isPending ? (
                  <LoadingSkeleton rows={3} />
                ) : detail.error ? (
                  <ErrorState error={detail.error} />
                ) : detail.data ? (
                  <ValidationReportView
                    report={detail.data.report}
                    errors={detail.data.errors ?? []}
                    warnings={detail.data.warnings ?? []}
                  />
                ) : null}
              </div>
            ) : null}
          </SectionCard>
        </div>
      )}
    </QueryView>
  );
}

/** Student 360 from the `/staff/students/{id}/...` endpoints (mentor: assigned only; admin: all). */
export function Student360({
  id,
  back,
  actions,
  extra,
}: {
  id: string;
  back: { href: string; label: string };
  actions?: (s: StaffStudent) => ReactNode;
  extra?: (s: StaffStudent) => ReactNode;
}) {
  const student = useApiQuery<StaffStudent>(staffKey(id, "overview"), `/staff/students/${id}`);
  return (
    <QueryView query={student} loading={<LoadingSkeleton variant="page" />}>
      {(s) => (
        <div className="space-y-6">
          <PageHeader
            back={back}
            title={s.student.full_name}
            description={s.email}
            meta={<StatusBadge status={s.enrolment.status} />}
            actions={actions?.(s)}
          />
          {extra?.(s)}
          <Tabs defaultValue="overview">
            <TabsList className="flex-wrap">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="phase-1">Phase 1 · Core Skills</TabsTrigger>
            </TabsList>
            <TabsContent value="overview" className="pt-4">
              <Overview s={s} />
            </TabsContent>
            <TabsContent value="phase-1" className="pt-4">
              {s.phases.length ? (
                <Phase1Tab id={id} />
              ) : (
                <EmptyState title="Not admitted yet" description="Phase 1 opens after admission." />
              )}
            </TabsContent>
          </Tabs>
        </div>
      )}
    </QueryView>
  );
}

export { staffKey };
