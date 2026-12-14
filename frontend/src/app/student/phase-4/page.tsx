"use client";

import Link from "next/link";
import { ArrowRight, CheckCircle2, MessagesSquare, Presentation, Target } from "lucide-react";
import { COMMUNICATION_STEPS, MODULE_HREF, PHASE4_HREF, Phase4Page, StatusPanel, StorageNote, SubmitCard, useSectionB } from "@/components/phase4/shared";
import { SelfAssessmentForm } from "@/components/phase4/self-assessment";
import { SectionCard } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import type { Phase4Overview } from "@/lib/api/phase4";

const OBJECTIVES = [
  "Introduce yourself clearly.",
  "Explain your projects using What, Why, Who, When, Where and How.",
  "Speak calmly, confidently and humbly.",
  "Explain technical ideas in plain language.",
  "Answer project and interview questions.",
  "Present and justify your work without exaggerating.",
];

function SectionCards({ data }: { data: Phase4Overview }) {
  const sectionB = useSectionB();
  const a = data.modules.filter((m) => m.key !== "interview");
  const b = data.modules.filter((m) => m.key === "interview");
  const sections = [
    {
      key: "a",
      href: PHASE4_HREF.communication,
      icon: Presentation,
      title: "Section A · Communication Excellence",
      text: `${COMMUNICATION_STEPS.map((s) => s.title).join(", ")}.`,
      mods: a,
    },
    {
      key: "b",
      href: sectionB.href,
      icon: MessagesSquare,
      title: sectionB.title,
      text: sectionB.summary,
      mods: b,
    },
  ];
  return (
    <ul className="grid gap-3 md:grid-cols-2" aria-label="Phase 4 sections">
      {sections.map((s) => {
        const done = s.mods.filter((m) => m.met).length;
        const met = s.mods.length > 0 && done === s.mods.length;
        const progress =
          s.key === "b" && sectionB.integrated
            ? met
              ? "Five steps · job details saved"
              : "Five steps · start by saving your job details"
            : `${done} of ${s.mods.length} ${s.mods.length === 1 ? "module" : "modules"} complete`;
        return (
          <li key={s.key}>
            <Link
              href={s.href}
              className="group flex h-full flex-col gap-2 rounded-2xl border bg-white p-5 shadow-card transition-[border-color,box-shadow] duration-150 hover:border-primary/35"
            >
              <span className="flex items-center gap-2 font-heading text-base font-semibold">
                <s.icon aria-hidden="true" className="size-5 text-primary" /> {s.title}
              </span>
              <span className="text-sm text-muted-foreground">{s.text}</span>
              <span className="mt-auto flex items-center gap-1.5 text-xs text-muted-foreground">
                {met ? <CheckCircle2 aria-hidden="true" className="size-3.5 text-success" /> : null}
                {progress}
              </span>
              <span className="flex items-center gap-1 text-sm font-medium text-primary">
                Open <ArrowRight aria-hidden="true" className="size-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Overview({ data }: { data: Phase4Overview }) {
  const sectionB = useSectionB();
  const baselineDone = Boolean(data.assessments.baseline);
  // With Interview Preparation as Section B, its module is met by saving the target job in Step 1.
  const next = data.modules.find((m) => !m.met);
  const continueTo = next
    ? sectionB.integrated && next.key === "interview"
      ? { href: `${sectionB.href}/job`, title: "Interview Preparation" }
      : { href: MODULE_HREF[next.key], title: next.title }
    : sectionB.integrated
      ? { href: sectionB.href, title: "Interview Preparation" }
      : null;
  return (
    <div className="space-y-5">
      <SectionCard title="What you will be able to do">
        <ul className="grid gap-2 sm:grid-cols-2">
          {OBJECTIVES.map((o) => (
            <li key={o} className="flex items-start gap-2 text-sm">
              <Target aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" /> {o}
            </li>
          ))}
        </ul>
      </SectionCard>
      <SectionCard
        title={baselineDone ? "Your starting point" : "Start here: your starting point"}
        description="A short self-assessment before you begin. You will repeat it at the end to see your progress."
      >
        <SelfAssessmentForm key={baselineDone ? "locked" : "open"} data={data} kind="baseline" />
      </SectionCard>
      <SectionCards data={data} />
      <StatusPanel data={data} />
      {continueTo && data.editable ? (
        <div className="flex justify-end">
          <Button asChild size="lg">
            <Link href={continueTo.href}>
              Continue: {continueTo.title} <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </div>
      ) : null}
      <StorageNote data={data} />
      <SubmitCard data={data} />
    </div>
  );
}

export default function Phase4OverviewPage() {
  const sectionB = useSectionB();
  return (
    <Phase4Page
      title="Phase 4 · Communication Skills"
      description={`Learn to explain your real work clearly, calmly and honestly. Section A, Communication Excellence: introductions, project stories, speaking and professional communication, and a final showcase. ${
        sectionB.integrated ? "Section B, Interview Preparation: five steps from your target job to 100 interview questions, your own preparation and applying." : "Section B: interview answers."
      }`}
    >
      {(data) => <Overview data={data} />}
    </Phase4Page>
  );
}
