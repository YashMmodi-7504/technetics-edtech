"use client";

import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AuthCard, SuccessPanel } from "@/components/auth/auth-card";
import { authEmailSchema } from "@/components/auth/fields";
import { Field, FormError } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/api/client";

const schema = z.object({ email: authEmailSchema });
type Values = z.infer<typeof schema>;

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: "" } });

  async function onSubmit(values: Values) {
    setFormError(null);
    try {
      await api.post("/auth/forgot-password", { email: values.email.trim() }, { skipRefresh: true });
      setSent(true);
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  return (
    <AuthCard
      title="Reset your password"
      description="Enter your account email and we'll send you a reset link."
      footer={
        <Link href="/login" className="inline-flex min-h-6 items-center font-medium text-primary underline">
          Back to sign in
        </Link>
      }
    >
      {sent ? (
        <SuccessPanel title="Check your email">
          If an account exists for that address, we&apos;ve sent a link to reset your password. The link expires soon, so use
          it promptly.
        </SuccessPanel>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <Field id="email" label="Email" error={errors.email?.message}>
            {(p) => <Input {...p} type="email" autoComplete="email" {...register("email")} />}
          </Field>
          <FormError message={formError} />
          <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? "Sending…" : "Send reset link"}
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
