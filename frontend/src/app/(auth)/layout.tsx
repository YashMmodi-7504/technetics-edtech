import { Suspense } from "react";
import { LoadingSkeleton } from "@/components/shared/states";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="flex min-h-screen items-start justify-center bg-gradient-to-br from-sky via-surface-subtle to-lavender/80 px-4 py-10 sm:items-center">
      <Suspense fallback={<LoadingSkeleton variant="detail" className="w-full max-w-md" />}>{children}</Suspense>
    </main>
  );
}
