"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { Laptop } from "lucide-react";
import { z } from "zod";
import { PasswordInput, passwordSchema } from "@/components/auth/fields";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Field, FormError } from "@/components/shared/form";
import { DetailList, PageHeader, SectionCard } from "@/components/shared/page-header";
import { LoadingSkeleton, QueryView } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api/client";
import { useApiQuery } from "@/lib/api/hooks";
import type { Items, SessionOut } from "@/lib/api/types";
import { formatDateTime, humanize } from "@/lib/format";
import { applyApiFieldErrors } from "@/lib/forms";
import { pauseNotifications, resumeNotifications } from "@/lib/api/notifications";
import { useMe } from "@/lib/hooks/use-me";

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
    <SectionCard title="Change password">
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

export function AccountSettings() {
  const me = useMe();
  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description="Your account, password and signed-in devices." />
      {me.data ? (
        <SectionCard title="Account">
          <DetailList
            items={[
              { label: "Name", value: me.data.full_name },
              { label: "Email", value: me.data.email },
              { label: "Role", value: humanize(me.data.role) },
              { label: "Status", value: humanize(me.data.status) },
            ]}
          />
        </SectionCard>
      ) : null}
      <ChangePassword />
      <Sessions />
    </div>
  );
}
