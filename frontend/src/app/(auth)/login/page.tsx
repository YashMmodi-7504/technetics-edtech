"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { AuthCard } from "@/components/auth/auth-card";
import { PasswordInput, authEmailSchema } from "@/components/auth/fields";
import { Field, FormError } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/api/client";
import { resumeNotifications } from "@/lib/api/notifications";
import type { MeOut } from "@/lib/api/types";
import { applyApiFieldErrors } from "@/lib/forms";
import { meQueryKey } from "@/lib/hooks/use-me";
import { homeForRole, portalForRole, safeNextPath } from "@/lib/routes";

const schema = z.object({
  email: authEmailSchema,
  password: z.string().min(1, "Enter your password."),
});
type Values = z.infer<typeof schema>;

export default function LoginPage() {
  const router = useRouter();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: "", password: "" } });

  async function onSubmit(values: Values) {
    setFormError(null);
    try {
      const me = await api.post<MeOut>("/auth/login", values, { skipRefresh: true });
      queryClient.clear();
      resumeNotifications(); // new session: the bell may poll again
      queryClient.setQueryData(meQueryKey, me);
      const next = safeNextPath(params.get("next"));
      // Only honour `next` inside the user's own portal.
      const target = next && next.startsWith(`/${portalForRole(me.role)}/`) ? next : homeForRole(me.role);
      router.replace(target);
    } catch (error) {
      applyApiFieldErrors(error, setError, ["email", "password"]);
      setFormError(errorMessage(error));
    }
  }

  return (
    <AuthCard
      title="Sign in"
      description="Welcome back to Technetics EdTech."
      footer={
        <>
          New student?{" "}
          <Link href="/register" className="inline-flex min-h-6 items-center font-medium text-primary underline">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <Field id="email" label="Email" error={errors.email?.message}>
          {(p) => <Input {...p} type="email" autoComplete="email" {...register("email")} />}
        </Field>
        <Field id="password" label="Password" error={errors.password?.message}>
          {(p) => <PasswordInput {...p} autoComplete="current-password" {...register("password")} />}
        </Field>
        <div className="flex justify-end">
          <Link href="/forgot-password" className="inline-flex min-h-6 items-center text-sm text-primary underline">
            Forgot password?
          </Link>
        </div>
        <FormError message={formError} />
        <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </AuthCard>
  );
}
