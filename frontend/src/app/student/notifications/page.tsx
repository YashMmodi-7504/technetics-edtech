"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "@/lib/toast";
import { ArrowRight, Bell, BellOff, Check, CheckCheck, Inbox, Loader2, MailOpen } from "lucide-react";
import { cn } from "cn";
import { NotificationContent } from "@/components/notifications/notification-item";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState, ErrorState, LoadingSkeleton } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/api/client";
import {
  safeLink,
  useMarkAllRead,
  useMarkRead,
  useNotificationList,
  useUnreadCount,
  type AppNotification,
  type NotificationFilter,
} from "@/lib/api/notifications";

const FILTERS: { key: NotificationFilter; label: string; icon: typeof Bell }[] = [
  { key: "all", label: "All", icon: Inbox },
  { key: "unread", label: "Unread", icon: Bell },
  { key: "read", label: "Read", icon: MailOpen },
];

const EMPTY: Record<NotificationFilter, { title: string; description: string }> = {
  all: {
    title: "No notifications yet",
    description: "Milestones such as a validated PDF, an unlocked phase or a completed phase will appear here.",
  },
  unread: { title: "You're all caught up", description: "There are no unread notifications." },
  read: { title: "Nothing read yet", description: "Notifications you open or mark as read are listed here." },
};

function Row({ n }: { n: AppNotification }) {
  const markRead = useMarkRead();
  const href = safeLink(n.link_path);
  return (
    <li
      className={cn(
        "relative flex flex-col gap-3 rounded-2xl border bg-white p-4 transition-shadow duration-150 hover:shadow-card sm:flex-row sm:items-center sm:p-5",
        !n.read && "border-primary/25 bg-gradient-to-r from-primary-soft/35 to-white",
      )}
    >
      {!n.read ? <span aria-hidden="true" className="absolute inset-y-4 left-0 w-[3px] rounded-r-full bg-primary" /> : null}
      <NotificationContent n={n} />
      <div className="flex shrink-0 items-center gap-2 pl-12 sm:pl-0">
        {!n.read ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={markRead.isPending}
            aria-label={`Mark "${n.title}" as read`}
            onClick={() => markRead.mutate(n.id, { onError: (e) => toast.error(errorMessage(e)) })}
          >
            {markRead.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Check aria-hidden="true" />}
            Mark as read
          </Button>
        ) : null}
        {href ? (
          <Button asChild variant="outline" size="sm">
            <Link href={href} onClick={() => (!n.read ? markRead.mutate(n.id) : undefined)}>
              Open <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        ) : null}
      </div>
    </li>
  );
}

export default function NotificationsPage() {
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const list = useNotificationList(filter);
  const unread = useUnreadCount();
  const markAll = useMarkAllRead();
  const count = unread.data ?? 0;
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Account"
        icon={<span className="flex size-12 items-center justify-center rounded-2xl bg-sky text-primary shadow-card"><Bell className="size-5" /></span>}
        title="Notifications"
        description="Updates about your admission, your work and your progress through the four phases."
        actions={
          <Button
            variant="outline"
            disabled={count === 0 || markAll.isPending}
            onClick={() =>
              markAll.mutate(undefined, {
                onSuccess: (d) => toast.success(d.updated ? `${d.updated} marked as read.` : "Everything is already read."),
                onError: (e) => toast.error(errorMessage(e)),
              })
            }
          >
            {markAll.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <CheckCheck aria-hidden="true" />}
            Mark all as read
          </Button>
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Filter notifications" className="flex gap-1 rounded-2xl border bg-white p-1.5 shadow-card">
          {FILTERS.map((f) => {
            const Icon = f.icon;
            return (
              <button
                key={f.key}
                type="button"
                aria-pressed={filter === f.key}
                onClick={() => setFilter(f.key)}
                className={cn(
                  "flex h-9 items-center gap-1.5 rounded-[10px] px-3 text-[13.5px] font-semibold transition-[background-color,color] duration-200 sm:px-4",
                  filter === f.key ? "bg-primary text-primary-foreground shadow-primary" : "text-muted-foreground hover:bg-surface-tint hover:text-primary",
                )}
              >
                <Icon aria-hidden="true" className="size-4" />
                {f.label}
                {f.key === "unread" && count > 0 ? (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[11px] leading-none",
                      filter === f.key ? "bg-white/25 text-white" : "bg-primary-soft text-primary",
                    )}
                  >
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {count === 0 ? "No unread notifications" : `${count} unread`}
        </p>
      </div>
      {list.isPending ? (
        <LoadingSkeleton variant="list" rows={4} label="Loading notifications" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} title="Notifications could not be loaded" />
      ) : items.length === 0 ? (
        <EmptyState
          icon={filter === "unread" ? <Check className="size-5" /> : <BellOff className="size-5" />}
          title={EMPTY[filter].title}
          description={EMPTY[filter].description}
        />
      ) : (
        <>
          <ul aria-label={`${FILTERS.find((f) => f.key === filter)?.label} notifications`} className="space-y-3">
            {items.map((n) => (
              <Row key={n.id} n={n} />
            ))}
          </ul>
          {list.hasNextPage ? (
            <div className="flex justify-center">
              <Button variant="outline" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                {list.isFetchingNextPage ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
                Load older notifications
              </Button>
            </div>
          ) : (
            <p className="text-center text-xs text-text-subtle">You have reached the oldest notification.</p>
          )}
        </>
      )}
    </div>
  );
}
