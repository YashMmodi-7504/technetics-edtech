"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { Field, FormError } from "@/components/shared/form";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState, LoadingSkeleton, QueryView } from "@/components/shared/states";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api/client";
import { useApiQuery } from "@/lib/api/hooks";
import type { Items, PhaseProgress, PhaseReviewQueueItem } from "@/lib/api/types";
import { formatDateTime } from "@/lib/format";

const MIN_COMMENT = 20;

function ReviewDialog({
  item,
  decision,
  onClose,
}: {
  item: PhaseReviewQueueItem;
  decision: "approved" | "changes_requested";
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const returning = decision === "changes_requested";
  const tooShort = returning && comment.trim().length < MIN_COMMENT;

  const review = useMutation({
    mutationFn: () =>
      api.post<PhaseProgress>(`/mentor/students/${item.student.id}/phases/${item.phase_number}/review`, {
        decision,
        comment: comment.trim(),
      }),
    onSuccess: () => {
      toast.success(returning ? "Sent back with your comments." : `Phase ${item.phase_number} approved.`);
      void queryClient.invalidateQueries({ queryKey: ["mentor"] });
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {returning ? "Request changes" : "Approve"} · Phase {item.phase_number} for {item.student.full_name}
          </DialogTitle>
          <DialogDescription>
            {returning
              ? "The phase goes back to the student with your comment. They can resubmit when ready."
              : `Phase ${item.phase_number} will be marked complete and the next phase unlocks immediately. This can't be undone by a mentor.`}
          </DialogDescription>
        </DialogHeader>
        {!item.requirements_met && !returning ? (
          <p className="rounded-lg border border-warning/30 bg-warning-bg px-3 py-2 text-sm text-warning">
            Not all requirements are currently met. The system re-checks them on approval and may refuse it.
          </p>
        ) : null}
        <Field
          id="phase-review-comment"
          label={returning ? "What should the student change?" : "Comment for the student"}
          required={returning}
          hint={returning ? `At least ${MIN_COMMENT} characters (${comment.trim().length}/${MIN_COMMENT}).` : "Optional"}
        >
          {(p) => <Textarea {...p} rows={5} value={comment} onChange={(e) => setComment(e.target.value)} />}
        </Field>
        <FormError message={error} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={review.isPending}>
            Cancel
          </Button>
          <Button onClick={() => review.mutate()} disabled={review.isPending || tooShort}>
            {review.isPending ? "Saving…" : returning ? "Request changes" : "Approve phase"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function PhaseReviewsPage() {
  const queue = useApiQuery<Items<PhaseReviewQueueItem>>(["mentor", "phase-reviews"], "/mentor/phase-reviews");
  const [active, setActive] = useState<{ item: PhaseReviewQueueItem; decision: "approved" | "changes_requested" } | null>(null);

  return (
    <div className="space-y-6">
      <PageHeader title="Phase reviews" description="Students who have submitted a phase for your approval." />
      <QueryView
        query={queue}
        loading={<LoadingSkeleton rows={4} />}
        isEmpty={(d) => d.items.length === 0}
        empty={<EmptyState title="Nothing to review" description="Phase submissions from your students appear here." />}
      >
        {(d) => (
          <ul className="space-y-3">
            {d.items.map((item) => (
              <li
                key={`${item.student.id}-${item.phase_number}`}
                className="flex flex-col gap-3 rounded-xl border bg-white p-4 shadow-card sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <Link href={`/mentor/students/${item.student.id}`} className="font-medium text-primary underline">
                    {item.student.full_name}
                  </Link>
                  <p className="text-sm text-muted-foreground">
                    Phase {item.phase_number} · submitted {formatDateTime(item.submitted_at)}
                  </p>
                  <StatusBadge
                    status={item.requirements_met ? "met" : "unmet"}
                    label={item.requirements_met ? "All requirements met" : "Requirements not met"}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => setActive({ item, decision: "changes_requested" })}>
                    Request changes
                  </Button>
                  <Button onClick={() => setActive({ item, decision: "approved" })}>Approve</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </QueryView>
      {active ? <ReviewDialog item={active.item} decision={active.decision} onClose={() => setActive(null)} /> : null}
    </div>
  );
}
