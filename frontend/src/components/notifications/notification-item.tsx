"use client";

import {
  AlertTriangle,
  Award,
  Bell,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  FileX2,
  FolderKanban,
  GraduationCap,
  Info,
  Link2,
  MessageSquareText,
  Paperclip,
  Unlock,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { cn } from "cn";
import { formatIST, relativeTime, type AppNotification } from "@/lib/api/notifications";

type Tone = "primary" | "mint" | "lavender" | "cyan" | "amber";

const TONE: Record<Tone, string> = {
  primary: "bg-primary-soft text-primary",
  mint: "bg-mint text-mint-strong",
  lavender: "bg-lavender text-lavender-strong",
  cyan: "bg-cyan-soft text-cyan-strong",
  amber: "bg-amber-soft text-warning",
};

const KIND: Record<string, { icon: LucideIcon; tone: Tone }> = {
  account_registered: { icon: UserPlus, tone: "lavender" },
  application_received: { icon: ClipboardCheck, tone: "primary" },
  admitted: { icon: GraduationCap, tone: "mint" },
  admission_update: { icon: Info, tone: "amber" },
  pdf_approved: { icon: FileCheck2, tone: "mint" },
  pdf_rejected: { icon: FileX2, tone: "amber" },
  project_created: { icon: FolderKanban, tone: "cyan" },
  evidence_uploaded: { icon: Paperclip, tone: "cyan" },
  links_category_complete: { icon: Link2, tone: "lavender" },
  links_complete: { icon: Link2, tone: "mint" },
  module_complete: { icon: MessageSquareText, tone: "lavender" },
  phase_completed: { icon: CheckCircle2, tone: "mint" },
  phase_unlocked: { icon: Unlock, tone: "primary" },
  changes_requested: { icon: AlertTriangle, tone: "amber" },
  job_ready: { icon: Award, tone: "mint" },
};

export function NotificationIcon({ type, className }: { type: string; className?: string }) {
  const k = KIND[type] ?? { icon: Bell, tone: "primary" as Tone };
  const Icon = k.icon;
  return (
    <span aria-hidden="true" className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", TONE[k.tone], className)}>
      <Icon className="size-[18px]" />
    </span>
  );
}

/** Title, message, time and unread marker. Interactive wrappers are supplied by the caller. */
export function NotificationContent({ n, compact = false }: { n: AppNotification; compact?: boolean }) {
  return (
    <div className="flex min-w-0 flex-1 items-start gap-3">
      <NotificationIcon type={n.type} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <p className={cn("min-w-0 flex-1 text-sm leading-snug", n.read ? "font-medium text-foreground/80" : "font-semibold text-foreground")}>
            {n.title}
          </p>
          {!n.read ? (
            <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary">
              <span className="sr-only">Unread</span>
            </span>
          ) : null}
        </div>
        {n.body ? (
          <p className={cn("mt-0.5 text-[13px] leading-relaxed text-muted-foreground", compact && "line-clamp-2")}>{n.body}</p>
        ) : null}
        <p className="mt-1 text-xs text-text-subtle">
          <time dateTime={n.created_at} title={`${formatIST(n.created_at)} IST`}>
            {relativeTime(n.created_at)}
          </time>
          {n.phase ? <span> · Phase {n.phase}</span> : null}
        </p>
      </div>
    </div>
  );
}
