"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { AuthCard, SuccessPanel } from "@/components/auth/auth-card";
import { CheckboxField, Field, FormError } from "@/components/shared/form";
import { DetailList } from "@/components/shared/page-header";
import { ErrorState, LoadingSkeleton } from "@/components/shared/states";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/api/client";
import type { ConsentScope, GuardianConsentDecisionIn, GuardianConsentRequest } from "@/lib/api/types";
import { applyApiFieldErrors } from "@/lib/forms";
import { formatDateTime } from "@/lib/format";

const SCOPE_TEXT: Record<ConsentScope, { title: string; text: string }> = {
  platform: {
    title: "Use of the Technetics platform",
    text: "Your child can use the career programme: profile, career discovery, tasks, portfolio and communication exercises, reviewed by a Technetics mentor.",
  },
  ai_processing: {
    title: "AI processing of anonymised profile data",
    text: "Anonymised profile information may be processed by an AI service to suggest career roles and a learning roadmap. AI output is always labelled and reviewed by a mentor. Without this, rule-based matching is used.",
  },
  recordings: {
    title: "Video recordings",
    text: "Covers recorded practice interviews in Phase 4. If not given, your child receives an alternative written assessment.",
  },
};

const schema = z.object({
  guardian_name: z.string().trim().min(2, "Enter your full name."),
  relationship: z.string().trim().min(2, "Enter your relationship to the student."),
  is_parent_or_guardian: z.boolean().refine((v) => v, "You must confirm you are the parent or lawful guardian."),
  is_adult: z.boolean().refine((v) => v, "You must confirm you are 18 or older."),
  scopes: z.object({ platform: z.boolean(), ai_processing: z.boolean(), recordings: z.boolean() }),
});
type Values = z.infer<typeof schema>;

function ConsentDecisionForm({ token, request }: { token: string; request: GuardianConsentRequest }) {
  const [result, setResult] = useState<{ status: string; decision: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [pendingDecision, setPendingDecision] = useState<GuardianConsentDecisionIn["decision"] | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      guardian_name: "",
      relationship: "",
      is_parent_or_guardian: false,
      is_adult: false,
      scopes: { platform: false, ai_processing: false, recordings: false },
    },
  });

  const submit = (decision: GuardianConsentDecisionIn["decision"]) =>
    handleSubmit(async (values) => {
      setFormError(null);
      if (decision === "grant" && request.scopes.includes("platform") && !values.scopes.platform) {
        setError("scopes.platform", { type: "manual", message: "Platform use is needed to activate the account. Choose Decline instead if you do not agree." });
        return;
      }
      setPendingDecision(decision);
      const body: GuardianConsentDecisionIn = {
        decision,
        guardian_name: values.guardian_name.trim(),
        relationship: values.relationship.trim(),
        declarations: { is_parent_or_guardian: true, is_adult: true },
        scopes: {
          platform: decision === "grant" ? values.scopes.platform : false,
          ai_processing: decision === "grant" ? values.scopes.ai_processing : false,
          recordings: decision === "grant" ? values.scopes.recordings : false,
        },
      };
      try {
        const res = await api.post<{ status: string }>(`/auth/guardian-consents/${encodeURIComponent(token)}`, body, {
          skipRefresh: true,
        });
        setResult({ status: res.status, decision });
      } catch (error) {
        applyApiFieldErrors(error, setError, ["guardian_name", "relationship"]);
        setFormError(errorMessage(error));
      } finally {
        setPendingDecision(null);
      }
    })();

  if (result) {
    return (
      <SuccessPanel title="Thank you — your response has been recorded">
        <p className="flex flex-wrap items-center gap-2">
          Consent status: <StatusBadge status={result.status} />
        </p>
        <p className="mt-2">
          {result.decision === "grant"
            ? `${request.student_first_name}'s account can now be activated. You can revoke consent at any time by contacting Technetics.`
            : result.decision === "revoke"
              ? `Consent has been revoked. ${request.student_first_name}'s enrolment is paused.`
              : `You declined. ${request.student_first_name}'s account stays inactive.`}
        </p>
      </SuccessPanel>
    );
  }

  const busy = pendingDecision !== null;
  const isRevoke = request.purpose === "revoke";

  return (
    <form onSubmit={(e) => e.preventDefault()} className="space-y-5" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="guardian_name" label="Your full name" required error={errors.guardian_name?.message}>
          {(p) => <Input {...p} autoComplete="name" {...register("guardian_name")} />}
        </Field>
        <Field id="relationship" label={`Relationship to ${request.student_first_name}`} required error={errors.relationship?.message}>
          {(p) => <Input {...p} placeholder="Mother, Father, Legal guardian…" {...register("relationship")} />}
        </Field>
      </div>

      {!isRevoke ? (
        <fieldset className="space-y-3">
          <legend className="mb-1 text-sm font-semibold">What you are consenting to</legend>
          {request.scopes.map((scope) => (
            <Controller
              key={scope}
              control={control}
              name={`scopes.${scope}`}
              render={({ field }) => (
                <div className="rounded-lg border p-3">
                  <CheckboxField
                    id={`scope-${scope}`}
                    checked={field.value}
                    onChange={field.onChange}
                    error={errors.scopes?.[scope]?.message}
                    label={
                      <>
                        <span className="font-medium">{SCOPE_TEXT[scope]?.title ?? scope}</span>
                        <span className="mt-0.5 block text-muted-foreground">{SCOPE_TEXT[scope]?.text}</span>
                      </>
                    }
                  />
                </div>
              )}
            />
          ))}
        </fieldset>
      ) : null}

      <fieldset className="space-y-3">
        <legend className="mb-1 text-sm font-semibold">Declarations</legend>
        <Controller
          control={control}
          name="is_parent_or_guardian"
          render={({ field }) => (
            <CheckboxField
              id="decl-guardian"
              checked={field.value}
              onChange={field.onChange}
              error={errors.is_parent_or_guardian?.message}
              label={`I am ${request.student_first_name}'s parent or lawful guardian.`}
            />
          )}
        />
        <Controller
          control={control}
          name="is_adult"
          render={({ field }) => (
            <CheckboxField id="decl-adult" checked={field.value} onChange={field.onChange} error={errors.is_adult?.message} label="I am 18 or older." />
          )}
        />
      </fieldset>

      <FormError message={formError} />
      <div className="flex flex-col gap-2 sm:flex-row">
        {isRevoke ? (
          <Button type="button" size="lg" variant="destructive" disabled={busy} onClick={() => void submit("revoke")}>
            {pendingDecision === "revoke" ? "Revoking…" : "Revoke consent"}
          </Button>
        ) : (
          <>
            <Button type="button" size="lg" disabled={busy} onClick={() => void submit("grant")}>
              {pendingDecision === "grant" ? "Saving…" : "Give consent"}
            </Button>
            <Button type="button" size="lg" variant="outline" disabled={busy} onClick={() => void submit("decline")}>
              {pendingDecision === "decline" ? "Saving…" : "Decline"}
            </Button>
          </>
        )}
      </div>
    </form>
  );
}

/** Public page reached from the emailed link: `/guardian-consent/{token}` (doc 16 §2). */
export function GuardianConsentForm() {
  const { token } = useParams<{ token: string }>();
  const request = useQuery({
    queryKey: ["guardian-consent", token],
    queryFn: ({ signal }) =>
      api.get<GuardianConsentRequest>(`/auth/guardian-consents/${encodeURIComponent(token)}`, undefined, { signal, skipRefresh: true }),
  });

  const data = request.data;
  return (
    <AuthCard
      wide
      title={data?.purpose === "revoke" ? "Revoke guardian consent" : "Guardian consent"}
      description={
        data
          ? data.purpose === "revoke"
            ? `Use this page to withdraw your consent for ${data.student_first_name}.`
            : `${data.student_first_name} has registered for the Technetics IT Services career-readiness programme. Because they are under 18, we need consent from a parent or lawful guardian.`
          : undefined
      }
    >
      {request.isPending ? (
        <LoadingSkeleton variant="detail" />
      ) : request.error ? (
        <ErrorState
          error={request.error}
          title="This consent link can't be used"
          onRetry={() => void request.refetch()}
        />
      ) : data ? (
        <div className="space-y-5">
          <div className="rounded-xl bg-surface-subtle p-4">
            <DetailList
              items={[
                { label: "Student", value: data.student_first_name },
                { label: "Current status", value: <StatusBadge status={data.status} /> },
                { label: "Link expires", value: formatDateTime(data.expires_at) },
                { label: "Notice version", value: data.notice_version },
              ]}
            />
          </div>
          {data.purpose === "revoke" || !["granted", "declined", "expired", "revoked"].includes(data.status) ? (
            <ConsentDecisionForm token={token} request={data} />
          ) : (
            <p className="text-sm text-muted-foreground">
              A response has already been recorded for this request. If you need to change it, contact Technetics.
            </p>
          )}
        </div>
      ) : null}
    </AuthCard>
  );
}
