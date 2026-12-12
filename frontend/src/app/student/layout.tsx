import { Suspense } from "react";
import { PortalGate } from "@/components/layout/portal-gate";
import { LoadingSkeleton } from "@/components/shared/states";

export const metadata = { title: "Student portal" };

export default function StudentLayout({ children }: LayoutProps<"/student">) {
  return (
    <Suspense fallback={<div className="mx-auto max-w-5xl p-6"><LoadingSkeleton variant="page" /></div>}>
      <PortalGate portal="student">{children}</PortalGate>
    </Suspense>
  );
}
