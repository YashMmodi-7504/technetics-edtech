import { Unlock } from "lucide-react";

/**
 * Shown on a phase page when the server's all-phase access policy is active
 * (`access_policy === "open"`). Access only: completion still follows the phase sequence.
 */
export function AllPhasesOpenNotice({ policy }: { policy: "sequential" | "open" | undefined }) {
  if (policy !== "open") return null;
  return (
    <p className="mb-4 flex items-center gap-2 rounded-lg border border-primary/20 bg-surface-tint px-3 py-2 text-xs text-muted-foreground">
      <Unlock aria-hidden="true" className="size-3.5 shrink-0 text-primary" /> All four phases are open, so you can work on
      them in any order. Each phase is completed in sequence once its requirements are met.
    </p>
  );
}
