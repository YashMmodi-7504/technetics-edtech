import { Suspense } from "react";
import { LoadingSkeleton } from "@/components/shared/states";

export const metadata = { title: "Guardian consent" };

export default function GuardianConsentLayout({ children }: LayoutProps<"/guardian-consent">) {
  return (
    <main className="flex min-h-screen items-start justify-center bg-surface-subtle px-4 py-10">
      <Suspense fallback={<LoadingSkeleton variant="detail" className="w-full max-w-2xl" />}>{children}</Suspense>
    </main>
  );
}
