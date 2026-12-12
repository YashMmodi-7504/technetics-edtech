"use client";

/**
 * Student notifications (backend app/api/v1/notifications.py).
 * Every notification is created by the server from a real event (registration, admission,
 * PDF validation, phase completion, ...). The client only lists them and marks them as read.
 *
 * Live updates: the unread count is polled every 30 s while the tab is visible, refetched on
 * window focus, and refreshed after any successful mutation (see components/providers.tsx).
 * No background worker is involved.
 *
 * Sign-out: the polling timer belongs to the mounted bell (and the dashboard card), which stay
 * mounted until the navigation to /login finishes. `pauseNotifications` is called before the
 * session is revoked so no notification request starts after that; sign-in calls
 * `resumeNotifications`. An expected 401 (session ended) reads as "0 unread", not an error.
 */

import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, isApiError } from "./client";
import { useHydrationSafe } from "./hooks";
import { currentLink } from "@/lib/phase4-links";

export type NotificationFilter = "all" | "unread" | "read";

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link_path: string | null;
  phase: number | null;
  created_at: string;
  read_at: string | null;
  read: boolean;
}

export interface NotificationPage {
  items: AppNotification[];
  unread_count: number;
  next_cursor: string | null;
}

export const NOTIFICATIONS_KEY = ["notifications"] as const;
const unreadKey = [...NOTIFICATIONS_KEY, "unread"] as const;
const listKey = (filter: NotificationFilter, limit: number) => [...NOTIFICATIONS_KEY, "list", filter, limit] as const;

export const POLL_MS = 30_000;
const BASE = "/notifications";

let paused = false;

/** Call before signing out: stops polling, cancels in-flight requests and clears the badge. */
export function pauseNotifications(qc: QueryClient) {
  paused = true;
  void qc.cancelQueries({ queryKey: NOTIFICATIONS_KEY });
  qc.setQueryData(unreadKey, { unread_count: 0 });
}

/** Call after a successful sign-in (or when a sign-out attempt fails). */
export function resumeNotifications() {
  paused = false;
}

export function notificationsPaused() {
  return paused;
}

/** Session ended (401): show nothing rather than an error. Any other failure is re-thrown. */
function signedOut(error: unknown) {
  return isApiError(error) && error.status === 401;
}

export function useUnreadCount(enabled = true) {
  return useHydrationSafe(
    useQuery({
      queryKey: unreadKey,
      queryFn: async ({ signal }) => {
        if (paused) return { unread_count: 0 };
        try {
          return await api.get<{ unread_count: number }>(`${BASE}/unread-count`, undefined, { signal });
        } catch (error) {
          if (signedOut(error)) return { unread_count: 0 };
          throw error;
        }
      },
      select: (d) => d.unread_count,
      enabled,
      staleTime: 10_000,
      refetchInterval: () => (paused ? false : POLL_MS),
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: true,
    }),
  );
}

export function useNotificationList(filter: NotificationFilter, limit = 20, enabled = true) {
  return useInfiniteQuery({
    queryKey: listKey(filter, limit),
    queryFn: async ({ pageParam, signal }): Promise<NotificationPage> => {
      const none = { items: [], unread_count: 0, next_cursor: null };
      if (paused) return none;
      try {
        return await api.get<NotificationPage>(BASE, { status: filter, limit, before: pageParam ?? undefined }, { signal });
      } catch (error) {
        if (signedOut(error)) return none;
        throw error;
      }
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    enabled,
    staleTime: 5_000,
  });
}

function useSync() {
  const qc = useQueryClient();
  return (unread: number) => {
    qc.setQueryData(unreadKey, { unread_count: unread });
    void qc.invalidateQueries({ queryKey: [...NOTIFICATIONS_KEY, "list"] });
  };
}

export function useMarkRead() {
  const sync = useSync();
  return useMutation({
    mutationKey: [...NOTIFICATIONS_KEY, "mark-read"],
    mutationFn: (id: string) => api.post<{ notification: AppNotification; unread_count: number }>(`${BASE}/${id}/read`),
    onSuccess: (d) => sync(d.unread_count),
  });
}

export function useMarkAllRead() {
  const sync = useSync();
  return useMutation({
    mutationKey: [...NOTIFICATIONS_KEY, "mark-all-read"],
    mutationFn: () => api.post<{ updated: number; unread_count: number }>(`${BASE}/read-all`),
    onSuccess: (d) => sync(d.unread_count),
  });
}

/** Only app-relative links are followed (defence in depth; the server enforces the same). */
export function safeLink(path: string | null): string | null {
  return path && path.startsWith("/") && !path.startsWith("//") ? currentLink(path) : null;
}

const timeFmt = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** Absolute time in India Standard Time, e.g. "28 Nov 2026, 2:05 pm". */
export function formatIST(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : timeFmt.format(d);
}

/** "Just now", "5 min ago", "3 h ago", "Yesterday", "4 days ago", then the IST date. */
export function relativeTime(iso: string, now: number = Date.now()): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "Just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return formatIST(iso);
}
