"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState, LoadingSkeleton, QueryView } from "@/components/shared/states";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { useApiQuery } from "@/lib/api/hooks";
import type { Items, RoleAdmin } from "@/lib/api/types";

export default function RolesPage() {
  const roles = useApiQuery<Items<RoleAdmin>>(["admin", "roles"], "/admin/roles");
  return (
    <div className="space-y-6">
      <PageHeader
        title="Career roles"
        description="Roles students can be matched to. A role is selectable once it has a published market analysis."
        actions={
          <Button asChild>
            <Link href="/admin/catalog/roles/new">
              <Plus aria-hidden="true" /> New role
            </Link>
          </Button>
        }
      />
      <QueryView
        query={roles}
        loading={<LoadingSkeleton rows={5} />}
        isEmpty={(d) => d.items.length === 0}
        empty={<EmptyState title="No roles yet" />}
      >
        {(d) => (
          <DataTable
            caption="Career roles"
            rows={d.items}
            rowKey={(r) => r.id}
            columns={[
              {
                header: "Role",
                cell: (r) => (
                  <Link href={`/admin/catalog/roles/${r.id}`} className="font-medium text-primary underline">
                    {r.title}
                  </Link>
                ),
              },
              { header: "Sector", cell: (r) => r.sector },
              { header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
              { header: "Skills", cell: (r) => r.skills.length },
              { header: "Verified listings", cell: (r) => r.market.listings },
              { header: "Organizations", cell: (r) => r.market.organizations },
              { header: "Analysis", cell: (r) => (r.market.analysis_published ? "Published" : "None") },
            ]}
          />
        )}
      </QueryView>
    </div>
  );
}
