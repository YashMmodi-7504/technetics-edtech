"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Bell, BellOff, CheckCheck, Loader2 } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { errorMessage } from "@/lib/api/client";
import {
  safeLink,
  useMarkAllRead,
  useMarkRead,
  useNotificationList,
  useUnreadCount,
  type AppNotification,
} from "@/lib/api/notifications";
import { NotificationContent } from "./notification-item";

const PANEL_SIZE = 8;

export function badgeText(count: number): string {
  return count > 99 ? "99+" : String(count);
}

function Panel({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const list = useNotificationList("all", PANEL_SIZE);
  const unread = useUnreadCount();
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();
  const items = list.data?.pages[0]?.items ?? [];
  const count = unread.data ?? 0;

  function open(n: AppNotification) {
    if (!n.read) markRead.mutate(n.id);
    const href = safeLink(n.link_path);
    onClose();
    if (href) router.push(href);
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3 border-b border-border/70 bg-gradient-to-r from-primary-soft/50 to-white px-4 py-3">
        <div className="flex items-center gap-2">
          <p className="font-heading text-[15px] font-bold tracking-tight">Notifications</p>
          {count > 0 ? (
            <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-white">{count} new</span>
          ) : null}
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="h-8 px-2 text-xs text-primary"
          disabled={count === 0 || markAll.isPending}
          onClick={() => markAll.mutate()}
        >
          {markAll.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <CheckCheck aria-hidden="true" />}
          Mark all as read
        </Button>
      </div>
      {/* The list takes whatever height is left, so the header and "View all" stay on screen. */}
      <div className="max-h-[min(26rem,60vh)] min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {list.isPending ? (
          <div className="space-y-3 p-4" aria-busy="true" aria-label="Loading notifications">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex gap-3">
                <div className="size-9 animate-pulse rounded-xl bg-surface-subtle" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-2/3 animate-pulse rounded bg-surface-subtle" />
                  <div className="h-3 w-full animate-pulse rounded bg-surface-subtle" />
                </div>
              </div>
            ))}
          </div>
        ) : list.isError ? (
          <div className="space-y-2 px-4 py-6 text-center">
            <p className="text-sm font-medium">Notifications could not be loaded.</p>
            <p className="text-xs text-muted-foreground">{errorMessage(list.error)}</p>
            <Button size="sm" variant="outline" onClick={() => void list.refetch()}>
              Try again
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-9 text-center">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-sky text-primary">
              <BellOff aria-hidden="true" className="size-5" />
            </span>
            <p className="mt-3 text-sm font-semibold">No notifications yet</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Milestones such as a validated PDF or a completed phase will appear here.
            </p>
          </div>
        ) : (
          <ul aria-label="Recent notifications" className="divide-y divide-border/60">
            {items.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => open(n)}
                  className={cn(
                    "flex w-full items-start px-4 py-3 text-left transition-colors duration-150 hover:bg-surface-tint focus-visible:bg-surface-tint focus-visible:outline-none",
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
      <div className="border-t border-border/70 bg-surface-subtle/50 p-2">
        <Button asChild variant="ghost" size="sm" className="w-full justify-center text-primary">
          <Link href="/student/notifications" onClick={onClose}>
            View all notifications <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </>
  );
}

/** Header bell: unread badge (polled) and a dropdown of the latest notifications. */
export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const unread = useUnreadCount();
  const count = unread.data ?? 0;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={cn("relative rounded-xl max-lg:size-11", open && "bg-surface-tint text-primary")}
          aria-label={count > 0 ? `Notifications, ${count} unread` : "Notifications"}
        >
          <Bell aria-hidden="true" className={cn("size-5", count > 0 && "text-foreground")} />
          {count > 0 ? (
            <span
              data-testid="notification-badge"
              aria-hidden="true"
              className="absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1 text-[10px] leading-none font-bold text-white ring-2 ring-white"
            >
              {badgeText(count)}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        collisionPadding={12}
        className="max-h-[calc(var(--radix-popover-content-available-height)-0.75rem)] w-[min(24rem,calc(100vw-1.5rem))] gap-0 overflow-hidden rounded-2xl border border-border/80 bg-white p-0 shadow-card-hover ring-0"
      >
        {open ? <Panel onClose={() => setOpen(false)} /> : null}
      </PopoverContent>
    </Popover>
  );
}
