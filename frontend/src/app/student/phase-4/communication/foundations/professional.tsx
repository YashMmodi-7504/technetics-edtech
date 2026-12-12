"use client";

import { toast } from "@/lib/toast";
import { CheckCircle2, XCircle } from "lucide-react";
import { TextResponse } from "@/components/phase4/inputs";
import { ModuleIntro } from "@/components/phase4/shared";
import { SectionCard } from "@/components/shared/page-header";
import { Checkbox } from "@/components/ui/checkbox";
import { errorMessage } from "@/lib/api/client";
import { usePhase4Check, type Lesson, type Phase4Overview } from "@/lib/api/phase4";

function LessonCard({ lesson, data }: { lesson: Lesson; data: Phase4Overview }) {
  const toggle = usePhase4Check();
  const key = `pc.lesson.${lesson.key}`;
  const read = data.checks.includes(key);
  return (
    <li className="rounded-xl border bg-white p-4 shadow-card">
      <h3 className="font-heading text-base font-semibold">{lesson.title}</h3>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
        {lesson.points.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        <div className="rounded-lg border border-success/30 bg-success-bg p-3">
          <p className="flex items-center gap-1 text-xs font-semibold text-success">
            <CheckCircle2 aria-hidden="true" className="size-3.5" /> Appropriate
          </p>
          <ul className="mt-1 space-y-1 text-sm">
            {lesson.appropriate.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
        <div className="rounded-lg border border-danger/20 bg-danger-bg p-3">
          <p className="flex items-center gap-1 text-xs font-semibold text-danger">
            <XCircle aria-hidden="true" className="size-3.5" /> Inappropriate
          </p>
          <ul className="mt-1 space-y-1 text-sm">
            {lesson.inappropriate.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
      </div>
      <label className="mt-3 flex w-fit cursor-pointer items-center gap-2 text-sm">
        <Checkbox
          checked={read}
          disabled={!data.editable || toggle.isPending}
          onCheckedChange={(v) => toggle.mutate({ key, done: v === true }, { onError: (e) => toast.error(errorMessage(e)) })}
        />
        I have read this lesson (optional)
      </label>
    </li>
  );
}

/** Professional Communication (module 4), shown in step A3 · Foundations. */
export function Professional({ data }: { data: Phase4Overview }) {
  const lessons = data.content.modules.find((m) => m.key === "professional")?.lessons ?? [];
  const rewrites = data.content.items.filter((i) => i.module === "professional");
  return (
    <div className="space-y-5">
      <ModuleIntro data={data} module="professional" />
      <ol className="space-y-3">
        {lessons.map((l) => (
          <LessonCard key={l.key} lesson={l} data={data} />
        ))}
      </ol>
      <SectionCard title="Rewrite these messages" description="Make each one professional, honest and respectful. All four are required.">
        <div className="space-y-3">
          {rewrites.map((item) => (
            <TextResponse key={`${item.key}-${data.responses[item.key]?.updated_at ?? ""}`} item={item} saved={data.responses[item.key]} data={data} rows={4} />
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
