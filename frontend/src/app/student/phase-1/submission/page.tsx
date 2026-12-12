"use client";

import { useState } from "react";
import { LatestResult, PdfUploader } from "@/components/phase1/pdf-upload";
import { Phase1Tabs, ValidationReportView } from "@/components/phase1/shared";
import { PhaseIconTile, phaseEyebrow } from "@/components/shared/phase-theme";
import { PageHeader, SectionCard } from "@/components/shared/page-header";
import { ErrorState, LoadingSkeleton, QueryView } from "@/components/shared/states";
import { StatusBadge } from "@/components/shared/status-badge";
import { AdmittedOnly } from "@/components/student/gates";
import { Button } from "@/components/ui/button";
import { STATUS_LABEL, usePhase1Overview, useSubmission, useSubmissions } from "@/lib/api/phase1";
import { formatDateTime } from "@/lib/format";

function History({ latestId }: { latestId: string | null }) {
  const list = useSubmissions();
  const [selected, setSelected] = useState<string | null>(null);
  const detail = useSubmission(selected);
  return (
    <SectionCard title="Upload history">
      <QueryView query={list}>
        {(data) =>
          data.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No uploads yet.</p>
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-muted-foreground sm:hidden">Swipe sideways to see every column.</p>
              <div role="region" aria-label="Upload attempts" tabIndex={0} className="overflow-x-auto rounded-lg border focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15">
                <table className="w-full min-w-[520px] text-sm">
                  <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Attempt</th>
                      <th className="px-3 py-2 font-medium">File</th>
                      <th className="px-3 py-2 font-medium">Submitted</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Issues</th>
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((s) => (
                      <tr key={s.id} className="border-t">
                        <td className="px-3 py-2">#{s.attempt_no}</td>
                        <td className="max-w-[200px] truncate px-3 py-2">{s.original_name}</td>
                        <td className="px-3 py-2">{formatDateTime(s.submitted_at)}</td>
                        <td className="px-3 py-2">
                          <StatusBadge status={s.status} label={STATUS_LABEL[s.status]} />
                        </td>
                        <td className="px-3 py-2">{s.error_count}</td>
                        <td className="px-3 py-2 text-right">
                          {s.id !== latestId ? (
                            <Button size="xs" variant="ghost" onClick={() => setSelected(s.id === selected ? null : s.id)}>
                              {s.id === selected ? "Hide" : "View report"}
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">Latest</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {selected ? (
                detail.isPending ? (
                  <LoadingSkeleton />
                ) : detail.error ? (
                  <ErrorState error={detail.error} />
                ) : detail.data ? (
                  <ValidationReportView
                    report={detail.data.report}
                    errors={detail.data.errors ?? []}
                    warnings={detail.data.warnings ?? []}
                  />
                ) : null
              ) : null}
            </div>
          )
        }
      </QueryView>
    </SectionCard>
  );
}

export default function Phase1SubmissionPage() {
  const overview = usePhase1Overview();
  return (
    <AdmittedOnly>
      <PageHeader
        eyebrow={phaseEyebrow(1)}
        icon={<PhaseIconTile phase={1} />}
        title="Upload history"
        description="Every upload of your consolidated PDF and its automatic validation report. Only a PDF that passes is saved."
        meta={
          overview.data ? (
            <StatusBadge
              status={overview.data.submission.status}
              label={STATUS_LABEL[overview.data.submission.status]}
            />
          ) : null
        }
      />
      <Phase1Tabs />
      <QueryView query={overview} loading={<LoadingSkeleton variant="page" />}>
        {(data) => (
          <div className="space-y-5">
            {data.editable ? <PdfUploader data={data} /> : null}
            {data.submission.latest ? (
              <LatestResult submission={data.submission.latest} dataSaved={data.statuses.data_saved} />
            ) : null}
            <History latestId={data.submission.latest?.id ?? null} />
          </div>
        )}
      </QueryView>
    </AdmittedOnly>
  );
}
