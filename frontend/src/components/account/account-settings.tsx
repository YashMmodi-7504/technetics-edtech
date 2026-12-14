"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import Link from "next/link";
import type { ReactNode } from "react";
import { GraduationCap, KeyRound, Laptop, LogOut, Pencil, UserRound } from "lucide-react";
import { z } from "zod";
import { PasswordInput, passwordSchema } from "@/components/auth/fields";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Field, FormError } from "@/components/shared/form";
import { DetailList, PageHeader, SectionCard } from "@/components/shared/page-header";
import { LoadingSkeleton, QueryView } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api/client";
import { useApiQuery } from "@/lib/api/hooks";
import type { Items, OnboardingOptions, SessionOut, StudentProfile } from "@/lib/api/types";
import { formatDateTime, humanize } from "@/lib/format";
import { applyApiFieldErrors } from "@/lib/forms";
import { pauseNotifications, resumeNotifications } from "@/lib/api/notifications";
import { useMe } from "@/lib/hooks/use-me";
import { useSignOut } from "@/lib/hooks/use-sign-out";

const sessionsKey = ["me", "sessions"] as const;

function Sessions() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const sessions = useApiQuery<Items<SessionOut>>(sessionsKey, "/me/sessions");
  const revoke = useMutation({
    mutationFn: (s: SessionOut) => api.delete(`/me/sessions/${s.id}`).then(() => s),
    onMutate: (s) => {
      if (s.current) pauseNotifications(queryClient); // this session is about to end
    },
    onSuccess: (s) => {
      if (s.current) {
        queryClient.clear();
        router.replace("/login");
        return;
      }
      toast.success("Session signed out.");
      void queryClient.invalidateQueries({ queryKey: sessionsKey });
    },
    onError: (e) => {
      resumeNotifications();
      toast.error(errorMessage(e));
    },
  });
  const logoutAll = useMutation({
    mutationFn: () => api.post("/auth/logout-all"),
    onMutate: () => pauseNotifications(queryClient),
    onSuccess: () => {
      queryClient.clear();
      router.replace("/login");
    },
    onError: (e) => {
      resumeNotifications();
      toast.error(errorMessage(e));
    },
  });

  return (
    <SectionCard
      title="Active sessions"
      description="Devices currently signed in to your account."
      actions={
        <ConfirmDialog
          trigger={<Button variant="outline">Sign out everywhere</Button>}
          title="Sign out of all devices?"
          description={<p>Every session, including this one, will be signed out. You&apos;ll need to sign in again.</p>}
          confirmLabel="Sign out everywhere"
          destructive
          pending={logoutAll.isPending}
          onConfirm={() => logoutAll.mutate()}
        />
      }
    >
      <QueryView query={sessions} loading={<LoadingSkeleton rows={2} />}>
        {(d) =>
          d.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No active sessions.</p>
          ) : (
            <ul className="divide-y">
              {d.items.map((s) => (
                <li key={s.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center">
                  <span aria-hidden="true" className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-surface-tint text-primary sm:flex">
                    <Laptop className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <p className="min-w-0 truncate text-sm font-semibold" title={s.user_agent}>
                        {s.user_agent || "Unknown device"}
                      </p>
                      {s.current ? (
                        <span className="shrink-0 rounded-full border border-primary/20 bg-primary-soft/60 px-2.5 py-0.5 text-xs font-semibold text-primary">
                          This device
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">Signed in {formatDateTime(s.created_at)}</p>
                  </div>
                  <Button variant="outline" size="sm" disabled={revoke.isPending} onClick={() => revoke.mutate(s)}>
                    {s.current ? "Sign out" : "Revoke"}
                  </Button>
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
    </SectionCard>
  );
}

const pwSchema = z
  .object({ current_password: z.string().min(1, "Enter your current password."), new_password: passwordSchema, confirm: z.string() })
  .refine((v) => v.new_password === v.confirm, { path: ["confirm"], message: "The passwords don't match." });
type PwValues = z.infer<typeof pwSchema>;

function ChangePassword() {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PwValues>({ resolver: zodResolver(pwSchema), defaultValues: { current_password: "", new_password: "", confirm: "" } });

  async function onSubmit(v: PwValues) {
    setFormError(null);
    try {
      await api.post("/auth/change-password", { current_password: v.current_password, new_password: v.new_password });
      reset();
      toast.success("Password changed.");
    } catch (error) {
      applyApiFieldErrors(error, setError, ["current_password", "new_password"]);
      setFormError(errorMessage(error));
    }
  }

  return (
    <SectionCard title="Change password" description="Use at least 10 characters. You stay signed in on this device.">
      <form onSubmit={handleSubmit(onSubmit)} className="max-w-md space-y-4" noValidate>
        <Field id="current_password" label="Current password" error={errors.current_password?.message}>
          {(p) => <PasswordInput {...p} autoComplete="current-password" {...register("current_password")} />}
        </Field>
        <Field id="new_password" label="New password" hint="At least 10 characters." error={errors.new_password?.message}>
          {(p) => <PasswordInput {...p} autoComplete="new-password" {...register("new_password")} />}
        </Field>
        <Field id="confirm_new" label="Confirm new password" error={errors.confirm?.message}>
          {(p) => <PasswordInput {...p} autoComplete="new-password" {...register("confirm")} />}
        </Field>
        <FormError message={formError} />
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : "Change password"}
        </Button>
      </form>
    </SectionCard>
  );
}

/** A settings section with an anchor target (the in-page index on large screens links to it). */
function SettingsSection({ id, icon, title, children }: { id: string; icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-24 space-y-4">
      <h2 id={`${id}-heading`} className="flex items-center gap-2 font-heading text-lg font-bold tracking-tight text-foreground">
        <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-lg bg-surface-tint text-primary">
          {icon}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** The student's saved profile, read-only: education details lock when the profile is completed. */
function StudentProfileDetails() {
  const profile = useApiQuery<StudentProfile>(["student", "profile"], "/student/profile");
  const options = useApiQuery<OnboardingOptions>(["reference", "onboarding-options"], "/reference/onboarding-options", undefined, {
    staleTime: 5 * 60_000,
  });
  return (
    <QueryView query={profile} loading={<LoadingSkeleton rows={3} />}>
      {(p) => {
        const o = options.data;
        const qualification = o?.qualifications.find((q) => q.code === p.qualification)?.label ?? p.qualification;
        const sector = o?.sectors.find((x) => x.code === p.preferred_sector)?.label ?? p.preferred_sector;
        const interests = p.career_interests.map((c) => o?.career_interests.find((x) => x.code === c)?.label ?? c);
        const completed = Boolean(p.onboarding_completed_at);
        return (
          <SectionCard
            title="Your profile"
            description={
              completed
                ? "Education details are locked once your profile is complete. Contact the Technetics team if something needs correcting."
                : "Your profile isn't complete yet. Finish it to unlock Phase 1 · Core Skills."
            }
            actions={
              completed ? null : (
                <Button asChild>
                  <Link href="/student/onboarding">
                    <Pencil aria-hidden="true" /> Complete profile
                  </Link>
                </Button>
              )
            }
          >
            <DetailList
              items={[
                { label: "College", value: p.institution_name_other || p.institution?.name || "—" },
                { label: "Year of graduation", value: p.passing_year ?? "—" },
                { label: "Qualification", value: qualification || "—" },
                { label: "Specialization", value: p.specialization || "—" },
                { label: "Preferred sector", value: sector || "—" },
                { label: "Career interests", value: interests.length ? interests.join(", ") : "—" },
                { label: "Mobile", value: p.mobile || "—" },
              ]}
            />
          </SectionCard>
        );
      }}
    </QueryView>
  );
}

function SignOutCard() {
  const { signOut, pending } = useSignOut();
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-danger/20 bg-white p-5 shadow-card sm:flex-row sm:items-center sm:p-6">
      <span aria-hidden="true" className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-danger-bg text-danger sm:flex">
        <LogOut className="size-5" />
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <h3 className="text-base font-semibold text-foreground">Sign out of this device</h3>
        <p className="text-sm text-muted-foreground">End this session. Your profile and progress stay saved, and you can sign in again at any time.</p>
      </div>
      <ConfirmDialog
        trigger={
          <Button variant="outline" className="shrink-0 border-danger/30 text-danger hover:bg-danger-bg hover:text-danger">
            <LogOut aria-hidden="true" /> Sign out
          </Button>
        }
        title="Sign out of Technetics?"
        description={<p>You&apos;ll be signed out on this device. Your profile and progress stay saved.</p>}
        confirmLabel="Sign out"
        destructive
        pending={pending}
        onConfirm={signOut}
      />
    </section>
  );
}

export function AccountSettings() {
  const me = useMe();
  const isStudent = me.data?.role === "student";
  const sections = [
    ...(isStudent ? [{ id: "profile", label: "Profile" }] : []),
    { id: "account", label: "Account" },
    { id: "security", label: "Password & security" },
    { id: "sign-out", label: "Sign out" },
  ];
  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description={isStudent ? "Your profile, account, password and signed-in devices." : "Your account, password and signed-in devices."}
      />
      <div className="grid gap-8 lg:grid-cols-[12rem_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="hidden lg:block">
          <ul className="sticky top-24 space-y-0.5">
            {sections.map((s) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="block rounded-lg px-3 py-2 text-sm font-medium text-foreground/70 transition-colors hover:bg-white hover:text-primary focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:outline-none"
                >
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 space-y-10">
          {isStudent ? (
            <SettingsSection id="profile" icon={<GraduationCap className="size-4" />} title="Profile">
              <StudentProfileDetails />
            </SettingsSection>
          ) : null}
          <SettingsSection id="account" icon={<UserRound className="size-4" />} title="Account">
            {me.data ? (
              <SectionCard>
                <DetailList
                  items={[
                    { label: "Name", value: me.data.full_name },
                    { label: "Email", value: me.data.email },
                    { label: "Role", value: humanize(me.data.role) },
                    { label: "Status", value: humanize(me.data.status) },
                  ]}
                />
              </SectionCard>
            ) : (
              <LoadingSkeleton rows={2} />
            )}
          </SettingsSection>
          <SettingsSection id="security" icon={<KeyRound className="size-4" />} title="Password & security">
            <ChangePassword />
            <Sessions />
          </SettingsSection>
          <div id="sign-out" className="scroll-mt-24">
            <SignOutCard />
          </div>
        </div>
      </div>
    </div>
  );
}
