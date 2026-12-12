"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { Check, CheckCircle2, CloudOff, Loader2, Search } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, FormError, NativeSelect } from "@/components/shared/form";
import { DetailList } from "@/components/shared/page-header";
import { ErrorState, LoadingSkeleton } from "@/components/shared/states";
import { api, errorMessage, isApiError } from "@/lib/api/client";
import { useApiQuery } from "@/lib/api/hooks";
import type { Institution, OnboardingOptions, StudentProfile, StudentProfilePatch } from "@/lib/api/types";
import { normaliseField } from "@/lib/forms";
import { meQueryKey } from "@/lib/hooks/use-me";

const STEPS = ["Education", "Career interests", "Preferences & review"] as const;

const STEP_OF_FIELD: Record<string, number> = {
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

interface Draft {
  institution: { id: string; name: string } | null;
  institution_name_other: string;
  useOtherInstitution: boolean;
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
    institution: p.institution,
    institution_name_other: p.institution_name_other ?? "",
    useOtherInstitution: !p.institution && Boolean(p.institution_name_other),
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

function InstitutionPicker({
  draft,
  onSelect,
  onOther,
  error,
}: {
  draft: Draft;
  onSelect: (inst: Institution | null) => void;
  onOther: (useOther: boolean, name?: string) => void;
  error?: string;
}) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const results = useQuery({
    queryKey: ["reference", "institutions", debounced],
    queryFn: ({ signal }) => api.get<{ items: Institution[] }>("/reference/institutions", { q: debounced }, { signal }),
    enabled: debounced.length >= 2,
  });

  if (draft.useOtherInstitution) {
    return (
      <div className="space-y-2">
        <Field id="institution_name_other" label="Institution name" required error={error}>
          {(p) => (
            <Input {...p} value={draft.institution_name_other} onChange={(e) => onOther(true, e.target.value)} autoComplete="organization" />
          )}
        </Field>
        <Button type="button" variant="link" className="h-auto p-0" onClick={() => onOther(false)}>
          Search the institution list instead
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {draft.institution ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border bg-surface-tint px-3 py-2 text-sm">
          <span className="flex items-center gap-2">
            <CheckCircle2 aria-hidden="true" className="size-4 text-success" /> {draft.institution.name}
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={() => onSelect(null)}>
            Change
          </Button>
        </div>
      ) : (
        <>
          <Field id="institution-search" label="Your college or institution" required error={error} hint="Type at least 2 letters to search.">
            {(p) => (
              <div className="relative">
                <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input {...p} className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
              </div>
            )}
          </Field>
          {debounced.length >= 2 ? (
            results.isPending ? (
              <LoadingSkeleton rows={2} />
            ) : results.error ? (
              <ErrorState error={results.error} onRetry={() => void results.refetch()} />
            ) : results.data.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">No institutions match “{debounced}”.</p>
            ) : (
              <ul className="max-h-60 divide-y overflow-y-auto rounded-lg border bg-white" aria-label="Matching institutions">
                {results.data.items.map((inst) => (
                  <li key={inst.id}>
                    <button
                      type="button"
                      onClick={() => onSelect(inst)}
                      className="flex w-full flex-col items-start px-3 py-2 text-left text-sm hover:bg-surface-tint"
                    >
                      <span className="font-medium">{inst.name}</span>
                      <span className="text-xs text-muted-foreground">{[inst.city, inst.state].filter(Boolean).join(", ")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : null}
          <Button type="button" variant="link" className="h-auto min-h-6 p-0" onClick={() => onOther(true, q)}>
            My institution isn&apos;t listed
          </Button>
        </>
      )}
    </div>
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
      toast.success("Profile complete — your application has been sent to Technetics.");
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
            <InstitutionPicker
              draft={draft}
              error={fieldErrors.institution_id || fieldErrors.institution_name_other}
              onSelect={(inst) =>
                change(
                  { institution: inst ? { id: inst.id, name: inst.name } : null, useOtherInstitution: false },
                  inst ? { institution_id: inst.id, institution_name_other: null } : { institution_id: null },
                )
              }
              onOther={(useOther, name) =>
                useOther
                  ? change(
                      { useOtherInstitution: true, institution: null, institution_name_other: name ?? draft.institution_name_other },
                      { institution_id: null, institution_name_other: (name ?? draft.institution_name_other) || null },
                    )
                  : change({ useOtherInstitution: false, institution_name_other: "" }, { institution_name_other: null })
              }
            />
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
                label="Year of passing (or expected)"
                required
                error={fieldErrors.passing_year}
              >
                {(p) => (
                  <Input
                    {...p}
                    inputMode="numeric"
                    maxLength={4}
                    value={draft.passing_year}
                    onChange={(e) => {
                      const v = e.target.value.replace(/\D/g, "").slice(0, 4);
                      setDraft((d) => ({ ...d, passing_year: v }));
                      if (v.length === 4) change({ passing_year: v }, { passing_year: Number(v) });
                    }}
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
                  { label: "Institution", value: draft.institution?.name || draft.institution_name_other || "—" },
                  { label: "Qualification", value: qualification?.label ?? (draft.qualification || "—") },
                  { label: "Specialization", value: draft.specialization || "—" },
                  { label: "Year of passing", value: draft.passing_year || "—" },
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
              {completing ? "Submitting…" : "Complete profile and apply"}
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
        <p className="mt-1 text-sm">Your application is with the admissions team. You&apos;ll see an update on your dashboard.</p>
      </div>
    );
  }
  return <Wizard profile={profile.data} options={options.data} />;
}
