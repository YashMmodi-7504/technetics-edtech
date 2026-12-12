"use client"

import type { CSSProperties } from "react"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleAlert, CircleCheck, Info, Loader2, TriangleAlert } from "lucide-react"
// Loaded with the global Toaster so the helper (and its development-only test hook) is always ready.
import "@/lib/toast"

/**
 * Temporary notifications (pop-ups): top-centre, light-theme cards. Call them through `@/lib/toast`.
 *
 * - Position: horizontally centred near the top. 1024px and wider: 28px from the top (the header's
 *   centre is empty there). Below 1024px: just below the 64px header (76px plus the device safe
 *   area), so the bell, account menu and navigation button stay uncovered; the card is about
 *   92% of the screen width on phones. Offset and width are CSS variables in globals.css
 *   (--tn-toast-top, --tn-toast-width); between 1024 and ~1140px the card narrows so it never
 *   reaches the bell or account menu on the right of the header.
 * - Several at once: listed one below another with a 12px gap, newest on top, at most three.
 * - Motion: fade + slight scale entrance from just above and a fade-out; none when the user
 *   prefers reduced motion (sonner disables its transitions in that case).
 * - Accessibility: a polite live region that never takes focus; errors are role="alert".
 * The card's look lives in globals.css (`.tn-toaster`): sonner injects unlayered CSS, so plain
 * scoped rules are used instead of utility classes.
 */
const ICON = "size-6"

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="light"
      position="top-center"
      offset={{ top: "var(--tn-toast-top)" }}
      mobileOffset={{ top: "var(--tn-toast-top)", left: "4vw", right: "4vw" }}
      expand
      visibleToasts={3}
      gap={12}
      closeButton
      containerAriaLabel="Messages"
      className="toaster tn-toaster"
      style={{ "--width": "var(--tn-toast-width)" } as CSSProperties}
      icons={{
        success: <CircleCheck className={ICON} strokeWidth={2.2} />,
        info: <Info className={ICON} strokeWidth={2.2} />,
        warning: <TriangleAlert className={ICON} strokeWidth={2.2} />,
        error: <CircleAlert className={ICON} strokeWidth={2.2} />,
        loading: <Loader2 className={`${ICON} animate-spin`} />,
      }}
      toastOptions={{
        unstyled: true,
        closeButtonAriaLabel: "Close notification",
        classNames: {
          toast: "tn-toast",
          success: "tn-toast--success",
          error: "tn-toast--error",
          warning: "tn-toast--warning",
          info: "tn-toast--info",
          loading: "tn-toast--info",
          default: "tn-toast--info",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
