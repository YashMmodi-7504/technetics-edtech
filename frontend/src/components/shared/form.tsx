"use client";

import { forwardRef, type ReactNode, type SelectHTMLAttributes } from "react";
import { AlertCircle } from "lucide-react";
import { cn } from "cn";
import { Label } from "@/components/ui/label";

/**
 * Labelled form field. The error is linked through `aria-describedby` and announced
 * politely; pass the returned ids to the control via the render function.
 */
export function Field({
  id,
  label,
  error,
  hint,
  required,
  className,
  children,
}: {
  id: string;
  label: ReactNode;
  error?: string;
  hint?: ReactNode;
  required?: boolean;
  className?: string;
  children: (props: { id: string; "aria-invalid": boolean; "aria-describedby"?: string }) => ReactNode;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id}>
        {label}
        {required ? (
          <span aria-hidden="true" className="text-danger">
            *
          </span>
        ) : null}
      </Label>
      {children({ id, "aria-invalid": Boolean(error), "aria-describedby": describedBy })}
      {hint ? (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      <FieldMessage id={errorId} message={error} />
    </div>
  );
}

export function FieldMessage({ id, message }: { id?: string; message?: string }) {
  return (
    <p id={id} aria-live="polite" className={cn("text-xs text-danger", !message && "sr-only")}>
      {message ? (
        <span className="inline-flex items-start gap-1">
          <AlertCircle aria-hidden="true" className="mt-px size-3.5 shrink-0" />
          {message}
        </span>
      ) : null}
    </p>
  );
}

/** Native select styled like the shadcn input (works well with react-hook-form and on mobile). */
export const NativeSelect = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function NativeSelect({ className, children, ...props }, ref) {
    return (
      <select
        ref={ref}
        className={cn(
          "h-10 w-full min-w-0 rounded-[10px] border border-input bg-white px-3 text-base shadow-[0_1px_1px_rgba(11,27,52,0.03)] outline-none transition-colors",
          "focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/12",
          "disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive",
          // 16 px below lg: iOS Safari zooms the page when a smaller select is focused.
          "lg:text-sm",
          className,
        )}
        {...props}
      >
        {children}
      </select>
    );
  },
);

/** Banner for a form-level error (API `detail`). */
export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger">
      <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

export function CheckboxField({
  id,
  checked,
  onChange,
  label,
  error,
  disabled,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  error?: string;
  disabled?: boolean;
}) {
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="space-y-1">
      <div className="flex items-start gap-2.5">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={Boolean(error)}
          aria-describedby={errorId}
          className="mt-0.5 size-4 shrink-0 rounded border-input accent-[var(--primary)]"
        />
        <label htmlFor={id} className="text-sm leading-snug">
          {label}
        </label>
      </div>
      <FieldMessage id={errorId} message={error} />
    </div>
  );
}
