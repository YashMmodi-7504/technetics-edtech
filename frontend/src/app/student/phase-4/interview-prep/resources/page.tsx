"use client";

import Link from "next/link";
import { ArrowLeft, ExternalLink, Hourglass } from "lucide-react";
import { LEARNING_RESOURCES, RESOURCES_PENDING, ipStep } from "@/components/phase4/interview-prep/content";
import { InterviewPrepPage, JourneyLinks } from "@/components/phase4/interview-prep/ui";

/**
 * Supporting page (UX §3.5; P-2): YouTube learning resources approved by Technetics (T-4). Not a
 * numbered step. The catalogue is empty until Technetics supplies reviewed links; no video is invented.
 */
function Resources() {
  const prepare = ipStep("prepare");
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">Short videos selected and reviewed by Technetics. They open on YouTube in a new tab. Watching them never changes your progress.</p>
      {LEARNING_RESOURCES.length === 0 ? (
        <div role="status" className="flex items-start gap-3 rounded-2xl border border-dashed border-border-strong bg-white px-5 py-6">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <Hourglass aria-hidden="true" className="size-5" />
          </span>
          <div className="space-y-1">
            <p className="font-semibold">Videos coming soon</p>
            <p className="text-sm text-muted-foreground">{RESOURCES_PENDING}</p>
          </div>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2" aria-label="Learning resources">
          {LEARNING_RESOURCES.map((r) => (
            <li key={r.url} className="min-w-0 rounded-2xl border bg-white p-4 shadow-card">
              <a href={r.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-start gap-1 font-semibold text-primary underline underline-offset-2">
                {r.title} <ExternalLink aria-hidden="true" className="mt-1 size-3.5 shrink-0" />
                <span className="sr-only">(opens YouTube in a new tab)</span>
              </a>
              <p className="mt-1 text-sm text-muted-foreground">
                {r.channel} · {r.duration} · Reviewed {r.reviewed}
              </p>
            </li>
          ))}
        </ul>
      )}
      <Link href={prepare.href} className="inline-flex items-center gap-1 text-sm font-medium text-primary underline underline-offset-2">
        <ArrowLeft aria-hidden="true" className="size-3.5" /> Back to Step {prepare.number} · {prepare.title}
      </Link>
      <JourneyLinks />
    </div>
  );
}

export default function InterviewPrepResourcesPage() {
  return (
    <InterviewPrepPage title="Learning resources" description="Section B of Phase 4 · Interview Preparation · supporting page">
      {() => <Resources />}
    </InterviewPrepPage>
  );
}
