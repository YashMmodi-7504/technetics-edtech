"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AuthCard, SuccessPanel } from "@/components/auth/auth-card";
import { PasswordInput, passwordSchema } from "@/components/auth/fields";
import { Field, FormError } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api/client";
import { applyApiFieldErrors } from "@/lib/forms";

const schema = z
  .object({ new_password: passwordSchema, confirm: z.string() })
  .refine((v) => v.new_password === v.confirm, { path: ["confirm"], message: "The passwords don't match." });
type Values = z.infer<typeof schema>;

export default function ResetPasswordPage() {
  const token = useSearchParams().get("token");
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { new_password: "", confirm: "" } });

  async function onSubmit(values: Values) {
    setFormError(null);
    try {
      await api.post("/auth/reset-password", { token, new_password: values.new_password }, { skipRefresh: true });
      setDone(true);
    } catch (error) {
      applyApiFieldErrors(error, setError, ["new_password"]);
      setFormError(errorMessage(error));
    }
  }

  return (
    <AuthCard title="Choose a new password">
      {!token ? (
        <div className="space-y-3">
          <FormError message="This reset link is missing its token." />
          <Link href="/forgot-password" className="text-sm font-medium text-primary underline">
            Request a new link
          </Link>
        </div>
      ) : done ? (
        <div className="space-y-4">
          <SuccessPanel title="Password updated">
            Your password has been changed and you&apos;ve been signed out of other devices.
          </SuccessPanel>
          <Link href="/login" className="block text-sm font-medium text-primary underline">
            Sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <Field id="new_password" label="New password" hint="At least 10 characters." error={errors.new_password?.message}>
            {(p) => <PasswordInput {...p} autoComplete="new-password" {...register("new_password")} />}
          </Field>
          <Field id="confirm" label="Confirm new password" error={errors.confirm?.message}>
            {(p) => <PasswordInput {...p} autoComplete="new-password" {...register("confirm")} />}
          </Field>
          <FormError message={formError} />
          {formError ? (
            <Link href="/forgot-password" className="block text-sm text-primary underline">
              Request a new reset link
            </Link>
          ) : null}
          <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? "Saving…" : "Update password"}
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
