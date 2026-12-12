"use client";

import Link from "next/link";
import { AdmissionDialog } from "@/components/admin/dialogs";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState, LoadingSkeleton, QueryView } from "@/components/shared/states";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { useApiQuery } from "@/lib/api/hooks";
import type { AdmissionRow, Items } from "@/lib/api/types";
import { formatDateTime } from "@/lib/format";

export default function AdmissionsPage() {
  const queue = useApiQuery<Items<AdmissionRow>>(["admin", "admissions"], "/admin/admissions");
  return (
    <div className="space-y-6">
      <PageHeader title="Admissions" description="Students who completed onboarding and are waiting for a decision." />
      <QueryView
        query={queue}
        loading={<LoadingSkeleton rows={5} />}
        isEmpty={(d) => d.items.length === 0}
        empty={<EmptyState title="No pending applications" />}
      >
        {(d) => (
          <ul className="space-y-3">
            {d.items.map((a) => {
              const consentBlocked = a.is_minor && a.guardian_consent_status !== "granted";
              return (
                <li key={a.student.id} className="flex flex-col gap-3 rounded-xl border bg-white p-4 shadow-card lg:flex-row lg:items-center">
                  <div className="min-w-0 flex-1 space-y-1">
                    <Link href={`/admin/students/${a.student.id}`} className="font-medium text-primary underline">
                      {a.student.full_name}
                    </Link>
                    <p className="text-sm text-muted-foreground">
                      {a.email} · applied {formatDateTime(a.applied_at)}
                    </p>
                    <p className="text-sm">
                      {[a.qualification, a.specialization].filter(Boolean).join(" · ") || "Qualification not provided"}
                    </p>
                    {a.is_minor ? (
                      <p className="flex flex-wrap items-center gap-2 text-xs">
                        Minor · guardian consent <StatusBadge status={a.guardian_consent_status ?? "requested"} />
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <AdmissionDialog student={a.student} defaultDecision="hold" trigger={<Button variant="outline">Hold</Button>} />
                    <AdmissionDialog student={a.student} defaultDecision="reject" trigger={<Button variant="outline">Reject</Button>} />
                    <AdmissionDialog
                      student={a.student}
                      defaultDecision="admit"
                      trigger={
                        <Button disabled={consentBlocked} title={consentBlocked ? "Guardian consent is required before admission" : undefined}>
                          Admit
                        </Button>
                      }
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </QueryView>
    </div>
  );
}
