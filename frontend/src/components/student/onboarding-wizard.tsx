"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import Link from "next/link";
import { Check, CloudOff, Loader2 } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, FormError, NativeSelect } from "@/components/shared/form";
import { DetailList } from "@/components/shared/page-header";
import { ErrorState, LoadingSkeleton } from "@/components/shared/states";
import { api, errorMessage, isApiError } from "@/lib/api/client";
import { useApiQuery } from "@/lib/api/hooks";
import { YearCombobox } from "@/components/shared/year-combobox";
import type { OnboardingOptions, StudentProfile, StudentProfilePatch } from "@/lib/api/types";
import { normaliseField } from "@/lib/forms";
import { meQueryKey } from "@/lib/hooks/use-me";

const STEPS = ["Education", "Career interests", "Preferences & review"] as const;

const STEP_OF_FIELD: Record<string, number> = {
  institution: 1,
  institution_id: 1,
  institution_name_other: 1,
  qualification: 1,
  specialization: 1,
  passing_year: 1,
  career_interests: 2,
  career_interests_note: 2,
  preferred_sector: 3,
  mobile: 3,
};

/** Same rule as the server: trim and collapse whitespace. */
const COLLEGE_NAME_MAX = 200;
function normaliseCollege(name: string): string {
  return name.replace(/\s+/g, " ").trim();
}

interface Draft {
  /** Typed freely; older profiles may still carry a name picked from the institution list. */
  college_name: string;
  qualification: string;
  specialization: string;
  passing_year: string;
  career_interests: string[];
  career_interests_note: string;
  preferred_sector: string;
  mobile: string;
}

function draftFrom(p: StudentProfile): Draft {
  return {
    college_name: p.institution_name_other ?? p.institution?.name ?? "",
    qualification: p.qualification ?? "",
    specialization: p.specialization ?? "",
    passing_year: p.passing_year ? String(p.passing_year) : "",
    career_interests: p.career_interests ?? [],
    career_interests_note: p.career_interests_note ?? "",
    preferred_sector: p.preferred_sector ?? "",
    mobile: p.mobile ?? "",
  };
}

type SaveState = { kind: "idle" } | { kind: "saving" } | { kind: "saved" } | { kind: "error"; message: string };

function SaveIndicator({ state }: { state: SaveState }) {
  return (
    <p role="status" aria-live="polite" className="flex items-center gap-1.5 text-xs text-muted-foreground">
      {state.kind === "saving" ? (
        <>
          <Loader2 aria-hidden="true" className="size-3.5 animate-spin" /> Saving…
        </>
      ) : state.kind === "saved" ? (
        <>
          <Check aria-hidden="true" className="size-3.5 text-success" /> All changes saved
        </>
      ) : state.kind === "error" ? (
        <span className="flex items-center gap-1.5 text-danger">
          <CloudOff aria-hidden="true" className="size-3.5" /> Not saved: {state.message}
        </span>
      ) : null}
    </p>
  );
}

function Wizard({ profile, options }: { profile: StudentProfile; options: OnboardingOptions }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const initialStep = Math.min(Math.max(profile.onboarding_step ?? 1, 1), STEPS.length);
  const [step, setStep] = useState(initialStep);
  const [draft, setDraft] = useState<Draft>(() => draftFrom(profile));
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [completeError, setCompleteError] = useState<string | null>(null);
  const [completing, setCompleting] = useState(false);
  const pending = useRef<StudentProfilePatch>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function flush(extra?: StudentProfilePatch): Promise<boolean> {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const body = { ...pending.current, ...extra };
    pending.current = {};
    if (Object.keys(body).length === 0) return true;
    setSave({ kind: "saving" });
    try {
      const updated = await api.patch<StudentProfile>("/student/profile", body);
      queryClient.setQueryData(["student", "profile"], updated);
      setSave({ kind: "saved" });
      setFieldErrors((errs) => {
        const next = { ...errs };
        for (const k of Object.keys(body)) delete next[k];
        return next;
      });
      return true;
    } catch (error) {
      // Keep the unsaved fields so the next change or step retries them.
      pending.current = { ...body, ...pending.current };
      if (isApiError(error) && error.errors.length) {
        setFieldErrors((errs) => {
          const next = { ...errs };
          for (const fe of error.errors) next[normaliseField(fe.field)] = fe.message;
          return next;
        });
      }
      setSave({ kind: "error", message: errorMessage(error) });
      return false;
    }
  }

  function change(patch: Partial<Draft>, apiPatch: StudentProfilePatch) {
    setDraft((d) => ({ ...d, ...patch }));
    Object.assign(pending.current, apiPatch);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 800);
  }

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const qualification = options.qualifications.find((q) => q.code === draft.qualification);

  async function goTo(next: number) {
    const ok = await flush({ onboarding_step: next });
    if (ok || next < step) setStep(next);
  }

  async function complete() {
    setCompleteError(null);
    setCompleting(true);
    const saved = await flush({ onboarding_step: STEPS.length });
    if (!saved) {
      setCompleting(false);
      return;
    }
    try {
      await api.post<StudentProfile>("/student/onboarding/complete");
      await queryClient.invalidateQueries({ queryKey: meQueryKey });
      await queryClient.invalidateQueries({ queryKey: ["student"] });
      toast.success("Profile completed — Phase 1 is now available.");
      router.push("/student/dashboard");
    } catch (error) {
      setCompleteError(errorMessage(error));
      if (isApiError(error) && error.errors.length) {
        const errs: Record<string, string> = {};
        for (const fe of error.errors) errs[normaliseField(fe.field)] = fe.message;
        setFieldErrors(errs);
        const firstStep = Math.min(...error.errors.map((fe) => STEP_OF_FIELD[normaliseField(fe.field)] ?? STEPS.length));
        setStep(firstStep);
      }
    } finally {
      setCompleting(false);
    }
  }

  const interestLabel = (code: string) => options.career_interests.find((c) => c.code === code)?.label ?? code;
  const sectorLabel = options.sectors.find((s) => s.code === draft.preferred_sector)?.label;

  return (
    <div className="space-y-6">
      <ol className="grid grid-cols-3 gap-2" aria-label="Onboarding steps">
        {STEPS.map((label, i) => {
          const n = i + 1;
          return (
            <li key={label} aria-current={n === step ? "step" : undefined} className="space-y-1.5">
              <div className={cn("h-1.5 rounded-full", n <= step ? "bg-primary" : "bg-primary-soft")} />
              <p className={cn("text-xs", n === step ? "font-semibold text-primary" : "text-muted-foreground")}>
                <span className="sr-only">Step {n}: </span>
                {label}
              </p>
            </li>
          );
        })}
      </ol>

      <div className="rounded-xl border bg-white p-4 shadow-card sm:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">
            Step {step} of {STEPS.length}: {STEPS[step - 1]}
          </h2>
          <SaveIndicator state={save} />
        </div>

        {step === 1 ? (
          <div className="space-y-5">
            <Field
              id="college_name"
              label="College name"
              required
              hint="Type the full name of your college or university, in India or abroad."
              error={fieldErrors.institution_name_other || fieldErrors.institution_id || fieldErrors.institution}
            >
              {(p) => (
                <Input
                  {...p}
                  value={draft.college_name}
                  maxLength={COLLEGE_NAME_MAX}
                  autoComplete="organization"
                  placeholder="e.g. St. Xavier's College, Mumbai"
                  onChange={(e) => {
                    const value = e.target.value;
                    const name = normaliseCollege(value);
                    if (name.length === 1) {
                      // Too short to save yet: drop any queued longer value so it can't overwrite this.
                      delete pending.current.institution_name_other;
                      setDraft((d) => ({ ...d, college_name: value }));
                      return;
                    }
                    change({ college_name: value }, name ? { institution_name_other: name } : { institution_name_other: null, institution_id: null });
                  }}
                  onBlur={() => setDraft((d) => ({ ...d, college_name: normaliseCollege(d.college_name) }))}
                />
              )}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="qualification" label="Highest qualification" required error={fieldErrors.qualification}>
                {(p) => (
                  <NativeSelect
                    {...p}
                    value={draft.qualification}
                    onChange={(e) => change({ qualification: e.target.value, specialization: "" }, { qualification: e.target.value || null, specialization: null })}
                  >
                    <option value="">Select…</option>
                    {options.qualifications.map((q) => (
                      <option key={q.code} value={q.code}>
                        {q.label}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </Field>
              <Field id="specialization" label="Specialization" required error={fieldErrors.specialization}>
                {(p) =>
                  qualification && qualification.specializations.length > 0 ? (
                    <NativeSelect
                      {...p}
                      value={draft.specialization}
                      onChange={(e) => change({ specialization: e.target.value }, { specialization: e.target.value || null })}
                    >
                      <option value="">Select…</option>
                      {qualification.specializations.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : (
                    <Input
                      {...p}
                      value={draft.specialization}
                      disabled={!draft.qualification}
                      onChange={(e) => change({ specialization: e.target.value }, { specialization: e.target.value || null })}
                    />
                  )
                }
              </Field>
              <Field
                id="passing_year"
                label="Year of graduation (or expected)"
                required
                hint={`Type to filter, e.g. "${options.graduation_years.max - 4}", or choose from the list.`}
                error={fieldErrors.passing_year}
              >
                {(p) => (
                  <YearCombobox
                    {...p}
                    min={options.graduation_years.min}
                    max={options.graduation_years.max}
                    value={draft.passing_year ? Number(draft.passing_year) : null}
                    onChange={(year) => change({ passing_year: String(year) }, { passing_year: year })}
                  />
                )}
              </Field>
            </div>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="space-y-5">
            <fieldset className="space-y-2" aria-describedby={fieldErrors.career_interests ? "interests-error" : undefined}>
              <legend className="mb-1 text-sm font-medium">Which areas interest you? Choose any.</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {options.career_interests.map((ci) => {
                  const checked = draft.career_interests.includes(ci.code);
                  return (
                    <label
                      key={ci.code}
                      className={cn(
                        "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm",
                        checked && "border-primary bg-surface-tint",
                      )}
                    >
                      <input
                        type="checkbox"
                        className="size-4 accent-[var(--primary)]"
                        checked={checked}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...draft.career_interests, ci.code]
                            : draft.career_interests.filter((c) => c !== ci.code);
                          change({ career_interests: next }, { career_interests: next });
                        }}
                      />
                      {ci.label}
                    </label>
                  );
                })}
              </div>
              {fieldErrors.career_interests ? (
                <p id="interests-error" className="text-xs text-danger">
                  {fieldErrors.career_interests}
                </p>
              ) : null}
            </fieldset>
            <Field id="career_interests_note" label="Anything else about your goals?" hint="Optional" error={fieldErrors.career_interests_note}>
              {(p) => (
                <Textarea
                  {...p}
                  rows={4}
                  value={draft.career_interests_note}
                  onChange={(e) => change({ career_interests_note: e.target.value }, { career_interests_note: e.target.value || null })}
                />
              )}
            </Field>
          </div>
        ) : null}

        {step === 3 ? (
          <div className="space-y-5">
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium">Preferred sector</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {options.sectors.map((s) => (
                  <label
                    key={s.code}
                    className={cn(
                      "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm",
                      draft.preferred_sector === s.code && "border-primary bg-surface-tint",
                    )}
                  >
                    <input
                      type="radio"
                      name="preferred_sector"
                      className="size-4 accent-[var(--primary)]"
                      checked={draft.preferred_sector === s.code}
                      onChange={() => change({ preferred_sector: s.code }, { preferred_sector: s.code })}
                    />
                    {s.label}
                  </label>
                ))}
              </div>
              {fieldErrors.preferred_sector ? <p className="text-xs text-danger">{fieldErrors.preferred_sector}</p> : null}
            </fieldset>
            <Field id="mobile" label="Mobile number" hint="Optional" error={fieldErrors.mobile}>
              {(p) => (
                <Input
                  {...p}
                  type="tel"
                  autoComplete="tel"
                  value={draft.mobile}
                  onChange={(e) => change({ mobile: e.target.value }, { mobile: e.target.value || null })}
                />
              )}
            </Field>
            <div className="rounded-xl bg-surface-subtle p-4">
              <h3 className="mb-3 text-sm font-semibold">Review</h3>
              <DetailList
                items={[
                  { label: "College", value: normaliseCollege(draft.college_name) || "—" },
                  { label: "Qualification", value: qualification?.label ?? (draft.qualification || "—") },
                  { label: "Specialization", value: draft.specialization || "—" },
                  { label: "Year of graduation", value: draft.passing_year || "—" },
                  { label: "Interests", value: draft.career_interests.map(interestLabel).join(", ") || "—" },
                  { label: "Preferred sector", value: sectorLabel ?? "—" },
                ]}
              />
            </div>
            <FormError message={completeError} />
          </div>
        ) : null}

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button type="button" variant="outline" size="lg" disabled={step === 1 || completing} onClick={() => void goTo(step - 1)}>
            Back
          </Button>
          {step < STEPS.length ? (
            <Button type="button" size="lg" disabled={save.kind === "saving"} onClick={() => void goTo(step + 1)}>
              Save and continue
            </Button>
          ) : (
            <Button type="button" size="lg" disabled={completing} onClick={() => void complete()}>
              {completing ? "Saving…" : "Complete profile and unlock Phase 1"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export function OnboardingWizard() {
  const profile = useApiQuery<StudentProfile>(["student", "profile"], "/student/profile", undefined, { staleTime: Infinity });
  const options = useApiQuery<OnboardingOptions>(["reference", "onboarding-options"], "/reference/onboarding-options", undefined, {
    staleTime: 5 * 60_000,
  });
  if (profile.isPending || options.isPending) return <LoadingSkeleton variant="detail" />;
  if (profile.error) return <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />;
  if (options.error) return <ErrorState error={options.error} onRetry={() => void options.refetch()} />;
  if (profile.data.onboarding_completed_at) {
    return (
      <div className="rounded-xl border border-success/30 bg-success-bg p-5">
        <p className="font-semibold text-success">Your profile is complete.</p>
        <p className="mt-1 text-sm">
          Your next step is on your{" "}
          <Link href="/student/dashboard" className="font-medium text-primary underline underline-offset-2">
            dashboard
          </Link>
          .
        </p>
      </div>
    );
  }
  return <Wizard profile={profile.data} options={options.data} />;
}
