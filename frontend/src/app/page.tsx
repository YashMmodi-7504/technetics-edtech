import { Suspense } from "react";
import { RootRedirect } from "@/components/auth/root-redirect";
import { LoadingSkeleton } from "@/components/shared/states";

export default function Home() {
  return (
    <Suspense fallback={<LoadingSkeleton variant="page" className="mx-auto max-w-5xl p-6" />}>
      <RootRedirect />
    </Suspense>
  );
}
