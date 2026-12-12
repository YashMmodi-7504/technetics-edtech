import { AlertTriangle, CheckCircle2, Circle, Clock, Lock, XCircle, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { humanize } from "@/lib/format";

type Tone = "success" | "warning" | "danger" | "info" | "neutral" | "locked";

const TONE_BY_STATUS: Record<string, Tone> = {
  completed: "success",
  approved: "success",
  accepted: "success",
  passed: "success",
  verified: "success",
  admitted: "success",
  active: "success",
  granted: "success",
  published: "success",
  evaluated: "success",
  met: "success",

  pending_review: "warning",
  submitted: "warning",
  changes_requested: "warning",
  on_hold: "warning",
  requested: "warning",
  unverified: "warning",
  draft: "warning",
  pending_verification: "warning",
  pending_guardian_consent: "warning",
  generating: "info",
  queued: "info",
  running: "info",

  in_progress: "info",
  under_validation: "info",
  assigned: "info",
  applied: "info",
  invited: "info",

  rejected: "danger",
  failed: "danger",
  declined: "danger",
  revoked: "danger",
  expired: "danger",
  suspended: "danger",
  unmet: "danger",

  locked: "locked",
  not_started: "neutral",
  not_submitted: "neutral",
  archived: "neutral",
  superseded: "neutral",
};

const TONE_STYLE: Record<Tone, { icon: LucideIcon; className: string }> = {
  success: { icon: CheckCircle2, className: "border-mint-strong/20 bg-mint text-mint-strong" },
  warning: { icon: AlertTriangle, className: "border-warning/30 bg-warning-bg text-warning" },
  danger: { icon: XCircle, className: "border-danger/30 bg-danger-bg text-danger" },
  info: { icon: Clock, className: "border-primary/20 bg-primary-soft/60 text-primary" },
  neutral: { icon: Circle, className: "border-border bg-white text-muted-foreground" },
  locked: { icon: Lock, className: "border-border bg-muted text-muted-foreground" },
};

/** Status pill: always icon + text, never colour alone (doc 06 §2). */
export function StatusBadge({
  status,
  label,
  className,
}: {
  status: string | null | undefined;
  label?: string;
  className?: string;
}) {
  const key = status ?? "not_started";
  const tone = TONE_BY_STATUS[key] ?? "neutral";
  const { icon: Icon, className: toneClass } = TONE_STYLE[tone];
  return (
    <span
      data-status={key}
      className={cn(
        "inline-flex h-6 w-fit items-center gap-1 rounded-full border px-2.5 text-xs font-semibold whitespace-nowrap",
        toneClass,
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      {label ?? humanize(status, "Not started")}
    </span>
  );
}
