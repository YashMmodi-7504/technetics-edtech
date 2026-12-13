"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { ArrowRight, Award, CheckCircle2, ClipboardList, Hourglass, Lock, MailCheck, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingSkeleton } from "@/components/shared/states";
import { StatusBadge } from "@/components/shared/status-badge";
import { api, errorMessage } from "@/lib/api/client";
import { useApiQuery } from "@/lib/api/hooks";
import type { MeOut, StudentGuardianConsent } from "@/lib/api/types";
import { formatDateTime } from "@/lib/format";
import { meQueryKey, useMe } from "@/lib/hooks/use-me";

function Banner({
  icon,
  title,
  children,
  tone = "info",
  action,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  tone?: "info" | "warning" | "danger";
  action?: ReactNode;
}) {
  const toneClass =
    tone === "danger"
      ? "border-danger/30 bg-danger-bg"
      : tone === "warning"
        ? "border-warning/30 bg-warning-bg"
        : "border-primary/30 bg-surface-tint";
  return (
    <section className={`flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-start ${toneClass}`}>
      <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white">{icon}</div>
      <div className="min-w-0 flex-1 space-y-1">
        <h2 className="text-base font-semibold">{title}</h2>
        {children ? <div className="text-sm text-foreground/80">{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </section>
  );
}

/** Shows guardian consent progress for minors (`GET /student/guardian-consent`). */
export function GuardianConsentBanner() {
  const consent = useApiQuery<StudentGuardianConsent>(["student", "guardian-consent"], "/student/guardian-consent");
  const resend = useMutation({
    mutationFn: () => api.post("/student/guardian-consent/resend"),
    onSuccess: () => toast.success("We've sent the consent email again."),
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (consent.isPending) return <LoadingSkeleton rows={1} />;
  if (consent.error) return <ErrorState error={consent.error} onRetry={() => void consent.refetch()} />;
  const c = consent.data;
  const declined = c.status === "declined" || c.status === "revoked";
  return (
    <Banner
      icon={<ShieldAlert aria-hidden="true" className={declined ? "size-5 text-danger" : "size-5 text-warning"} />}
      tone={declined ? "danger" : "warning"}
      title={declined ? "Guardian consent was not given" : "Waiting for your guardian's consent"}
      action={
        !declined && c.status !== "granted" ? (
          <Button variant="outline" onClick={() => resend.mutate()} disabled={resend.isPending}>
            <MailCheck aria-hidden="true" /> {resend.isPending ? "Sending…" : "Resend email"}
          </Button>
        ) : null
      }
    >
      <p className="flex flex-wrap items-center gap-2">
        Status: <StatusBadge status={String(c.status ?? "requested")} />
      </p>
      <p className="mt-1">
        {declined
          ? "Your account stays inactive. Please contact Technetics if you think this is a mistake."
          : `We emailed ${c.guardian_email_masked}${c.requested_at ? ` on ${formatDateTime(c.requested_at)}` : ""}. Onboarding opens once they give consent.`}
      </p>
    </Banner>
  );
}

/** Re-submits a completed profile (idempotent); with automatic admission this opens Phase 1. */
function OpenPhaseOneButton() {
  const queryClient = useQueryClient();
  const open = useMutation({
    mutationFn: () => api.post("/student/onboarding/complete"),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: meQueryKey });
      await queryClient.invalidateQueries({ queryKey: ["student"] });
      toast.success("Profile completed — Phase 1 is now available.");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Button onClick={() => open.mutate()} disabled={open.isPending}>
      {open.isPending ? "Opening…" : "Open Phase 1"} <ArrowRight aria-hidden="true" />
    </Button>
  );
}

export function AdmissionBanner({ me }: { me: MeOut }) {
  const s = me.student;
  if (!s) return null;
  if (!s.onboarding_completed) {
    return (
      <Banner
        icon={<ClipboardList aria-hidden="true" className="size-5 text-primary" />}
        title="Complete your profile to unlock Phase 1"
        action={
          <Button asChild>
            <Link href="/student/onboarding">Continue profile</Link>
          </Button>
        }
      >
        Three short steps about your education and interests. Your answers save automatically, and Phase 1 · Core
        Skills opens as soon as your profile is complete.
      </Banner>
    );
  }
  if (s.admission_status === "admitted" || s.admission_status === "completed") return null;
  if (s.admission_status === "rejected") {
    return (
      <Banner icon={<ShieldAlert aria-hidden="true" className="size-5 text-danger" />} tone="danger" title="Application not accepted">
        Technetics wasn&apos;t able to admit you to this programme. Contact the Technetics team for details.
      </Banner>
    );
  }
  if (s.admission_status === "on_hold") {
    return (
      <Banner icon={<Hourglass aria-hidden="true" className="size-5 text-primary" />} title="Your application is on hold">
        The Technetics team has put your application on hold. They&apos;ll contact you if anything else is needed.
      </Banner>
    );
  }
  if (s.admission_mode === "automatic") {
    // Profile completed before automatic admission was switched on: one click opens Phase 1.
    return (
      <Banner
        icon={<CheckCircle2 aria-hidden="true" className="size-5 text-success" />}
        title="Your profile is complete"
        action={<OpenPhaseOneButton />}
      >
        Phase 1 · Core Skills is ready for you. Open it to start building your core skills.
      </Banner>
    );
  }
  return (
    <Banner icon={<Hourglass aria-hidden="true" className="size-5 text-primary" />} title="Profile submitted">
      Your profile is complete and is with the Technetics team. Phase 1 opens as soon as your place is confirmed.
    </Banner>
  );
}

/**
 * Admission has been passed: admitted, or completed (Job Ready). Display/read purposes only; the
 * server decides every write (completed phases are read-only there).
 */
export function hasPassedAdmission(me: MeOut): boolean {
  const status = me.student?.admission_status;
  return status === "admitted" || status === "completed";
}

export function isJobReady(me: MeOut): boolean {
  return me.student?.admission_status === "completed";
}

/** Shown to a student who has completed all four phases. */
const JOB_READY_PHASES = ["Core Skills", "Process Management", "Digital Footprint", "Communication"];

/** Shown once all four phases are complete: an achievement, worded so it never implies a job offer. */
export function JobReadyBanner() {
  return (
    <section
      aria-labelledby="job-ready-heading"
      className="relative overflow-hidden rounded-2xl border border-mint-strong/25 bg-gradient-to-br from-mint via-white to-sky p-6 shadow-card sm:p-7"
    >
      <div aria-hidden="true" className="pointer-events-none absolute -top-20 -right-12 size-56 rounded-full bg-white/60 blur-2xl" />
      <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
        <span
          aria-hidden="true"
          className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-mint-strong text-white shadow-[0_8px_20px_-8px_rgba(21,128,61,0.55)] motion-safe:animate-fade-up"
        >
          <Award className="size-8" />
        </span>
        <div className="min-w-0 flex-1 space-y-2">
          <h2 id="job-ready-heading" className="font-heading text-xl font-bold tracking-tight text-foreground">
            Job Ready: all four phases are complete
          </h2>
          <p className="text-sm leading-relaxed text-foreground/75">
            You have completed Core Skills, Process Management, Digital Footprint and Communication. Your work stays
            available to read. Job Ready recognises your preparation; it is not a guarantee of employment.
          </p>
          <p className="flex flex-wrap gap-2 pt-1">
            {JOB_READY_PHASES.map((name) => (
              <span
                key={name}
                className="inline-flex items-center gap-1 rounded-full border border-mint-strong/20 bg-white/80 px-2.5 py-1 text-xs font-semibold text-mint-strong"
              >
                <CheckCircle2 aria-hidden="true" className="size-3.5" />
                {name}
              </span>
            ))}
          </p>
        </div>
        <Button asChild variant="outline" className="shrink-0 self-start bg-white/90 sm:self-center">
          <Link href="/student/progress">View your journey</Link>
        </Button>
      </div>
    </section>
  );
}

/** True when the student account can't use the phase features yet. */
function blockedReason(me: MeOut): "consent" | "admission" | null {
  const s = me.student;
  if (!s) return "admission";
  if (me.status === "pending_guardian_consent" || (s.is_minor && s.guardian_consent_status !== "granted")) return "consent";
  if (!hasPassedAdmission(me)) return "admission";
  return null;
}

/** Renders phase content only for admitted students; otherwise explains why it's locked. */
export function AdmittedOnly({ children }: { children: ReactNode }) {
  const me = useMe();
  if (me.isPending) return <LoadingSkeleton variant="page" />;
  if (me.error || !me.data) return <ErrorState error={me.error} onRetry={() => void me.refetch()} />;
  const reason = blockedReason(me.data);
  // A blocked page still needs a page heading for screen readers (the banner titles are h2).
  if (reason === "consent")
    return (
      <>
        <h1 className="sr-only">Guardian consent needed</h1>
        <GuardianConsentBanner />
      </>
    );
  if (reason === "admission")
    return (
      <>
        <h1 className="sr-only">Phase 1 is not open yet</h1>
        <AdmissionBanner me={me.data} />
      </>
    );
  return <>{children}</>;
}

export function LockedPhase({ phase, reason }: { phase: number; reason?: string }) {
  return (
    <Banner icon={<Lock aria-hidden="true" className="size-5 text-muted-foreground" />} title={`Phase ${phase} is locked`}>
      {reason ?? `It unlocks automatically when Phase ${phase - 1} is completed.`}{" "}
      <Link href="/student/progress" className="text-primary underline">
        See your progress
      </Link>
    </Banner>
  );
}

export { Banner, blockedReason };
