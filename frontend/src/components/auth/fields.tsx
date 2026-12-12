"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import type { FieldError, UseFormRegisterReturn } from "react-hook-form";
import { z } from "zod";
import { Input } from "@/components/ui/input";
import { Field, FieldMessage } from "@/components/shared/form";
import { ageOn } from "@/lib/format";

/**
 * LOCAL DEVELOPMENT ONLY: on the dev server (`next dev`) the sign-up/sign-in forms accept any
 * something@something address and any non-empty password, matching the API's DEV_RELAXED_AUTH
 * switch. Production builds always use the full rules; the API stays the authority either way.
 */
export const RELAXED_AUTH = process.env.NODE_ENV === "development";

const RELAXED_EMAIL = /^[^@\s]+@[^@\s]+$/;

/** Student sign-up / sign-in email. */
export const authEmailSchema = RELAXED_AUTH
  ? z.string().trim().regex(RELAXED_EMAIL, "Enter an email address (anything@anything is fine locally).")
  : z.email("Enter a valid email address.");

/** Quick client-side email check for forms that are not built with zod. */
export function looksLikeEmail(value: string): boolean {
  return (RELAXED_AUTH ? RELAXED_EMAIL : /^\S+@\S+\.\S+$/).test(value.trim());
}

export const passwordSchema = RELAXED_AUTH
  ? z.string().min(1, "Enter a password.").max(128, "Use 128 characters or fewer.")
  : z.string().min(10, "Use at least 10 characters.").max(128, "Use 128 characters or fewer.");

export const PASSWORD_HINT = RELAXED_AUTH ? "Any password works in local development." : "At least 10 characters.";

export const guardianSchema = z.object({
  name: z.string().trim().min(2, "Enter the guardian's full name."),
  email: z.email("Enter a valid email address."),
  relationship: z.string().trim().min(2, "Enter the relationship, for example Mother or Father."),
});

export const consentsSchema = z.object({
  terms: z.boolean().refine((v) => v, "You must accept the terms of use."),
  privacy: z.boolean().refine((v) => v, "You must accept the privacy notice."),
  ai_processing: z.boolean(),
});

/** True when the DOB is valid and the person is under 18 today. */
export function isUnder18(dob: string | undefined): boolean {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return false;
  const age = ageOn(dob, new Date());
  return age !== null && age < 18;
}

export function PasswordInput({
  id,
  autoComplete,
  ...props
}: React.ComponentProps<typeof Input> & { id: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input id={id} type={visible ? "text" : "password"} autoComplete={autoComplete} className="pr-10" {...props} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        aria-controls={id}
      >
        {visible ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
      </button>
    </div>
  );
}

type Msg = { message?: string } | FieldError | undefined;

export function GuardianFields({
  fields,
  errors,
}: {
  fields: { name: UseFormRegisterReturn; email: UseFormRegisterReturn; relationship: UseFormRegisterReturn };
  errors?: { name?: Msg; email?: Msg; relationship?: Msg };
}) {
  return (
    <fieldset className="space-y-4 rounded-xl border border-primary/30 bg-surface-tint p-4">
      <legend className="px-1 text-sm font-semibold">Parent or guardian</legend>
      <p className="text-sm text-muted-foreground">
        You&apos;re under 18, so a parent or lawful guardian must give consent before your account becomes active. We&apos;ll
        email them a consent link when you create your account.
      </p>
      <Field id="guardian-name" label="Guardian's full name" required error={errors?.name?.message}>
        {(p) => <Input {...p} autoComplete="off" {...fields.name} />}
      </Field>
      <Field id="guardian-email" label="Guardian's email" required error={errors?.email?.message}>
        {(p) => <Input {...p} type="email" autoComplete="off" {...fields.email} />}
      </Field>
      <Field id="guardian-relationship" label="Relationship to you" required error={errors?.relationship?.message}>
        {(p) => <Input {...p} placeholder="Mother, Father, Legal guardian…" {...fields.relationship} />}
      </Field>
    </fieldset>
  );
}

/** Native checkbox bound through react-hook-form's register (value is a boolean). */
export function RegisteredCheckbox({
  id,
  field,
  label,
  error,
}: {
  id: string;
  field: UseFormRegisterReturn;
  label: React.ReactNode;
  error?: string;
}) {
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="space-y-1">
      <div className="flex items-start gap-2.5">
        <input
          id={id}
          type="checkbox"
          aria-invalid={Boolean(error)}
          aria-describedby={errorId}
          className="mt-1 size-4 shrink-0 rounded border-input accent-[var(--primary)]"
          {...field}
        />
        <label htmlFor={id} className="min-h-6 flex-1 py-0.5 text-sm leading-snug">
          {label}
        </label>
      </div>
      <FieldMessage id={errorId} message={error} />
    </div>
  );
}

export function ConsentFields({
  fields,
  errors,
}: {
  fields: { terms: UseFormRegisterReturn; privacy: UseFormRegisterReturn; ai_processing: UseFormRegisterReturn };
  errors?: { terms?: Msg; privacy?: Msg };
}) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-1 text-sm font-semibold">Consents</legend>
      <RegisteredCheckbox
        id="consent-terms"
        field={fields.terms}
        error={errors?.terms?.message}
        label="I accept the Technetics terms of use. (required)"
      />
      <RegisteredCheckbox
        id="consent-privacy"
        field={fields.privacy}
        error={errors?.privacy?.message}
        label="I have read the privacy notice and agree to my data being processed for this programme. (required)"
      />
      <RegisteredCheckbox
        id="consent-ai"
        field={fields.ai_processing}
        label="I agree to AI processing of my profile to generate career guidance. (optional — without it, you get rule-based matching, clearly labelled)"
      />
    </fieldset>
  );
}
