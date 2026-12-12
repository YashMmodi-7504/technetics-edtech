"use client";

import { OnboardingWizard } from "@/components/student/onboarding-wizard";
import { GuardianConsentBanner, blockedReason } from "@/components/student/gates";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState, LoadingSkeleton } from "@/components/shared/states";
import { useMe } from "@/lib/hooks/use-me";

export default function OnboardingPage() {
  const me = useMe();
  if (me.isPending) return <LoadingSkeleton variant="page" />;
  if (me.error || !me.data) return <ErrorState error={me.error} onRetry={() => void me.refetch()} />;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Set up your profile"
        description="Tell us about your education and interests. We use this to match you with career roles."
      />
      {blockedReason(me.data) === "consent" ? <GuardianConsentBanner /> : <OnboardingWizard />}
    </div>
  );
}
