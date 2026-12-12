"use client";

import Link from "next/link";
import { toast } from "@/lib/toast";
import { ArrowRight, Check, Lightbulb } from "lucide-react";
import { cn } from "cn";
import { CopyTemplate, Phase3Page } from "@/components/phase3/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { errorMessage } from "@/lib/api/client";
import { usePhase3Step, type Phase3Overview, type Phase3Step } from "@/lib/api/phase3";

function StepCard({ step, editable }: { step: Phase3Step; editable: boolean }) {
  const toggle = usePhase3Step();
  return (
    <li id={`step-${step.number}`} className="rounded-xl border bg-white p-4 shadow-card sm:p-5">
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold",
            step.completed ? "border-success bg-success text-white" : "bg-muted text-muted-foreground",
          )}
        >
          {step.completed ? <Check className="size-4" /> : step.number}
        </span>
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <h3 className="font-heading text-base font-semibold">
              <span className="sr-only">Step {step.number}: </span>
              {step.title}
              {step.completed ? <span className="ml-2 text-xs font-medium text-success">Done</span> : null}
            </h3>
            <p className="text-sm text-muted-foreground">{step.summary}</p>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {step.instructions.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {step.examples.map((ex) => (
            <p key={ex} className="flex items-start gap-2 rounded-lg border border-dashed bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
              <Lightbulb aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" /> {ex}
            </p>
          ))}
          {step.templates.map((t) => (
            <CopyTemplate key={t.title} title={t.title} text={t.text} />
          ))}
          <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
            <Checkbox
              checked={step.completed}
              disabled={!editable || toggle.isPending}
              onCheckedChange={(v) =>
                toggle.mutate({ key: step.key, done: v === true }, { onError: (e) => toast.error(errorMessage(e)) })
              }
            />
            I have completed this step.
          </label>
        </div>
      </div>
    </li>
  );
}

function Instructions({ data }: { data: Phase3Overview }) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Follow these steps on GitHub and LinkedIn yourself. The checkboxes are only for tracking your progress; nothing is
        uploaded here. When your projects are on GitHub, add their links in step 2 of this phase.
      </p>
      <ol className="space-y-3">
        {data.steps.map((step) => (
          <StepCard key={step.key} step={step} editable={data.editable} />
        ))}
      </ol>
      <div className="flex justify-end">
        <Button asChild size="lg">
          <Link href="/student/phase-3/links">
            Go to GitHub links <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </div>
  );
}

export default function Phase3InstructionsPage() {
  return (
    <Phase3Page
      title="Phase 3 · Digital Footprint"
      description="Build your professional presence: a strong GitHub profile, 30 published projects and LinkedIn posts that link to them."
    >
      {(data) => <Instructions data={data} />}
    </Phase3Page>
  );
}
