"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Field, FormError, NativeSelect } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/api/client";
import { useApiQuery } from "@/lib/api/hooks";
import type { OnboardingOptions, RoleAdmin, RoleIn } from "@/lib/api/types";
import { applyApiFieldErrors } from "@/lib/forms";

const schema = z.object({
  title: z.string().trim().min(2, "Enter a title."),
  sector: z.string().trim().min(1, "Choose a sector."),
  summary: z.string().trim().min(10, "Write a one-line summary (at least 10 characters)."),
  description: z.string().trim().min(20, "Write a description (at least 20 characters)."),
  eligibility_text: z.string().trim().min(5, "Describe who is eligible."),
  qualifications: z.array(z.string()),
  specializations: z.string(),
  industries: z.string(),
  growth_path: z.string().trim(),
});
type Values = z.infer<typeof schema>;

const splitList = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * Create (full `RoleIn`) or edit (PATCH with only the changed fields). RoleAdmin in
 * contract r1 does not return `eligibility_criteria`, so on edit those inputs start
 * empty and are only sent when changed.
 */
export function RoleForm({
  role,
  onSubmit,
  submitLabel,
}: {
  role?: RoleAdmin;
  onSubmit: (body: Partial<RoleIn>) => Promise<unknown>;
  submitLabel: string;
}) {
  const options = useApiQuery<OnboardingOptions>(["reference", "onboarding-options"], "/reference/onboarding-options", undefined, {
    staleTime: 5 * 60_000,
  });
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: role?.title ?? "",
      sector: role?.sector ?? "",
      summary: role?.summary ?? "",
      description: role?.description ?? "",
      eligibility_text: role?.eligibility_text ?? "",
      qualifications: [],
      specializations: "",
      industries: role?.industries.join(", ") ?? "",
      growth_path: role?.growth_path ?? "",
    },
  });

  async function submit(v: Values) {
    setFormError(null);
    const full: RoleIn = {
      title: v.title,
      sector: v.sector,
      summary: v.summary,
      description: v.description,
      eligibility_text: v.eligibility_text,
      eligibility_criteria: { qualifications: v.qualifications, specializations: splitList(v.specializations) },
      industries: splitList(v.industries),
      ...(v.growth_path ? { growth_path: v.growth_path } : {}),
    };
    let body: Partial<RoleIn> = full;
    if (role) {
      body = {};
      if (dirtyFields.title) body.title = full.title;
      if (dirtyFields.sector) body.sector = full.sector;
      if (dirtyFields.summary) body.summary = full.summary;
      if (dirtyFields.description) body.description = full.description;
      if (dirtyFields.eligibility_text) body.eligibility_text = full.eligibility_text;
      if (dirtyFields.qualifications || dirtyFields.specializations) body.eligibility_criteria = full.eligibility_criteria;
      if (dirtyFields.industries) body.industries = full.industries;
      if (dirtyFields.growth_path) body.growth_path = v.growth_path;
      if (Object.keys(body).length === 0) {
        setFormError("No changes to save.");
        return;
      }
    }
    try {
      await onSubmit(body);
      if (role) reset(v);
    } catch (error) {
      applyApiFieldErrors(error, setError, ["title", "sector", "summary", "description", "eligibility_text", "industries", "growth_path"]);
      setFormError(errorMessage(error));
    }
  }

  const sectors = options.data?.sectors ?? [];
  const sectorKnown = sectors.some((s) => s.code === role?.sector);

  return (
    <form onSubmit={handleSubmit(submit)} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="role-title" label="Title" required error={errors.title?.message}>
          {(p) => <Input {...p} {...register("title")} />}
        </Field>
        <Field id="role-sector" label="Sector" required error={errors.sector?.message}>
          {(p) =>
            sectors.length ? (
              <NativeSelect {...p} {...register("sector")}>
                <option value="">Select…</option>
                {role?.sector && !sectorKnown ? <option value={role.sector}>{role.sector}</option> : null}
                {sectors.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.label}
                  </option>
                ))}
              </NativeSelect>
            ) : (
              <Input {...p} {...register("sector")} />
            )
          }
        </Field>
      </div>
      <Field id="role-summary" label="Summary" required error={errors.summary?.message}>
        {(p) => <Input {...p} {...register("summary")} />}
      </Field>
      <Field id="role-description" label="Description" required error={errors.description?.message}>
        {(p) => <Textarea {...p} rows={6} {...register("description")} />}
      </Field>
      <Field id="role-eligibility" label="Eligibility (shown to students)" required error={errors.eligibility_text?.message}>
        {(p) => <Textarea {...p} rows={3} {...register("eligibility_text")} />}
      </Field>
      <fieldset className="space-y-2 rounded-lg border p-3">
        <legend className="px-1 text-sm font-medium">Eligibility rules</legend>
        {role ? <p className="text-xs text-muted-foreground">Current rules aren&apos;t returned by the API; set them here only to replace them.</p> : null}
        <div className="grid gap-2 sm:grid-cols-2">
          {(options.data?.qualifications ?? []).map((q) => (
            <label key={q.code} className="flex min-h-9 items-center gap-2 text-sm">
              <input type="checkbox" value={q.code} className="size-4 accent-[var(--primary)]" {...register("qualifications")} />
              {q.label}
            </label>
          ))}
        </div>
        <Field id="role-specializations" label="Eligible specializations" hint="Comma-separated. Leave empty for any.">
          {(p) => <Input {...p} {...register("specializations")} />}
        </Field>
      </fieldset>
      <Field id="role-industries" label="Industries" hint="Comma-separated." error={errors.industries?.message}>
        {(p) => <Input {...p} {...register("industries")} />}
      </Field>
      <Field id="role-growth" label="Growth path" hint="Optional" error={errors.growth_path?.message}>
        {(p) => <Textarea {...p} rows={2} {...register("growth_path")} />}
      </Field>
      <FormError message={formError} />
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? "Saving…" : submitLabel}
      </Button>
    </form>
  );
}
