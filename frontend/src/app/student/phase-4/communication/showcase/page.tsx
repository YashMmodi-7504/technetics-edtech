"use client";

import { toast } from "@/lib/toast";
import { PracticeTimer, TextResponse } from "@/components/phase4/inputs";
import { SelfAssessmentForm } from "@/components/phase4/self-assessment";
import { StepLayout } from "@/components/phase4/learning";
import { ModuleIntro, Phase4Page, SubmitCard } from "@/components/phase4/shared";
import { VoiceRecorder } from "@/components/phase4/voice-recorder";
import { SectionCard } from "@/components/shared/page-header";
import { Checkbox } from "@/components/ui/checkbox";
import { errorMessage } from "@/lib/api/client";
import { formatSeconds, usePhase4Check, type Phase4Overview } from "@/lib/api/phase4";

function Checklist({ data }: { data: Phase4Overview }) {
  const toggle = usePhase4Check();
  const checks = data.content.checks.filter((c) => c.module === "showcase");
  return (
    <ul className="space-y-2">
      {checks.map((c) => (
        <li key={c.key}>
          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <Checkbox
              className="mt-0.5"
              checked={data.checks.includes(c.key)}
              disabled={!data.editable || toggle.isPending}
              onCheckedChange={(v) => toggle.mutate({ key: c.key, done: v === true }, { onError: (e) => toast.error(errorMessage(e)) })}
            />
            {c.label}
          </label>
        </li>
      ))}
    </ul>
  );
}

function Showcase({ data }: { data: Phase4Overview }) {
  const outline = data.content.items.filter((i) => i.module === "showcase" && i.group === "outline");
  const qa = data.content.items.filter((i) => i.module === "showcase" && i.group === "qa");
  const planned = outline.reduce((sum, i) => sum + (i.target_seconds ?? 0), 0);
  const item = (key: string) => data.responses[key];
  return (
    <div className="space-y-5">
      <ModuleIntro data={data} module="showcase" />
      <SectionCard title="Presentation outline" description={`Suggested timings add up to ${formatSeconds(planned)} (target 5 to 7 minutes).`}>
        <div className="space-y-3">
          {outline.map((i) => (
            <TextResponse key={`${i.key}-${item(i.key)?.updated_at ?? ""}`} item={i} saved={item(i.key)} data={data} rows={4} />
          ))}
        </div>
      </SectionCard>
      <SectionCard title="Question-and-answer preparation" description="Three questions you expect, with honest answers.">
        <div className="space-y-3">
          {qa.map((i) => (
            <TextResponse key={`${i.key}-${item(i.key)?.updated_at ?? ""}`} item={i} saved={item(i.key)} data={data} rows={4} />
          ))}
        </div>
      </SectionCard>
      <SectionCard title="Project explanation checklist (optional)">
        <Checklist data={data} />
      </SectionCard>
      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <PracticeTimer presets={[300, 360, 420]} defaultTarget={420} label="Full rehearsal (5–7 minutes)" />
        <VoiceRecorder exercise={{ id: "showcase", title: "Final showcase rehearsal" }} />
      </div>
      <SectionCard title="Final self-assessment" description="The same six abilities as your starting point.">
        <SelfAssessmentForm key={data.assessments.final?.updated_at ?? "new"} data={data} kind="final" />
      </SectionCard>
      <SubmitCard data={data} />
    </div>
  );
}

export default function Phase4ShowcasePage() {
  return (
    <Phase4Page section="communication" title="Final Showcase" description="Plan a 5 to 7 minute presentation of your work, prepare for questions and measure your progress.">
      {(data) => (
        <StepLayout
          data={data}
          step="showcase"
          work={[{ id: "your-work", title: "Your showcase", description: "Outline, questions, rehearsal and final self-assessment. Saved to your account.", node: <Showcase data={data} /> }]}
        />
      )}
    </Phase4Page>
  );
}
