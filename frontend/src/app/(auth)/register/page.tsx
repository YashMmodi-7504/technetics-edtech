"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AuthCard, SuccessPanel } from "@/components/auth/auth-card";
import { ConsentFields, GuardianFields, PASSWORD_HINT, authEmailSchema, consentsSchema, guardianSchema, isUnder18, passwordSchema, PasswordInput } from "@/components/auth/fields";
import { Field, FormError } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/api/client";
import { resumeNotifications } from "@/lib/api/notifications";
import type { MeOut, MessageOut, RegisterIn } from "@/lib/api/types";
import { applyApiFieldErrors } from "@/lib/forms";
import { meQueryKey } from "@/lib/hooks/use-me";
import { homeForRole } from "@/lib/routes";

const schema = z
  .object({
    full_name: z.string().trim().min(2, "Enter your full name.").max(120),
    email: authEmailSchema,
    mobile: z
      .string()
      .trim()
      .regex(/^$|^\+?[0-9 -]{8,16}$/, "Enter a valid mobile number, for example +91 98765 43210."),
    date_of_birth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter your date of birth."),
    password: passwordSchema,
    confirm_password: z.string(),
    // Guardian fields are only shown (and validated, in superRefine) for under-18s. Their empty
    // defaults must not fail validation for adults, or the form silently never submits.
    guardian: z.object({ name: z.string(), email: z.string(), relationship: z.string() }).partial().optional(),
    consents: consentsSchema,
  })
  .superRefine((v, ctx) => {
    if (v.password !== v.confirm_password) {
      ctx.addIssue({ code: "custom", path: ["confirm_password"], message: "The passwords don't match." });
    }
    if (isUnder18(v.date_of_birth)) {
      const result = guardianSchema.safeParse(v.guardian ?? {});
      if (!result.success) {
        for (const issue of result.error.issues) {
          ctx.addIssue({ code: "custom", path: ["guardian", ...issue.path.map(String)], message: issue.message });
        }
      }
    }
  });
type Values = z.infer<typeof schema>;

const FIELDS = [
  "full_name",
  "email",
  "mobile",
  "date_of_birth",
  "password",
  "guardian.name",
  "guardian.email",
  "guardian.relationship",
  "consents.terms",
  "consents.privacy",
  "consents.ai_processing",
] as const;

export default function RegisterPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  // Shown only if signing in straight after registering does not work.
  const [done, setDone] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    control,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      full_name: "",
      email: "",
      mobile: "",
      date_of_birth: "",
      password: "",
      confirm_password: "",
      guardian: { name: "", email: "", relationship: "" },
      consents: { terms: false, privacy: false, ai_processing: false },
    },
  });
  const dob = useWatch({ control, name: "date_of_birth" });
  const minor = isUnder18(dob);

  async function onSubmit(values: Values) {
    setFormError(null);
    const body: RegisterIn = {
      email: values.email.trim(),
      password: values.password,
      full_name: values.full_name.trim(),
      date_of_birth: values.date_of_birth,
      consents: { terms: true, privacy: true, ai_processing: values.consents.ai_processing },
    };
    if (values.mobile.trim()) body.mobile = values.mobile.trim();
    if (minor && values.guardian) {
      body.guardian = {
        name: values.guardian.name?.trim() ?? "",
        email: values.guardian.email?.trim() ?? "",
        relationship: values.guardian.relationship?.trim() ?? "",
      };
    }
    let message: string;
    try {
      const res = await api.post<MessageOut>("/auth/register", body, { skipRefresh: true });
      message = res?.message ?? "Registration received. Sign in with your email address and password.";
    } catch (error) {
      // Under-16 and other eligibility rules come back as 422 with a neutral `detail` (e.g. age_ineligible).
      applyApiFieldErrors(error, setError, FIELDS);
      setFormError(errorMessage(error));
      return;
    }
    // No email verification: sign in straight away and continue to onboarding. The register
    // response is the same whether or not the email was already in use (no account enumeration),
    // so if this sign-in fails the student is simply asked to sign in.
    try {
      const me = await api.post<MeOut>("/auth/login", { email: body.email, password: body.password }, { skipRefresh: true });
      queryClient.clear();
      resumeNotifications(); // new session: the bell may poll again
      queryClient.setQueryData(meQueryKey, me);
      router.replace(homeForRole(me.role));
    } catch {
      setDone(message);
    }
  }

  if (done) {
    return (
      <AuthCard title="Registration received">
        <div className="space-y-4">
          <SuccessPanel title="Registration received">{done}</SuccessPanel>
          <p className="text-sm text-muted-foreground">
            If this email address already has an account, sign in with its existing password or reset it.
          </p>
          <Link href="/login" className="block text-sm font-medium text-primary underline">
            Go to sign in
          </Link>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      wide
      title="Create your student account"
      description="Join Technetics EdTech, the career-readiness programme by Technetics IT Services."
      footer={
        <>
          Already registered?{" "}
          <Link href="/login" className="font-medium text-primary underline">
            Sign in
          </Link>
        </>
      }
    >
      <form
        onSubmit={handleSubmit(onSubmit, () => setFormError("Please check the highlighted fields."))}
        className="space-y-5"
        noValidate
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="full_name" label="Full name" required error={errors.full_name?.message} className="sm:col-span-2">
            {(p) => <Input {...p} autoComplete="name" {...register("full_name")} />}
          </Field>
          <Field id="email" label="Email" required error={errors.email?.message}>
            {(p) => <Input {...p} type="email" autoComplete="email" {...register("email")} />}
          </Field>
          <Field id="mobile" label="Mobile" hint="Optional" error={errors.mobile?.message}>
            {(p) => <Input {...p} type="tel" autoComplete="tel" placeholder="+91" {...register("mobile")} />}
          </Field>
          <Field
            id="date_of_birth"
            label="Date of birth"
            required
            hint="Used to check eligibility and whether guardian consent is needed."
            error={errors.date_of_birth?.message}
          >
            {(p) => <Input {...p} type="date" autoComplete="bday" {...register("date_of_birth")} />}
          </Field>
          <div className="hidden sm:block" />
          <Field id="password" label="Password" required hint={PASSWORD_HINT} error={errors.password?.message}>
            {(p) => <PasswordInput {...p} autoComplete="new-password" {...register("password")} />}
          </Field>
          <Field id="confirm_password" label="Confirm password" required error={errors.confirm_password?.message}>
            {(p) => <PasswordInput {...p} autoComplete="new-password" {...register("confirm_password")} />}
          </Field>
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
          {isSubmitting ? "Creating account…" : "Create account"}
        </Button>
      </form>
    </AuthCard>
  );
}
