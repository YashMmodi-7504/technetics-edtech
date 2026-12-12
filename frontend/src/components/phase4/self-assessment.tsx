"use client";

import { useState } from "react";
import { toast } from "@/lib/toast";
import { ArrowRight, Lock } from "lucide-react";
import { cn } from "cn";
import { RatingLegend, RatingScale } from "@/components/phase4/inputs";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { StarDisplay } from "@/components/shared/star-rating";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/api/client";
import { useSaveAssessment, type Phase4Overview } from "@/lib/api/phase4";

function Comparison({ data }: { data: Phase4Overview }) {
  const { baseline, final } = data.assessments;
  if (!baseline) return null;
  return (
    <div role="region" aria-label="Self-assessment comparison" tabIndex={0} className="overflow-x-auto focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15">
      <table className="w-full text-sm">
        <caption className="sr-only">Starting point compared with final self-assessment</caption>
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th className="py-1.5 pr-3 font-medium">Ability</th>
            <th className="px-2 py-1.5 text-center font-medium">Start</th>
            <th className="px-2 py-1.5 text-center font-medium">Now</th>
            <th className="py-1.5 pl-2 text-center font-medium">Change</th>
          </tr>
        </thead>
        <tbody>
          {data.content.assessment_dimensions.map((d) => {
            const before = baseline.ratings[d.key];
            const after = final?.ratings[d.key];
            const change = after !== undefined && before !== undefined ? after - before : null;
            return (
              <tr key={d.key} className="border-t">
                <td className="py-1.5 pr-3">{d.label}</td>
                <td className="px-2 py-1.5 text-center">{before !== undefined ? <StarDisplay value={before} /> : "–"}</td>
                <td className="px-2 py-1.5 text-center">{after !== undefined ? <StarDisplay value={after} /> : "–"}</td>
                <td className={cn("py-1.5 pl-2 text-center tabular-nums", change && change > 0 ? "text-success" : "text-muted-foreground")}>
                  {change === null ? "–" : change > 0 ? `+${change}` : change}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The starting point (saved once, after confirmation) or the final self-assessment (editable). */
export function SelfAssessmentForm({ data, kind }: { data: Phase4Overview; kind: "baseline" | "final" }) {
  const save = useSaveAssessment();
  const current = data.assessments[kind];
  const [ratings, setRatings] = useState<Record<string, number>>(current?.ratings ?? {});
  const [note, setNote] = useState(current?.note ?? "");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const dims = data.content.assessment_dimensions;
  const complete = dims.every((d) => ratings[d.key] !== undefined);
  const locked = kind === "baseline" && Boolean(current);
  const disabled = !data.editable || locked;

  if (kind === "final" && !data.assessments.baseline) {
    return <p className="text-sm text-muted-foreground">Complete your starting-point self-assessment on the Phase 4 overview first.</p>;
  }

  function persist() {
    return save.mutateAsync({ kind, ratings, note: note.trim() ? note : null, confirmed: true }).then(
      () => {
        setConfirmOpen(false);
        toast.success(kind === "baseline" ? "Your starting point is saved." : "Final self-assessment saved.");
      },
      (e: unknown) => toast.error(errorMessage(e)),
    );
  }

  return (
    <div className="space-y-4">
      {kind === "baseline" ? (
        <p className="rounded-lg border border-primary/20 bg-surface-tint px-3 py-2 text-sm">{data.content.baseline_explanation}</p>
      ) : (
        <p className="text-sm text-muted-foreground">Rate the same six abilities again, honestly, then compare with your starting point.</p>
      )}
      {locked ? (
        <p className="flex items-center gap-2 text-sm font-medium">
          <Lock aria-hidden="true" className="size-4 text-muted-foreground" /> Saved as your starting point
          {current?.confirmed_at ? ` on ${new Date(current.confirmed_at).toLocaleDateString()}` : ""}. It cannot be changed.
        </p>
      ) : (
        <RatingLegend />
      )}
      <div className="divide-y divide-border/70 overflow-hidden rounded-xl border bg-white">
        {dims.map((d) => (
          <RatingScale
            key={d.key}
            name={`${kind}-${d.key}`}
            label={d.label}
            value={ratings[d.key]}
            disabled={disabled}
            onChange={(v) => setRatings((r) => ({ ...r, [d.key]: v }))}
          />
        ))}
      </div>
      {locked ? (
        // Read-only once locked: show a saved note as text, and nothing when there is none.
        current?.note ? (
          <div className="space-y-1" data-testid="baseline-note">
            <p className="text-xs font-medium">Your note</p>
            <p className="rounded-lg border bg-muted/30 px-3 py-2 text-sm whitespace-pre-line">{current.note}</p>
          </div>
        ) : null
      ) : (
        <div className="space-y-1">
          <label htmlFor={`${kind}-note`} className="text-xs font-medium">
            Note (optional)
          </label>
          <Textarea id={`${kind}-note`} rows={2} value={note} maxLength={data.content.limits.assessment_note_chars} disabled={disabled} onChange={(e) => setNote(e.target.value)} />
        </div>
      )}
      {kind === "baseline" && !locked && data.editable ? (
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          trigger={
            <Button disabled={!complete}>
              Save my starting point <ArrowRight aria-hidden="true" />
            </Button>
          }
          title="Save your starting point?"
          description={
            <>
              <p>This records where you are before Phase 4, so you can compare it with your final self-assessment at the end.</p>
              <p className="font-medium">Once saved, it cannot be changed. Make sure the ratings are honest; nobody grades them.</p>
            </>
          }
          confirmLabel="Yes, save my starting point"
          pending={save.isPending}
          onConfirm={persist}
        />
      ) : null}
      {kind === "final" && data.editable ? (
        <Button disabled={!complete || save.isPending} onClick={() => void persist()}>
          Save final self-assessment
        </Button>
      ) : null}
      {kind === "final" ? <Comparison data={data} /> : null}
    </div>
  );
}
