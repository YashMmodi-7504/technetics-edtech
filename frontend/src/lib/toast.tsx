"use client";

/**
 * The app's temporary notifications (pop-ups), shown by the global <Toaster /> in
 * components/ui/sonner.tsx. Every call site uses this module, never `sonner` directly, so the
 * design is applied consistently:
 * - one-line calls (`toast.success("Session signed out.")`) get a clear heading for their type,
 *   with the message underneath;
 * - errors stay on screen longer and are announced immediately by screen readers (role="alert");
 *   other types are announced politely and never take keyboard focus.
 * These pop-ups are separate from the persistent notifications in the bell (lib/api/notifications).
 */

import type { ReactNode } from "react";
import { toast as sonner, type ExternalToast } from "sonner";

export type ToastKind = "success" | "error" | "warning" | "info";

export const TOAST_HEADINGS: Record<ToastKind, string> = {
  success: "Success",
  error: "Something went wrong",
  warning: "Please check",
  info: "Good to know",
};

export const TOAST_DURATION_MS: Record<ToastKind, number> = {
  success: 5000,
  info: 6000,
  warning: 8000,
  error: 9000,
};

function show(kind: ToastKind, message: ReactNode, options: ExternalToast = {}) {
  // With an explicit description the message is the heading; otherwise the type supplies one.
  const hasDescription = options.description !== undefined && options.description !== null;
  const title = hasDescription ? message : TOAST_HEADINGS[kind];
  const body = hasDescription ? options.description : message;
  const description = kind === "error" ? <span role="alert">{body as ReactNode}</span> : body;
  return sonner[kind](title, { duration: TOAST_DURATION_MS[kind], ...options, description });
}

export const toast = {
  success: (message: ReactNode, options?: ExternalToast) => show("success", message, options),
  error: (message: ReactNode, options?: ExternalToast) => show("error", message, options),
  warning: (message: ReactNode, options?: ExternalToast) => show("warning", message, options),
  info: (message: ReactNode, options?: ExternalToast) => show("info", message, options),
  dismiss: (id?: string | number) => sonner.dismiss(id),
};

// Development only (`next dev`): lets browser tests show every pop-up type. Production builds
// replace NODE_ENV with "production" and drop this block entirely.
if (process.env.NODE_ENV === "development" && typeof window !== "undefined") {
  (window as unknown as { __tnToast?: typeof toast }).__tnToast = toast;
}
