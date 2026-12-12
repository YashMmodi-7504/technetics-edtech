"use client";

import Link from "next/link";
import { ClipboardCheck, Users } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { LoadingSkeleton, QueryView } from "@/components/shared/states";
import { useApiQuery } from "@/lib/api/hooks";
import type { MentorDashboard } from "@/lib/api/types";
import { useMe } from "@/lib/hooks/use-me";

export default function MentorDashboardPage() {
  const me = useMe();
  const dash = useApiQuery<MentorDashboard>(["mentor", "dashboard"], "/mentor/dashboard");
  return (
    <div className="space-y-6">
      <PageHeader title={`Welcome${me.data ? `, ${me.data.full_name.split(" ")[0]}` : ""}`} description="Your students and the work waiting for you." />
      <QueryView query={dash} loading={<LoadingSkeleton variant="cards" rows={3} />}>
        {(d) => (
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              { href: "/mentor/students", label: "My students", value: d.students, icon: Users },
              { href: "/mentor/phase-reviews", label: "Phase reviews", value: d.pending_phase_reviews, icon: ClipboardCheck },
            ].map((c) => (
              <Link key={c.href} href={c.href} className="rounded-xl border bg-white p-5 shadow-card transition-colors hover:border-primary/40">
                <c.icon aria-hidden="true" className="size-5 text-accent-mentor" />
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
