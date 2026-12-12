"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { AuthCard } from "@/components/auth/auth-card";
import { ConsentFields, GuardianFields, PasswordInput, consentsSchema, guardianSchema, isUnder18, passwordSchema } from "@/components/auth/fields";
import { DetailList } from "@/components/shared/page-header";
import { Field, FormError } from "@/components/shared/form";
import { ErrorState, LoadingSkeleton } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/api/client";
import { resumeNotifications } from "@/lib/api/notifications";
import type { AcceptInvitationIn, InvitationOut, MeOut } from "@/lib/api/types";
import { applyApiFieldErrors } from "@/lib/forms";
import { humanize } from "@/lib/format";
import { meQueryKey } from "@/lib/hooks/use-me";
import { homeForRole } from "@/lib/routes";

function makeSchema(requiresDob: boolean) {
  return z
    .object({
      password: passwordSchema,
      confirm_password: z.string(),
      date_of_birth: z.string(),
      guardian: guardianSchema.partial().optional(),
      consents: consentsSchema,
    })
    .superRefine((v, ctx) => {
      if (v.password !== v.confirm_password) {
        ctx.addIssue({ code: "custom", path: ["confirm_password"], message: "The passwords don't match." });
      }
      if (requiresDob && !/^\d{4}-\d{2}-\d{2}$/.test(v.date_of_birth)) {
        ctx.addIssue({ code: "custom", path: ["date_of_birth"], message: "Enter your date of birth." });
      }
      if (requiresDob && isUnder18(v.date_of_birth)) {
        const r = guardianSchema.safeParse(v.guardian ?? {});
        if (!r.success) {
          for (const issue of r.error.issues) {
            ctx.addIssue({ code: "custom", path: ["guardian", ...issue.path.map(String)], message: issue.message });
          }
        }
      }
    });
}
type Values = z.infer<ReturnType<typeof makeSchema>>;

function InvitationForm({ token, invitation }: { token: string; invitation: InvitationOut }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    control,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(makeSchema(invitation.requires_dob)),
    defaultValues: {
      password: "",
      confirm_password: "",
      date_of_birth: "",
      guardian: { name: "", email: "", relationship: "" },
      consents: { terms: false, privacy: false, ai_processing: false },
    },
  });
  const dob = useWatch({ control, name: "date_of_birth" });
  const minor = invitation.requires_dob && isUnder18(dob);

  async function onSubmit(values: Values) {
    setFormError(null);
    const body: AcceptInvitationIn = {
      token,
      password: values.password,
      consents: { terms: true, privacy: true, ai_processing: values.consents.ai_processing },
    };
    if (invitation.requires_dob) body.date_of_birth = values.date_of_birth;
    if (minor && values.guardian) {
      body.guardian = {
        name: values.guardian.name?.trim() ?? "",
        email: values.guardian.email?.trim() ?? "",
        relationship: values.guardian.relationship?.trim() ?? "",
      };
    }
    try {
      const me = await api.post<MeOut>("/auth/accept-invitation", body, { skipRefresh: true });
      queryClient.clear();
      resumeNotifications(); // new session: the bell may poll again
      queryClient.setQueryData(meQueryKey, me);
      router.replace(homeForRole(me.role));
    } catch (error) {
      applyApiFieldErrors(error, setError, [
        "password",
        "date_of_birth",
        "guardian.name",
        "guardian.email",
        "guardian.relationship",
        "consents.terms",
        "consents.privacy",
      ]);
      setFormError(errorMessage(error));
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
      <div className="rounded-xl bg-surface-subtle p-4">
        <DetailList
          items={[
            { label: "Name", value: invitation.full_name },
            { label: "Email", value: invitation.email },
            { label: "Role", value: humanize(invitation.role) },
          ]}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="password" label="Password" required hint="At least 10 characters." error={errors.password?.message}>
          {(p) => <PasswordInput {...p} autoComplete="new-password" {...register("password")} />}
        </Field>
        <Field id="confirm_password" label="Confirm password" required error={errors.confirm_password?.message}>
          {(p) => <PasswordInput {...p} autoComplete="new-password" {...register("confirm_password")} />}
        </Field>
        {invitation.requires_dob ? (
          <Field id="date_of_birth" label="Date of birth" required error={errors.date_of_birth?.message}>
            {(p) => <Input {...p} type="date" autoComplete="bday" {...register("date_of_birth")} />}
          </Field>
        ) : null}
      </div>
      {minor ? <GuardianFields
            fields={{ name: register("guardian.name"), email: register("guardian.email"), relationship: register("guardian.relationship") }}
            errors={errors.guardian}
          /> : null}
      <ConsentFields
          fields={{ terms: register("consents.terms"), privacy: register("consents.privacy"), ai_processing: register("consents.ai_processing") }}
          errors={errors.consents}
        />
      <FormError message={formError} />
      <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? "Setting up…" : "Accept invitation"}
      </Button>
    </form>
  );
}

export function AcceptInvitation() {
  const token = useSearchParams().get("token");
  const invitation = useQuery({
    queryKey: ["invitation", token],
    queryFn: ({ signal }) =>
      api.get<InvitationOut>(`/auth/invitations/${encodeURIComponent(token ?? "")}`, undefined, { signal, skipRefresh: true }),
    enabled: Boolean(token),
  });

  return (
    <AuthCard wide title="Accept your invitation" description="Set a password to activate your Technetics account.">
      {!token ? (
        <FormError message="This invitation link is missing its token." />
      ) : invitation.isPending ? (
        <LoadingSkeleton variant="detail" />
      ) : invitation.error ? (
        <div className="space-y-3">
          <ErrorState error={invitation.error} title="This invitation can't be used" />
          <p className="text-sm text-muted-foreground">
            Invitation links expire. Ask your Technetics administrator to send a new one, or{" "}
            <Link href="/login" className="text-primary underline">
              sign in
            </Link>{" "}
            if you&apos;ve already accepted it.
          </p>
        </div>
      ) : (
        <InvitationForm token={token} invitation={invitation.data} />
      )}
    </AuthCard>
  );
}

/** `/accept-invite?token=` → `/accept-invitation?token=` */
export function AcceptInviteAlias() {
  const router = useRouter();
  const params = useSearchParams();
  useEffect(() => {
    router.replace(`/accept-invitation?${params.toString()}`);
  }, [router, params]);
  return <LoadingSkeleton variant="detail" />;
}
