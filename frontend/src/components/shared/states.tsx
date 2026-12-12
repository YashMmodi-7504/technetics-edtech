"use client";

import type { ReactNode } from "react";
import { AlertCircle, Inbox, Lock, RefreshCw } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { isApiError } from "@/lib/api/client";

export function EmptyState({
  title,
  description,
  action,
  icon,
  className,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border-strong bg-white px-6 py-12 text-center",
        className,
      )}
    >
      <div className="flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-soft to-lavender text-primary">
        {icon ?? <Inbox aria-hidden="true" className="size-5" />}
      </div>
      <div className="space-y-1">
        <p className="text-card-title">{title}</p>
        {description ? <div className="max-w-md text-sm text-muted-foreground">{description}</div> : null}
      </div>
      {action}
    </div>
  );
}

const LOCKED_CODES = new Set(["phase_locked", "not_admitted"]);

/** Error panel: API `detail`, request id, and retry (doc 06 §4). */
export function ErrorState({
  error,
  onRetry,
  title,
  className,
}: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
  className?: string;
}) {
  const apiError = isApiError(error) ? error : null;
  const locked = apiError ? LOCKED_CODES.has(apiError.code) : false;
  const heading = title ?? (locked ? "This section isn't available yet" : (apiError?.title ?? "Something went wrong"));
  const detail = apiError?.detail ?? (error instanceof Error ? error.message : "Please try again.");
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col gap-3 rounded-xl border px-5 py-5",
        locked ? "border-border bg-muted" : "border-danger/30 bg-danger-bg",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        {locked ? (
          <Lock aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
        ) : (
          <AlertCircle aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-danger" />
        )}
        <div className="space-y-1">
          <p className="font-semibold">{heading}</p>
          {detail && detail !== heading ? <p className="text-sm text-foreground/80">{detail}</p> : null}
          {apiError?.requestId ? (
            <p className="text-xs text-muted-foreground">
              Reference: <code className="font-mono">{apiError.requestId}</code>
            </p>
          ) : null}
        </div>
      </div>
      {onRetry && !locked ? (
        <div>
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw aria-hidden="true" /> Try again
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function LoadingSkeleton({
  variant = "list",
  rows = 3,
  className,
  label = "Loading",
}: {
  variant?: "list" | "cards" | "page" | "detail";
  rows?: number;
  className?: string;
  label?: string;
}) {
  return (
    <div role="status" aria-live="polite" className={cn("space-y-3", className)}>
      <span className="sr-only">{label}…</span>
      {variant === "page" ? (
        <>
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-96 max-w-full" />
          <div className="grid gap-3 pt-4 sm:grid-cols-3">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </div>
          <Skeleton className="h-48" />
        </>
      ) : variant === "cards" ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: rows }, (_, i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      ) : variant === "detail" ? (
        <>
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-40" />
        </>
      ) : (
        Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-14" />)
      )}
    </div>
  );
}

interface QueryLike<T> {
  data: T | undefined;
  error: unknown;
  isPending: boolean;
  refetch: () => unknown;
}

/** Renders loading / error / content for a TanStack query. */
export function QueryView<T>({
  query,
  children,
  loading,
  isEmpty,
  empty,
}: {
  query: QueryLike<T>;
  children: (data: T) => ReactNode;
  loading?: ReactNode;
  isEmpty?: (data: T) => boolean;
  empty?: ReactNode;
}) {
  if (query.isPending) return <>{loading ?? <LoadingSkeleton />}</>;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const data = query.data as T;
  if (isEmpty && empty && isEmpty(data)) return <>{empty}</>;
  return <>{children(data)}</>;
}
