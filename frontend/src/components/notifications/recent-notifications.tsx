"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Bell, BellOff } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { safeLink, useMarkRead, useNotificationList, useUnreadCount, type AppNotification } from "@/lib/api/notifications";
import { NotificationContent } from "./notification-item";

const SHOWN = 3;

/** Dashboard card: the latest real notifications, with a link to the full list. */
export function RecentNotificationsCard() {
  const router = useRouter();
  const list = useNotificationList("all", SHOWN);
  const unread = useUnreadCount();
  const markRead = useMarkRead();
  const items = list.data?.pages[0]?.items ?? [];
  const count = unread.data ?? 0;

  function open(n: AppNotification) {
    if (!n.read) markRead.mutate(n.id);
    const href = safeLink(n.link_path);
    if (href) router.push(href);
  }

  return (
    <section aria-labelledby="recent-notifications-heading" className="flex h-full flex-col rounded-2xl border bg-white p-6 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-lavender text-lavender-strong">
            <Bell className="size-5" />
          </span>
          <div>
            <h2 id="recent-notifications-heading" className="text-section-title">
              Notifications
            </h2>
            <p className="text-sm text-muted-foreground">{count > 0 ? `${count} unread` : "You're all caught up"}</p>
          </div>
        </div>
      </div>
      <div className="mt-4 flex-1">
        {list.isPending ? (
          <div className="space-y-3" aria-busy="true" aria-label="Loading notifications">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded-xl bg-surface-subtle" />
            ))}
          </div>
        ) : list.isError ? (
          <p className="rounded-xl bg-surface-subtle px-4 py-5 text-center text-sm text-muted-foreground">
            Notifications could not be loaded.{" "}
            <button type="button" className="font-semibold text-primary hover:underline" onClick={() => void list.refetch()}>
              Try again
            </button>
          </p>
        ) : items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center rounded-2xl bg-lavender/50 px-5 py-7 text-center">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-white text-lavender-strong shadow-card">
              <BellOff aria-hidden="true" className="size-5" />
            </span>
            <p className="mt-3 text-sm font-semibold">No notifications yet</p>
            <p className="mt-1 max-w-[16rem] text-xs leading-relaxed text-muted-foreground">
              Milestones in your journey will appear here as they happen.
            </p>
          </div>
        ) : (
          <ul aria-label="Latest notifications" className="-mx-2 space-y-1">
            {items.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => open(n)}
                  className={cn(
                    "flex w-full items-start rounded-xl px-2 py-2.5 text-left transition-colors duration-150 hover:bg-surface-tint focus-visible:bg-surface-tint focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:outline-none",
                    !n.read && "bg-primary-soft/25",
                  )}
                >
                  <NotificationContent n={n} compact />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Button asChild variant="ghost" size="sm" className="mt-3 self-start text-primary">
        <Link href="/student/notifications">
          View all notifications <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
    </section>
  );
}
