"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { ErrorState, LoadingSkeleton } from "@/components/shared/states";
import { isApiError } from "@/lib/api/client";
import { useMe } from "@/lib/hooks/use-me";
import { homeForRole, roleAllowedInPortal, type Portal } from "@/lib/routes";
import { AppShell } from "./app-shell";

/**
 * Client-side portal routing from `GET /me` (doc 16 §0). This is navigation only —
 * the backend enforces every permission. Unauthenticated → /login; wrong role →
 * that role's portal.
 */
export function PortalGate({ portal, children }: { portal: Portal; children: ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const pathname = usePathname();

  const unauthenticated = isApiError(me.error) && me.error.status === 401;
  const wrongPortal = me.data ? !roleAllowedInPortal(me.data.role, portal) : false;

  useEffect(() => {
    if (unauthenticated) {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    } else if (me.data && wrongPortal) {
      router.replace(homeForRole(me.data.role));
    }
  }, [unauthenticated, wrongPortal, me.data, pathname, router]);

  // Signed out or in another role's portal: never show this portal's pages; the effect above redirects.
  if (unauthenticated || wrongPortal) {
    return (
      <div className="mx-auto max-w-5xl p-6">
        <LoadingSkeleton variant="page" label="Loading your workspace" />
      </div>
    );
  }
  if (me.error) {
    return (
      <div className="mx-auto max-w-xl p-6">
        <ErrorState error={me.error} onRetry={() => void me.refetch()} />
      </div>
    );
  }
  // While `/me` is loading (always the case in the server-rendered static shell), the shell AND the
  // page are rendered. Keeping `{children}` in the tree lets Next.js render and validate the page
  // segment for instant navigation; each page shows its own loading state until `/me` resolves
  // (pages use useMe() or AdmittedOnly), and the API still enforces every permission.
  return (
    <AppShell portal={portal} me={me.data ?? null}>
      {children}
    </AppShell>
  );
}
