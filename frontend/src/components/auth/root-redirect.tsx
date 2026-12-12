"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { ErrorState, LoadingSkeleton } from "@/components/shared/states";
import { isApiError } from "@/lib/api/client";
import { useMe } from "@/lib/hooks/use-me";
import { homeForRole } from "@/lib/routes";

/** `/` decides the portal from `GET /me`. */
export function RootRedirect() {
  const me = useMe();
  const router = useRouter();
  const unauthenticated = isApiError(me.error) && me.error.status === 401;

  useEffect(() => {
    if (me.data) router.replace(homeForRole(me.data.role));
    else if (unauthenticated) router.replace("/login");
  }, [me.data, unauthenticated, router]);

  if (me.error && !unauthenticated) {
    return (
      <div className="mx-auto max-w-xl p-6">
        <ErrorState error={me.error} onRetry={() => void me.refetch()} />
      </div>
    );
  }
  return <LoadingSkeleton variant="page" className="mx-auto max-w-5xl p-6" />;
}
