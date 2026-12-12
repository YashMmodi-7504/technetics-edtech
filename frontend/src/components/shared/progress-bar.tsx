import { cn } from "cn";

/**
 * Accessible progress bar. The fill animates in once (disabled by prefers-reduced-motion via the
 * global rule); the value always comes from the API, never computed client-side.
 */
export function ProgressBar({
  value,
  label,
  tone = "primary",
  size = "md",
  className,
}: {
  value: number | null | undefined;
  label: string;
  tone?: "primary" | "success" | "warning";
  size?: "sm" | "md";
  className?: string;
}) {
  const pct = Math.max(0, Math.min(100, Math.round(value ?? 0)));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className={cn("w-full overflow-hidden rounded-full bg-sky", size === "sm" ? "h-1.5" : "h-2", className)}
    >
      <div
        className={cn(
          "h-full origin-left animate-progress-grow rounded-full",
          tone === "success" ? "bg-gradient-to-r from-emerald-500 to-mint-strong" : tone === "warning" ? "bg-warning" : "bg-gradient-to-r from-sky-strong to-primary",
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
