"use client";

import { PracticeTimer, TextResponse } from "@/components/phase4/inputs";
import { ModuleIntro, Phase4Page } from "@/components/phase4/shared";
import { SectionCard } from "@/components/shared/page-header";
import type { Phase4Overview } from "@/lib/api/phase4";

function Interview({ data }: { data: Phase4Overview }) {
  const perGroup = Math.round((data.modules.find((m) => m.key === "interview")?.target ?? 12) / data.content.interview_groups.length);
  return (
    <div className="space-y-5">
      <ModuleIntro data={data} module="interview" />
      <PracticeTimer presets={[60, 120, 180]} defaultTarget={120} label="Answer aloud" />
      {data.content.interview_groups.map((g) => {
        const items = data.content.items.filter((i) => i.module === "interview" && i.group === g.key);
        const valid = items.filter((i) => data.responses[i.key]?.valid).length;
        return (
          <SectionCard key={g.key} title={`${g.label} questions · ${valid} answered`} description={`Answer at least ${perGroup} of these ${items.length}.`}>
            <div className="space-y-3">
              {items.map((item) => (
                <TextResponse key={`${item.key}-${data.responses[item.key]?.updated_at ?? ""}`} item={item} saved={data.responses[item.key]} data={data} rows={6} />
              ))}
            </div>
          </SectionCard>
        );
      })}
    </div>
  );
}

export default function Phase4InterviewPage() {
  return (
    <Phase4Page title="Interview Q&A" description="Technical, project and behavioural questions, answered in your own words about your own work.">
      {(data) => <Interview data={data} />}
    </Phase4Page>
  );
}
