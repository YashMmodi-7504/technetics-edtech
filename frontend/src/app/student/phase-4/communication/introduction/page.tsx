"use client";

import { PracticeTimer, TextResponse } from "@/components/phase4/inputs";
import { StepLayout } from "@/components/phase4/learning";
import { ModuleIntro, Phase4Page } from "@/components/phase4/shared";
import { VoiceRecorder } from "@/components/phase4/voice-recorder";
import type { Phase4Overview } from "@/lib/api/phase4";

function Introductions({ data }: { data: Phase4Overview }) {
  const items = data.content.items.filter((i) => i.module === "introduction");
  return (
    <div className="space-y-4">
      <ModuleIntro data={data} module="introduction" />
      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <PracticeTimer presets={[30, 60, 120]} defaultTarget={60} label="Rehearse aloud" />
        <VoiceRecorder exercise={{ id: "introduction", title: "My introduction" }} />
      </div>
      {items.map((item) => (
        <TextResponse key={`${item.key}-${data.responses[item.key]?.updated_at ?? ""}`} item={item} saved={data.responses[item.key]} data={data} rows={item.max_words > 200 ? 9 : 5} />
      ))}
    </div>
  );
}

export default function Phase4IntroductionPage() {
  return (
    <Phase4Page section="communication" title="My Introduction" description="Three versions of “Tell me about yourself”: 30 seconds, 60 seconds and 2 minutes.">
      {(data) => (
        <StepLayout
          data={data}
          step="introduction"
          work={[{ id: "your-work", title: "Your introductions", description: "Saved to your account. Each version is checked against its word range.", node: <Introductions data={data} /> }]}
        />
      )}
    </Phase4Page>
  );
}
