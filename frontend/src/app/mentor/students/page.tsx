"use client";

import Link from "next/link";
import { DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState, LoadingSkeleton, QueryView } from "@/components/shared/states";
import { StatusBadge } from "@/components/shared/status-badge";
import { useApiQuery } from "@/lib/api/hooks";
import type { Items, MentorStudentRow } from "@/lib/api/types";

export default function MentorStudentsPage() {
  const students = useApiQuery<Items<MentorStudentRow>>(["mentor", "students"], "/mentor/students");
  return (
    <div className="space-y-6">
      <PageHeader title="My students" description="Students assigned to you." />
      <QueryView
        query={students}
        loading={<LoadingSkeleton rows={5} />}
        isEmpty={(d) => d.items.length === 0}
        empty={<EmptyState title="No students assigned yet" description="Admins assign students to you when they admit them." />}
      >
        {(d) => (
          <DataTable
            caption="Assigned students"
            rows={d.items}
            rowKey={(r) => r.student.id}
            columns={[
              {
                header: "Student",
                cell: (r) => (
                  <Link href={`/mentor/students/${r.student.id}`} className="font-medium text-primary underline">
                    {r.student.full_name}
                  </Link>
                ),
              },
              { header: "Phase", cell: (r) => (r.current_phase ? `Phase ${r.current_phase}` : "—") },
              { header: "Status", cell: (r) => (r.phase_status ? <StatusBadge status={r.phase_status} /> : "—") },
              { header: "Selected role", cell: (r) => r.selected_role ?? "Not selected" },
            ]}
          />
        )}
      </QueryView>
    </div>
  );
}
