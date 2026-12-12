"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Building2, ChevronDown, FileText, Star } from "lucide-react";
import { cn } from "cn";
import { Phase1Tabs } from "@/components/phase1/shared";
import { PhaseIconTile, phaseEyebrow } from "@/components/shared/phase-theme";
import { PageHeader, SectionCard } from "@/components/shared/page-header";
import { EmptyState, ErrorState, LoadingSkeleton, QueryView } from "@/components/shared/states";
import { AdmittedOnly } from "@/components/student/gates";
import { Button } from "@/components/ui/button";
import { usePhase1Overview, usePhase1Roles, useRoleListings, type Phase1Role } from "@/lib/api/phase1";

function Listings({ roleId }: { roleId: string }) {
  const listings = useRoleListings(roleId);
  if (listings.isPending) return <LoadingSkeleton />;
  if (listings.error) return <ErrorState error={listings.error} />;
  return (
    <ol className="space-y-3">
      {listings.data.items.map((x) => (
        <li key={x.id} className="rounded-lg border bg-white p-3 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-medium">
              <span className="text-muted-foreground">{x.listing_no}.</span> {x.job_title}
            </p>
            <span className="text-xs text-muted-foreground">PDF page {x.page_number}</span>
          </div>
          <p className="mt-0.5 flex items-center gap-1.5 text-muted-foreground">
            <Building2 aria-hidden="true" className="size-3.5" /> {x.company_name}
          </p>
          <p className="mt-2 line-clamp-4 whitespace-pre-line">{x.job_description}</p>
          <p className="mt-2 text-xs">
            <span className="font-medium">Key skills:</span> {x.key_skills}
          </p>
        </li>
      ))}
    </ol>
  );
}

function RoleCard({ role }: { role: Phase1Role }) {
  const [open, setOpen] = useState(false);
  return (
    <li className={cn("rounded-xl border bg-white p-4 shadow-card", role.is_preferred && "border-primary")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="font-heading text-base font-semibold">
          <span className="text-muted-foreground">Role {role.sequence}:</span> {role.title}
        </h3>
        {role.is_preferred ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">
            <Star aria-hidden="true" className="size-3 fill-warning text-warning" /> Preferred role
          </span>
        ) : null}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {(
          [
            ["Top 5 skills", role.skills],
            ["Top 5 tools", role.tools],
          ] as const
        ).map(([label, items]) => (
          <div key={label}>
            <p className="text-eyebrow text-text-subtle">{label}</p>
            <ol className="mt-2 flex flex-wrap gap-2">
              {items.map((f) => (
                <li
                  key={f.id}
                  className={cn(
                    "rounded-full border px-3 py-1 text-[13px] leading-5",
                    f.is_core ? "border-primary/40 bg-primary-soft/60 font-semibold text-primary" : "border-border bg-surface-subtle/60 text-foreground/80",
                  )}
                >
                  {f.name}
                  {f.is_core ? <span className="sr-only"> (core skill)</span> : null}
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="mt-3 -ml-2"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <ChevronDown aria-hidden="true" className={cn("transition-transform", open && "rotate-180")} />
        {open ? "Hide" : "Show"} {role.listings_count} job listing{role.listings_count === 1 ? "" : "s"}
      </Button>
      {open ? (
        <div className="mt-2">
          <Listings roleId={role.id} />
        </div>
      ) : null}
    </li>
  );
}

export default function Phase1ExtractedDataPage() {
  const roles = usePhase1Roles();
  const overview = usePhase1Overview();
  const saved = overview.data?.statuses.data_saved ?? false;
  return (
    <AdmittedOnly>
      <PageHeader
        eyebrow={phaseEyebrow(1)}
        icon={<PhaseIconTile phase={1} />}
        title="Extracted data"
        description="Your 20 roles, their job listings and their top skills and tools, read from your validated PDF. To change anything, edit your document; nothing is typed here."
      />
      <Phase1Tabs />
      <QueryView query={roles} loading={<LoadingSkeleton variant="page" />}>
        {(data) =>
          !saved || data.items.length === 0 ? (
            <EmptyState
              icon={<FileText aria-hidden="true" className="size-5" />}
              title="Nothing extracted yet"
              description="Your roles, listings, skills and tools appear here automatically after your consolidated PDF passes validation in Step 10."
              action={
                <Button asChild size="sm">
                  <Link href="/student/phase-1#step-10">
                    Go to Step 10 <ArrowRight aria-hidden="true" />
                  </Link>
                </Button>
              }
            />
          ) : (
            <div className="space-y-5">
              <SectionCard
                title="Saved from your PDF"
                description={`${data.items.length} roles · ${overview.data?.roles.listings ?? 0} job listings · top 5 skills and tools for every role.`}
                actions={
                  overview.data?.selection.ready && !overview.data.statuses.selection_complete ? (
                    <Button asChild size="sm">
                      <Link href="/student/phase-1/analysis">
                        Choose preferred role <ArrowRight aria-hidden="true" />
                      </Link>
                    </Button>
                  ) : null
                }
              >
                <ol className="space-y-3">
                  {data.items.map((role) => (
                    <RoleCard key={role.id} role={role} />
                  ))}
                </ol>
              </SectionCard>
            </div>
          )
        }
      </QueryView>
    </AdmittedOnly>
  );
}
