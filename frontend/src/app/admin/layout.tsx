import { Suspense } from "react";
import { PortalGate } from "@/components/layout/portal-gate";
import { LoadingSkeleton } from "@/components/shared/states";

export const metadata = { title: "Admin portal" };

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <Suspense fallback={<div className="mx-auto max-w-5xl p-6"><LoadingSkeleton variant="page" /></div>}>
      <PortalGate portal="admin">{children}</PortalGate>
    </Suspense>
  );
}
