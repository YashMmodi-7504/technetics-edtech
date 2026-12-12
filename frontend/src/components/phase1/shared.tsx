"use client";

import { useState } from "react";
import { toast } from "@/lib/toast";
import { Sparkles, AlertTriangle, Check, CheckCircle2, Circle, ClipboardCopy, Info, XCircle } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { errorMessage } from "@/lib/api/client";
import {
  FIELD_LABEL,
  useStepToggle,
  type Phase1Step,
  type ValidationIssue,
  type ValidationReport,
} from "@/lib/api/phase1";
import { SectionTabs } from "@/components/shared/section-tabs";

const TABS = [
  { href: "/student/phase-1", label: "Overview" },
  { href: "/student/phase-1/roles", label: "Extracted data" },
  { href: "/student/phase-1/analysis", label: "Preferred role" },
  { href: "/student/phase-1/submission", label: "Upload history" },
];

/** Checkbox wording per step (everything else: "I have completed this step."). */
const CHECKBOX_LABEL: Record<string, string> = {
  all_roles_researched: "I have completed research for all 20 roles.",
};

/** Sub-navigation shared by the Phase 1 pages. */
export function Phase1Tabs() {
  return <SectionTabs label="Phase 1 sections" tabs={TABS} />;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for browsers without the async clipboard API.
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "absolute";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  }
}

/** A master prompt with a Copy button. The text is exactly what the student pastes. */
export function CopyPrompt({ title, text, missing = [] }: { title: string; text: string; missing?: string[] }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="overflow-hidden rounded-2xl border border-lavender-strong/20 bg-lavender/60">
      <div className="flex items-center justify-between gap-3 border-b border-lavender-strong/15 bg-lavender px-4 py-2.5">
        <p className="flex items-center gap-2 font-heading text-sm font-semibold text-lavender-strong">
          <span aria-hidden="true" className="flex size-6 items-center justify-center rounded-lg bg-white text-lavender-strong shadow-card">
            <Sparkles className="size-3.5" />
          </span>
          {title}
        </p>
        <Button
          size="sm"
          variant={copied ? "secondary" : "default"}
          onClick={async () => {
            if (await copyText(text)) {
              setCopied(true);
              toast.success(`${title} copied. Paste it into ChatGPT or a similar assistant.`);
              window.setTimeout(() => setCopied(false), 2500);
            } else {
              toast.error("Copy failed. Select the text and copy it manually.");
            }
          }}
        >
          {copied ? <Check aria-hidden="true" /> : <ClipboardCopy aria-hidden="true" />}
          {copied ? "Copied" : "Copy prompt"}
        </Button>
      </div>
      <p className="px-4 py-3.5 text-[14px] leading-7 whitespace-pre-wrap text-foreground/90 select-all">{text}</p>
      {missing.length ? (
        <p className="flex items-start gap-2 border-t border-lavender-strong/15 bg-amber-soft px-4 py-2.5 text-xs text-warning">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          Your profile is missing: {missing.join(", ")}. Ask your admin to add these, or replace the placeholders yourself before using the prompt.
        </p>
      ) : null}
    </div>
  );
}

/** One step of the 10-step journey with instructions and its completion control. */
export function StepCard({
  step,
  current,
  editable,
  children,
}: {
  step: Phase1Step;
  current: boolean;
  editable: boolean;
  children?: React.ReactNode;
}) {
  const toggle = useStepToggle();
  return (
    <li
      id={`step-${step.number}`}
      className={cn(
        "rounded-2xl border bg-white p-4 shadow-card transition-shadow duration-200 hover:shadow-card-hover sm:p-5",
        step.completed && "border-success/25",
        current && "border-primary ring-2 ring-primary/15",
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold",
            step.completed ? "border-success bg-success text-white" : current ? "border-primary bg-primary text-white" : "bg-muted text-muted-foreground",
          )}
          aria-hidden="true"
        >
          {step.completed ? <Check className="size-4" /> : step.number}
        </span>
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-heading text-base font-semibold">
              <span className="sr-only">Step {step.number}: </span>
              {step.title}
            </h3>
            {current ? (
              <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">Next step</span>
            ) : null}
            {step.completed ? <span className="text-xs font-medium text-success">Done</span> : null}
          </div>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {step.instructions.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {children}
          {step.completion === "self" ? (
            <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
              <Checkbox
                checked={step.completed}
                disabled={!editable || toggle.isPending}
                onCheckedChange={(value) =>
                  toggle.mutate(
                    { key: step.key, done: value === true },
                    { onError: (e) => toast.error(errorMessage(e)) },
                  )
                }
              />
              {CHECKBOX_LABEL[step.key] ?? "I have completed this step."}
            </label>
          ) : (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Info aria-hidden="true" className="size-3.5" /> Completes automatically when your PDF passes validation and its
              information is saved.
            </p>
          )}
        </div>
      </div>
    </li>
  );
}

function IssueList({ items, tone }: { items: ValidationIssue[]; tone: "error" | "warning" }) {
  if (!items.length) return null;
  const Icon = tone === "error" ? XCircle : AlertTriangle;
  return (
    <ul className="space-y-2">
      {items.map((issue, i) => (
        <li
          key={`${issue.code}-${i}`}
          className={cn(
            "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm",
            tone === "error" ? "border-danger/25 bg-danger-bg text-danger" : "border-warning/25 bg-warning-bg text-warning",
          )}
        >
          <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="text-foreground">{issue.message}</span>
        </li>
      ))}
    </ul>
  );
}

/** The structured validation report: what is missing, per role and per record. */
export function ValidationReportView({
  report,
  errors,
  warnings,
}: {
  report: ValidationReport | null | undefined;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}) {
  const s = report?.summary;
  return (
    <div className="space-y-5">
      {s && s.roles_expected ? (
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            ["Roles found", `${s.roles_found ?? 0} / ${s.roles_expected}`],
            ["Roles passed", `${s.roles_passed ?? 0} / ${s.roles_expected}`],
            ["Complete listings", `${s.records_complete ?? 0}`],
            ["Skills & tools analysis", `${s.roles_with_analysis ?? 0} / ${s.roles_expected}`],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border bg-white px-3 py-2">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="font-heading text-lg font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {errors.length ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">What to fix ({errors.length})</h3>
          <IssueList items={errors} tone="error" />
        </div>
      ) : null}
      {warnings.length ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Warnings ({warnings.length})</h3>
          <IssueList items={warnings} tone="warning" />
        </div>
      ) : null}
      {report?.roles?.length ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Role-by-role results</h3>
          <p className="text-xs text-muted-foreground sm:hidden">Swipe sideways to see every column.</p>
          <div role="region" aria-label="Role-by-role results" tabIndex={0} className="overflow-x-auto rounded-lg border bg-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">#</th>
                  <th className="px-3 py-2 font-medium">Role</th>
                  <th className="px-3 py-2 font-medium">Found</th>
                  <th className="px-3 py-2 font-medium">Complete listings</th>
                  <th className="px-3 py-2 font-medium">Top skills / tools</th>
                  <th className="px-3 py-2 font-medium">Result</th>
                </tr>
              </thead>
              <tbody>
                {report.roles.map((r) => (
                  <tr key={r.sequence} className="border-t align-top">
                    <td className="px-3 py-2 text-muted-foreground">{r.sequence}</td>
                    <td className="px-3 py-2">
                      <p className="font-medium">{r.title ?? <span className="text-muted-foreground">Heading not found</span>}</p>
                      {r.records.some((rec) => !rec.complete) ? (
                        <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                          {r.records
                            .filter((rec) => !rec.complete)
                            .map((rec) => (
                              <li key={rec.record}>
                                Listing {rec.record} (page {rec.page}
                                {rec.company ? `, ${rec.company}` : ""}):{" "}
                                {rec.duplicate
                                  ? "duplicate"
                                  : rec.missing.length
                                    ? `missing ${rec.missing.map((m) => FIELD_LABEL[m] ?? m).join(", ")}`
                                    : "job description too short"}
                              </li>
                            ))}
                        </ul>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">{r.found ? `Page ${r.page}` : "Not found"}</td>
                    <td className="px-3 py-2">{r.records_complete}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {r.found ? `${r.skills?.length ?? 0} / 5 · ${r.tools?.length ?? 0} / 5` : "—"}
                    </td>
                    <td className="px-3 py-2">
                      {r.passed ? (
                        <span className="inline-flex items-center gap-1 text-success">
                          <CheckCircle2 aria-hidden="true" className="size-4" /> Passed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-danger">
                          <XCircle aria-hidden="true" className="size-4" /> Fix needed
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
      {report ? (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Circle aria-hidden="true" className="size-3" /> Checked automatically by the platform&apos;s rule-based validator (
          {report.validator_version}). No AI is used and no person needs to approve it.
        </p>
      ) : null}
    </div>
  );
}
