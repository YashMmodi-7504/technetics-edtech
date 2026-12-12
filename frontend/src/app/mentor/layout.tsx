import { Suspense } from "react";
import { PortalGate } from "@/components/layout/portal-gate";
import { LoadingSkeleton } from "@/components/shared/states";

export const metadata = { title: "Mentor portal" };

export default function MentorLayout({ children }: LayoutProps<"/mentor">) {
  return (
    <Suspense fallback={<div className="mx-auto max-w-5xl p-6"><LoadingSkeleton variant="page" /></div>}>
      <PortalGate portal="mentor">{children}</PortalGate>
    </Suspense>
  );
}
