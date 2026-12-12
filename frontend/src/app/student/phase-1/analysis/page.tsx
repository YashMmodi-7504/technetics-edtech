"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "@/lib/toast";
import { ArrowRight, CheckCircle2, Star } from "lucide-react";
import { cn } from "cn";
import { Phase1Tabs } from "@/components/phase1/shared";
import { PhaseIconTile, phaseEyebrow } from "@/components/shared/phase-theme";
import { PageHeader, SectionCard } from "@/components/shared/page-header";
import { EmptyState, LoadingSkeleton, QueryView } from "@/components/shared/states";
import { AdmittedOnly } from "@/components/student/gates";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { errorMessage } from "@/lib/api/client";
import {
  usePhase1Overview,
  usePhase1Roles,
  useSetCoreSkills,
  useSetPreferredRole,
  type Phase1Role,
} from "@/lib/api/phase1";

function CoreSkills({ role, minimum, editable }: { role: Phase1Role; minimum: number; editable: boolean }) {
  const save = useSetCoreSkills();
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(role.skills.filter((s) => s.is_core).map((s) => s.id)),
  );
  if (role.skills.length === 0) {
    return (
      <EmptyState
        title="No skills found for this role"
        description="Its top 5 skills come from your validated PDF."
      />
    );
  }
  return (
    <div className="space-y-4">
      <ul className="grid gap-2 sm:grid-cols-2">
        {role.skills.map((skill) => (
          <li key={skill.id}>
            <label
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-lg border bg-white px-3 py-2.5 text-sm",
                selected.has(skill.id) && "border-primary bg-surface-tint",
              )}
            >
              <Checkbox
                checked={selected.has(skill.id)}
                disabled={!editable}
                onCheckedChange={(v) =>
                  setSelected((prev) => {
                    const next = new Set(prev);
                    if (v === true) next.add(skill.id);
                    else next.delete(skill.id);
                    return next;
                  })
                }
              />
              <span className="text-xs text-muted-foreground">#{skill.rank}</span>
              <span className="font-medium">{skill.name}</span>
            </label>
          </li>
        ))}
      </ul>
      {editable ? (
        <Button
          disabled={save.isPending || selected.size < minimum}
          onClick={() =>
            save.mutate([...selected], {
              onSuccess: () => toast.success("Core skills saved."),
              onError: (err) => toast.error(errorMessage(err)),
            })
          }
        >
          Save core skills
        </Button>
      ) : null}
      <p className="text-xs text-muted-foreground">Choose at least {minimum}.</p>
    </div>
  );
}

export default function Phase1AnalysisPage() {
  const roles = usePhase1Roles();
  const overview = usePhase1Overview();
  const choose = useSetPreferredRole();
  const editable = overview.data?.editable ?? false;
  const minimum = overview.data?.settings.min_core_skills ?? 1;
  return (
    <AdmittedOnly>
      <PageHeader
        eyebrow={phaseEyebrow(1)}
        icon={<PhaseIconTile phase={1} />}
        title="Preferred role & core skills"
        description="Based on your own research and Master Prompt 2 analysis, choose the role you want to build towards and the core skills you will focus on. The platform never chooses for you."
      />
      <Phase1Tabs />
      <QueryView query={roles} loading={<LoadingSkeleton variant="page" />}>
        {(data) => {
          const preferred = data.items.find((r) => r.is_preferred) ?? null;
          if (data.items.length === 0 || !overview.data?.statuses.data_saved) {
            return (
              <EmptyState
                title="Upload your consolidated PDF first"
                description="Your 20 roles and their top skills are read from your PDF once it passes validation. Then you choose your preferred role here."
                action={
                  <Button asChild size="sm">
                    <Link href="/student/phase-1#step-10">
                      Go to Step 10 <ArrowRight aria-hidden="true" />
                    </Link>
                  </Button>
                }
              />
            );
          }
          const status = overview.data.statuses;
          return (
            <div className="space-y-5">
              {status.phase_complete ? (
                <section className="flex flex-col gap-3 rounded-xl border border-success/30 bg-success-bg p-5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 aria-hidden="true" className="mt-0.5 size-6 text-success" />
                    <div>
                      <p className="font-heading text-lg font-semibold">Phase 1 complete</p>
                      <p className="text-sm text-muted-foreground">
                        Your PDF is validated, its information is saved, and you have chosen your preferred role and core
                        skills. Phase 2 is unlocked.
                      </p>
                    </div>
                  </div>
                  <Button asChild size="lg">
                    <Link href="/student/phases/2">
                      Go to Phase 2 <ArrowRight aria-hidden="true" />
                    </Link>
                  </Button>
                </section>
              ) : null}
              <SectionCard title="1. Choose your preferred role" description="Changing it clears your core-skill choice.">
                <ul className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Preferred role">
                  {data.items.map((role) => (
                    <li key={role.id}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={role.is_preferred}
                        disabled={!editable || choose.isPending}
                        onClick={() =>
                          choose.mutate(role.id, {
                            onSuccess: () => toast.success(`Preferred role: ${role.title}`),
                            onError: (err) => toast.error(errorMessage(err)),
                          })
                        }
                        className={cn(
                          "flex w-full items-center gap-3 rounded-lg border bg-white px-3 py-2.5 text-left text-sm transition-colors hover:border-primary/50 disabled:cursor-not-allowed disabled:opacity-70",
                          role.is_preferred && "border-primary bg-surface-tint",
                        )}
                      >
                        <span className="w-5 text-xs text-muted-foreground">{role.sequence}</span>
                        <span className="flex-1 font-medium">{role.title}</span>
                        {role.is_preferred ? <Star aria-hidden="true" className="size-4 fill-warning text-warning" /> : null}
                      </button>
                    </li>
                  ))}
                </ul>
              </SectionCard>
              <SectionCard
                title="2. Select your core skills"
                description={
                  preferred
                    ? `From the top 5 skills in your PDF for “${preferred.title}”. Saving completes Phase 1.`
                    : "Choose a preferred role first."
                }
              >
                {preferred ? (
                  <CoreSkills
                    key={`${preferred.id}-${preferred.skills.map((s) => s.id).join()}`}
                    role={preferred}
                    minimum={minimum}
                    editable={editable}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">No preferred role selected yet.</p>
                )}
              </SectionCard>
            </div>
          );
        }}
      </QueryView>
    </AdmittedOnly>
  );
}
