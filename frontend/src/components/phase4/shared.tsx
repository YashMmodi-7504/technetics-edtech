"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { toast } from "@/lib/toast";
import { CheckCircle2, Circle, FlaskConical, Info, Lock, Send, ShieldCheck } from "lucide-react";
import { cn } from "cn";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { SectionTabs } from "@/components/shared/section-tabs";
import { PhaseIconTile, phaseEyebrow } from "@/components/shared/phase-theme";
import { PageHeader, SectionCard } from "@/components/shared/page-header";
import { ErrorState, LoadingSkeleton } from "@/components/shared/states";
import { AdmittedOnly } from "@/components/student/gates";
import { Button } from "@/components/ui/button";
import { errorMessage, isApiError } from "@/lib/api/client";
import { usePhase4Overview, useSubmitPhase4, type ModuleKey, type Phase4Overview } from "@/lib/api/phase4";
import { useInterviewPrepIntegrated } from "./section-b";

/** Phase 4 has two sections. Section A groups five of the six modules into four steps. */
export const PHASE4_HREF = {
  overview: "/student/phase-4",
  communication: "/student/phase-4/communication",
  interview: "/student/phase-4/interview",
  interviewPrep: "/student/phase-4/interview-prep",
} as const;

export interface SectionB {
  /** True when Section B is Interview Preparation (release guard open); false: Interview Q&A, unchanged. */
  integrated: boolean;
  href: string;
  tab: string;
  title: string;
  summary: string;
}

/** Which Section B the student sees. Decided on the server by the release guard (see `./section-b`). */
export function useSectionB(): SectionB {
  return useInterviewPrepIntegrated()
    ? {
        integrated: true,
        href: PHASE4_HREF.interviewPrep,
        tab: "B · Interview Preparation",
        title: "Section B · Interview Preparation",
        summary: "Five steps: save your target job, get 100 interview questions from an AI tool of your choice, prepare your own answers and apply.",
      }
    : {
        integrated: false,
        href: PHASE4_HREF.interview,
        tab: "B · Interview Q&A",
        title: "Section B · Interview Q&A",
        summary: "Technical, project and behavioural questions, answered in your own words.",
      };
}

export const MODULE_HREF: Record<ModuleKey, string> = {
  introduction: `${PHASE4_HREF.communication}/introduction`,
  project_stories: `${PHASE4_HREF.communication}/project-stories`,
  speaking: `${PHASE4_HREF.communication}/foundations#speaking`,
  professional: `${PHASE4_HREF.communication}/foundations#professional`,
  interview: PHASE4_HREF.interview,
  showcase: `${PHASE4_HREF.communication}/showcase`,
};

export interface CommunicationStep {
  key: "introduction" | "project_stories" | "foundations" | "showcase";
  step: string;
  title: string;
  href: string;
  summary: string;
  modules: ModuleKey[];
}

/** Section A · Communication Excellence. Each step keeps its modules' existing requirements. */
export const COMMUNICATION_STEPS: CommunicationStep[] = [
  {
    key: "introduction",
    step: "A1",
    title: "Introduction",
    href: `${PHASE4_HREF.communication}/introduction`,
    summary: "Three versions of “Tell me about yourself”: 30 seconds, 60 seconds and 2 minutes.",
    modules: ["introduction"],
  },
  {
    key: "project_stories",
    step: "A2",
    title: "Project Stories",
    href: `${PHASE4_HREF.communication}/project-stories`,
    summary: "Explain one SQL, one Python and one Power BI project from your Phase 3 portfolio.",
    modules: ["project_stories"],
  },
  {
    key: "foundations",
    step: "A3",
    title: "Foundations",
    href: `${PHASE4_HREF.communication}/foundations`,
    summary: "Speaking practice and professional communication.",
    modules: ["speaking", "professional"],
  },
  {
    key: "showcase",
    step: "A4",
    title: "Showcase",
    href: `${PHASE4_HREF.communication}/showcase`,
    summary: "Plan a 5 to 7 minute presentation, prepare for questions and measure your progress.",
    modules: ["showcase"],
  },
];

const COMMUNICATION_MODULES = new Set<ModuleKey>(COMMUNICATION_STEPS.flatMap((s) => s.modules));

const allMet = (data: Phase4Overview, keys: (k: ModuleKey) => boolean) => {
  const mods = data.modules.filter((m) => keys(m.key));
  return mods.length > 0 && mods.every((m) => m.met);
};

const tick = <CheckCircle2 aria-label="complete" className="size-3.5" />;

export function Phase4Tabs({ data }: { data: Phase4Overview }) {
  const b = useSectionB();
  return (
    <SectionTabs
      label="Phase 4 sections"
      tabs={[
        { href: PHASE4_HREF.overview, label: "Overview" },
        {
          href: PHASE4_HREF.communication,
          label: "A · Communication Excellence",
          matchPrefix: true,
          marker: allMet(data, (k) => COMMUNICATION_MODULES.has(k)) ? tick : undefined,
        },
        b.integrated
          ? { href: b.href, label: b.tab, matchPrefix: true, marker: allMet(data, (k) => k === "interview") ? tick : undefined }
          : {
              href: b.href,
              label: b.tab,
              marker: allMet(data, (k) => k === "interview") ? tick : undefined,
            },
      ]}
    />
  );
}

/** Step navigation inside Section A. */
export function CommunicationSteps({ data }: { data: Phase4Overview }) {
  return (
    <SectionTabs
      label="Communication Excellence steps"
      tabs={[
        { href: PHASE4_HREF.communication, label: "All steps" },
        ...COMMUNICATION_STEPS.map((step) => ({
          href: step.href,
          label: `${step.step} · ${step.title}`,
          marker: allMet(data, (k) => step.modules.includes(k)) ? tick : undefined,
        })),
      ]}
    />
  );
}

/** Admission + server-side phase access; renders the page only when Phase 4 is reachable. */
export function Phase4Page({
  title,
  description,
  section,
  children,
}: {
  title: string;
  description: string;
  /** Pages inside Section A also show its step navigation. */
  section?: "communication";
  children: (data: Phase4Overview) => ReactNode;
}) {
  const overview = usePhase4Overview();
  return (
    <AdmittedOnly>
      <PageHeader title={title} description={description} eyebrow={phaseEyebrow(4, title)} icon={<PhaseIconTile phase={4} />} />
      {overview.isPending ? (
        <LoadingSkeleton variant="page" />
      ) : overview.error ? (
        isApiError(overview.error) && overview.error.code === "phase_not_accessible" ? (
          <SectionCard>
            <div className="flex items-start gap-3">
              <Lock aria-hidden="true" className="mt-0.5 size-5 text-muted-foreground" />
              <div>
                <p className="font-semibold">Phase 4 is locked</p>
                <p className="text-sm text-muted-foreground">It opens when Phase 3 is completed.</p>
              </div>
            </div>
          </SectionCard>
        ) : (
          <ErrorState error={overview.error} />
        )
      ) : (
        <>
          {overview.data.access_policy === "open" ? (
            <p className="mb-4 flex items-center gap-2 rounded-lg border border-primary/20 bg-surface-tint px-3 py-2 text-xs text-muted-foreground">
              <FlaskConical aria-hidden="true" className="size-3.5 text-primary" /> All phases are open for testing.
            </p>
          ) : null}
          <Phase4Tabs data={overview.data} />
          {section === "communication" ? <CommunicationSteps data={overview.data} /> : null}
          {!overview.data.editable ? (
            <p className="mb-4 flex items-center gap-2 rounded-lg border border-success/30 bg-success-bg px-3 py-2 text-sm">
              <CheckCircle2 aria-hidden="true" className="size-4 text-success" /> Phase 4 is complete. Your work is saved and can no longer be changed.
            </p>
          ) : null}
          {children(overview.data)}
        </>
      )}
    </AdmittedOnly>
  );
}

function ModuleLink({ m }: { m: Phase4Overview["modules"][number] }) {
  return (
    <Link
      href={MODULE_HREF[m.key]}
      className={cn(
        "block rounded-xl border px-4 py-3 transition-[border-color,box-shadow] duration-150 hover:border-primary/35 hover:shadow-card",
        m.met ? "border-mint-strong/20 bg-mint/70" : "bg-white",
      )}
    >
      <span className="flex items-center gap-1.5 text-sm font-medium">
        {m.met ? (
          <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-success" />
        ) : (
          <Circle aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        )}
        {m.title}
        <span className="sr-only">: {m.met ? "complete" : "not complete"}</span>
      </span>
      <span className="mt-0.5 block text-xs text-muted-foreground">
        {m.current} of {m.target} {m.met ? "· complete" : ""}
      </span>
    </Link>
  );
}

/** The six module requirements, each evaluated on the server, grouped by section. */
export function StatusPanel({ data }: { data: Phase4Overview }) {
  const b = useSectionB();
  const jobSaved = data.modules.some((m) => m.key === "interview" && m.met);
  const groups = [
    { key: "a", title: "Section A · Communication Excellence", modules: data.modules.filter((m) => COMMUNICATION_MODULES.has(m.key)) },
    ...(b.integrated ? [] : [{ key: "b", title: b.title, modules: data.modules.filter((m) => !COMMUNICATION_MODULES.has(m.key)) }]),
  ];
  return (
    <SectionCard title="Your Phase 4 progress" className="mb-5">
      <div className="space-y-4">
        {groups.map((g) => (
          <div key={g.key}>
            <h3 className="mb-2 text-sm font-semibold text-muted-foreground">{g.title}</h3>
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {g.modules.map((m) => (
                <li key={m.key}>
                  <ModuleLink m={m} />
                </li>
              ))}
            </ul>
          </div>
        ))}
        {b.integrated ? (
          <div>
            <h3 className="mb-2 text-sm font-semibold text-muted-foreground">{b.title}</h3>
            <Link
              href={jobSaved ? b.href : `${b.href}/job`}
              className="block rounded-xl border bg-white px-4 py-3 transition-[border-color,box-shadow] duration-150 hover:border-primary/35 hover:shadow-card sm:max-w-md"
            >
              <span className="flex items-center gap-1.5 text-sm font-medium">
                {jobSaved ? <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-success" /> : <Circle aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
                Interview Preparation
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{jobSaved ? "Job details saved for interview preparation" : "Save your job details in Step 1"}</span>
            </Link>
          </div>
        ) : null}
      </div>
    </SectionCard>
  );
}

/** A module's own requirement status and what is still missing. */
export function ModuleStatusNote({ data, module }: { data: Phase4Overview; module: ModuleKey }) {
  const m = data.modules.find((x) => x.key === module);
  if (!m) return null;
  return (
    <div
      className={cn(
        "rounded-lg border px-3 py-2 text-sm",
        m.met ? "border-success/30 bg-success-bg" : "border-primary/20 bg-surface-tint",
      )}
      role="status"
    >
      <p className="flex items-center gap-1.5 font-medium">
        {m.met ? <CheckCircle2 aria-hidden="true" className="size-4 text-success" /> : <Info aria-hidden="true" className="size-4 text-primary" />}
        {m.met ? "Module complete" : `Module progress: ${m.current} of ${m.target}`}
      </p>
      {!m.met && m.problems.length ? (
        <ul className="mt-1 list-disc space-y-0.5 pl-6 text-xs text-muted-foreground">
          {m.problems.slice(0, 6).map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function ModuleIntro({ data, module }: { data: Phase4Overview; module: ModuleKey }) {
  const m = data.content.modules.find((x) => x.key === module);
  if (!m) return null;
  return (
    <SectionCard className="mb-5">
      <div className="space-y-3">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {m.intro.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <ModuleStatusNote data={data} module={module} />
      </div>
    </SectionCard>
  );
}

export function StorageNote({ data }: { data: Phase4Overview }) {
  return (
    <p className="flex items-start gap-2 rounded-lg border border-primary/20 bg-surface-tint px-3 py-2 text-xs text-muted-foreground">
      <ShieldCheck aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-primary" /> {data.storage_note}
    </p>
  );
}

export function SubmitCard({ data }: { data: Phase4Overview }) {
  const submit = useSubmitPhase4();
  const state = data.submission.state;
  return (
    <SectionCard title="Submit Phase 4">
      <div className="space-y-3">
        <p
          className={cn(
            "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm",
            state === "completed" || state === "ready" ? "border-success/30 bg-success-bg" : state === "ready_not_eligible" ? "border-warning/30 bg-warning-bg" : "bg-white",
          )}
        >
          {state === "ready_not_eligible" ? (
            <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
          ) : (
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
          )}
          {data.submission.message}
        </p>
        {state !== "completed" ? <p className="text-xs text-muted-foreground">{data.content.job_ready_note}</p> : null}
        {state === "ready" ? (
          <ConfirmDialog
            trigger={
              <Button size="lg">
                <Send aria-hidden="true" /> Submit Phase 4
              </Button>
            }
            title="Submit Phase 4?"
            description="All six modules are checked again on the server. After submitting, your Phase 4 work can no longer be changed."
            confirmLabel="Submit Phase 4"
            pending={submit.isPending}
            onConfirm={() =>
              submit.mutateAsync().then(
                () => toast.success("Phase 4 is complete."),
                (e: unknown) => toast.error(errorMessage(e)),
              )
            }
          />
        ) : state !== "completed" ? (
          <Button size="lg" disabled>
            <Send aria-hidden="true" /> Submit Phase 4
          </Button>
        ) : null}
      </div>
    </SectionCard>
  );
}
