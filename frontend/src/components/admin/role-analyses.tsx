"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DataTable } from "@/components/shared/data-table";
import { EmptyState, LoadingSkeleton, QueryView } from "@/components/shared/states";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api/client";
import { useApiQuery } from "@/lib/api/hooks";
import type { Analysis, Items } from "@/lib/api/types";
import { formatDate } from "@/lib/format";

/** `top_skills` / `top_tools` are `unknown[]` in contract r1; show names and shares when present. */
function topList(items: unknown[]): string {
  const names = items.slice(0, 5).map((i) => {
    if (i && typeof i === "object") {
      const o = i as Record<string, unknown>;
      const name = typeof o.name === "string" ? o.name : "?";
      return typeof o.pct === "number" ? `${name} (${Math.round(o.pct)}%)` : name;
    }
    return String(i);
  });
  return names.join(", ") || "—";
}

export const analysesKey = (roleId: string) => ["admin", "roles", roleId, "analyses"] as const;

export function RoleAnalyses({ roleId }: { roleId: string }) {
  const queryClient = useQueryClient();
  const analyses = useApiQuery<Items<Analysis>>(analysesKey(roleId), `/admin/roles/${roleId}/analyses`);
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: analysesKey(roleId) });
    void queryClient.invalidateQueries({ queryKey: ["admin", "roles", roleId] });
  };
  const generate = useMutation({
    mutationFn: () => api.post<Analysis>(`/admin/roles/${roleId}/analyses`),
    onSuccess: (a) => {
      toast.success(`Draft analysis v${a.version} created from ${a.listings_analyzed} verified listings.`);
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const publish = useMutation({
    mutationFn: (id: string) => api.post<Analysis>(`/admin/analyses/${id}/publish`),
    onSuccess: (a) => {
      toast.success(`Analysis v${a.version} published. Students now see it as verified evidence.`);
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Analyses are computed only from verified listings. Publishing freezes the evidence set as a new version.
        </p>
        <Button variant="outline" onClick={() => generate.mutate()} disabled={generate.isPending}>
          {generate.isPending ? "Generating…" : "Generate draft analysis"}
        </Button>
      </div>
      <QueryView
        query={analyses}
        loading={<LoadingSkeleton rows={2} />}
        isEmpty={(d) => d.items.length === 0}
        empty={<EmptyState title="No analyses yet" description="Verify listings for this role, then generate a draft." />}
      >
        {(d) => (
          <DataTable
            caption="Market analyses"
            rows={[...d.items].sort((a, b) => b.version - a.version)}
            rowKey={(a) => a.id}
            columns={[
              { header: "Version", cell: (a) => `v${a.version}` },
              { header: "Status", cell: (a) => <StatusBadge status={a.status} /> },
              { header: "Listings", cell: (a) => a.listings_analyzed },
              { header: "Organizations", cell: (a) => a.organizations_covered },
              { header: "Top skills", cell: (a) => <span className="text-xs">{topList(a.top_skills)}</span> },
              { header: "Top tools", cell: (a) => <span className="text-xs">{topList(a.top_tools)}</span> },
              { header: "Published", cell: (a) => formatDate(a.published_at) },
              {
                header: "Actions",
                cell: (a) =>
                  a.status === "draft" ? (
                    <ConfirmDialog
                      trigger={<Button size="sm">Publish</Button>}
                      title={`Publish analysis v${a.version}?`}
                      description={
                        <>
                          <p>
                            Students will see these figures as verified market evidence: {a.listings_analyzed} listings from{" "}
                            {a.organizations_covered} organizations.
                          </p>
                          <p>The previous published version becomes superseded.</p>
                        </>
                      }
                      confirmLabel="Publish"
                      pending={publish.isPending}
                      onConfirm={() => publish.mutate(a.id)}
                    />
                  ) : null,
              },
            ]}
          />
        )}
      </QueryView>
    </div>
  );
}
