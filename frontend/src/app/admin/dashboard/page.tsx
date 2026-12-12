"use client";

import Link from "next/link";
import { GraduationCap, UserCheck, Users, UserPlus } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { LoadingSkeleton, QueryView } from "@/components/shared/states";
import { useApiQuery } from "@/lib/api/hooks";
import type { AdminDashboard } from "@/lib/api/types";

export default function AdminDashboardPage() {
  const dash = useApiQuery<AdminDashboard>(["admin", "dashboard"], "/admin/dashboard");
  return (
    <div className="space-y-6">
      <PageHeader title="Admin dashboard" description="Programme overview." />
      <QueryView query={dash} loading={<LoadingSkeleton variant="cards" rows={4} />}>
        {(d) => (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { href: "/admin/students", label: "Students", value: d.students_total, icon: GraduationCap },
              { href: "/admin/admissions", label: "Pending admissions", value: d.pending_admissions, icon: UserPlus },
              { href: "/admin/students?admission_status=admitted", label: "Admitted", value: d.admitted, icon: UserCheck },
              { href: "/admin/mentors", label: "Mentors", value: d.mentors, icon: Users },
            ].map((c) => (
              <Link key={c.label} href={c.href} className="rounded-xl border bg-white p-5 shadow-card transition-colors hover:border-primary/40">
                <c.icon aria-hidden="true" className="size-5 text-accent-admin" />
                <p className="mt-3 text-sm text-muted-foreground">{c.label}</p>
                <p className="font-heading text-3xl font-semibold">{c.value}</p>
              </Link>
            ))}
          </div>
        )}
      </QueryView>
    </div>
  );
}
