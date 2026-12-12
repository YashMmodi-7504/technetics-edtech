"use client";

import { useState } from "react";
import { Star } from "lucide-react";
import { cn } from "cn";

/**
 * Five-star rating (values are plain integers 1-5; nothing about the stored data changes).
 *
 * `StarRating` is built from native radio buttons inside a fieldset, so it keeps the platform's
 * behaviour: Tab moves into the group, arrow keys move between ratings and select them, screen
 * readers announce "<question>: 3 out of 5 stars, radio button, checked". Selection is shown by
 * filled versus outlined stars and by the visible "3 of 5" text, not by colour alone.
 * `StarDisplay` is the read-only version for saved ratings.
 */

const LEVELS = [1, 2, 3, 4, 5] as const;

/** Accessible wording for a rating, e.g. "3 out of 5 stars". */
export function starsLabel(n: number) {
  return `${n} out of 5 stars`;
}

export function StarRating({
  name,
  label,
  value,
  onChange,
  disabled = false,
}: {
  /** Radio group name; unique per question on the page. */
  name: string;
  /** The statement being rated (the fieldset's accessible name). */
  label: string;
  /** The current rating (1-5), or undefined when not rated yet. */
  value: number | undefined;
  onChange: (value: number) => void;
  /** Read-only (for example a saved starting point): the stars still show the rating. */
  disabled?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = !disabled && hover !== null ? hover : (value ?? 0);
  return (
    <fieldset
      className="grid gap-1 px-3 py-3 transition-colors duration-150 hover:bg-surface-subtle/60 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6 sm:px-4"
      disabled={disabled}
    >
      <legend className="sr-only">{label}</legend>
      <span aria-hidden="true" className="text-sm leading-snug text-foreground">
        {label}
      </span>
      <div className="flex flex-wrap items-center gap-x-2">
        <div className="-ml-1.5 flex sm:ml-0" onPointerLeave={() => setHover(null)}>
          {LEVELS.map((n) => {
            const on = n <= shown;
            return (
              <label
                key={n}
                // Hover preview for a real mouse only: a tap on a touch screen must not leave a "stuck" preview.
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") setHover(n);
                }}
                className={cn(
                  // 44 px tap targets below lg, 36 px with a mouse-sized layout; the star itself is smaller.
                  "group/star flex size-11 items-center justify-center rounded-lg transition-colors duration-150 lg:size-9",
                  "has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
                  disabled ? "cursor-default" : "cursor-pointer hover:bg-primary-soft/50",
                )}
              >
                <input
                  type="radio"
                  className="sr-only"
                  name={name}
                  value={n}
                  checked={value === n}
                  onChange={() => {
                    setHover(null);
                    onChange(n);
                  }}
                  aria-label={`${label}: ${starsLabel(n)}`}
                />
                <Star
                  aria-hidden="true"
                  strokeWidth={1.75}
                  className={cn(
                    "size-6 transition-[color,fill,transform] duration-150 motion-reduce:transition-none lg:size-[22px]",
                    on ? "fill-primary text-primary" : "fill-transparent text-text-subtle",
                    !disabled && "group-hover/star:scale-110",
                  )}
                />
              </label>
            );
          })}
        </div>
        <span aria-hidden="true" className="min-w-14 text-xs text-muted-foreground tabular-nums">
          {value ? `${value} of 5` : "Not rated"}
        </span>
      </div>
    </fieldset>
  );
}

/** Read-only stars for a saved rating. Announced as "3 out of 5 stars". */
export function StarDisplay({ value, className }: { value: number; className?: string }) {
  const v = Math.max(0, Math.min(5, Math.round(value)));
  return (
    <span role="img" aria-label={starsLabel(v)} className={cn("inline-flex items-center gap-0.5 align-middle", className)}>
      {LEVELS.map((n) => (
        <Star
          key={n}
          aria-hidden="true"
          strokeWidth={1.75}
          className={cn("size-3.5", n <= v ? "fill-primary text-primary" : "fill-transparent text-text-subtle")}
        />
      ))}
    </span>
  );
}
