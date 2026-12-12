"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { Search, UserPlus } from "lucide-react";
import { z } from "zod";
import { CreateDialog } from "@/components/admin/dialogs";
import { DataTable } from "@/components/shared/data-table";
import { Field, FormError, NativeSelect } from "@/components/shared/form";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState, LoadingSkeleton, QueryView } from "@/components/shared/states";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/api/client";
import { useApiQuery } from "@/lib/api/hooks";
import type { AdminStudentRow, Page } from "@/lib/api/types";
import { applyApiFieldErrors } from "@/lib/forms";

const inviteSchema = z.object({
  full_name: z.string().trim().min(2, "Enter the student's full name."),
  email: z.email("Enter a valid email address."),
  mobile: z.string().trim(),
});
type InviteValues = z.infer<typeof inviteSchema>;

function InviteStudent() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<InviteValues>({ resolver: zodResolver(inviteSchema), defaultValues: { full_name: "", email: "", mobile: "" } });

  async function onSubmit(v: InviteValues) {
    setFormError(null);
    try {
      await api.post<{ id: string }>("/admin/students", {
        full_name: v.full_name,
        email: v.email.trim(),
        ...(v.mobile ? { mobile: v.mobile } : {}),
      });
      toast.success(`Invitation sent to ${v.email}.`);
      reset();
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
    } catch (error) {
      applyApiFieldErrors(error, setError, ["full_name", "email", "mobile"]);
      setFormError(errorMessage(error));
    }
  }

  return (
    <CreateDialog
      open={open}
      onOpenChange={setOpen}
      title="Invite a student"
      description="The student receives an email to set their password and date of birth."
      trigger={
        <Button>
          <UserPlus aria-hidden="true" /> Invite student
        </Button>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <Field id="invite-name" label="Full name" required error={errors.full_name?.message}>
          {(p) => <Input {...p} {...register("full_name")} />}
        </Field>
        <Field id="invite-email" label="Email" required error={errors.email?.message}>
          {(p) => <Input {...p} type="email" {...register("email")} />}
        </Field>
        <Field id="invite-mobile" label="Mobile" hint="Optional" error={errors.mobile?.message}>
          {(p) => <Input {...p} type="tel" {...register("mobile")} />}
        </Field>
        <FormError message={formError} />
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Sending…" : "Send invitation"}
        </Button>
      </form>
    </CreateDialog>
  );
}

const STATUSES = ["", "applied", "admitted", "on_hold", "rejected"] as const;

export default function AdminStudentsPage() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const status = params.get("admission_status") ?? "";
  const q = params.get("q") ?? "";
  const [search, setSearch] = useState(q);
  // Keep the input in sync when the URL query changes (adjusting state during render).
  const [syncedQ, setSyncedQ] = useState(q);
  if (q !== syncedQ) {
    setSyncedQ(q);
    setSearch(q);
  }

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`${pathname}?${next.toString()}`);
  }

  const students = useApiQuery<Page<AdminStudentRow>>(["admin", "students", status, q], "/admin/students", {
    admission_status: status,
    q,
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Students" actions={<InviteStudent />} />
      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          setParam("q", search.trim());
        }}
      >
        <Field id="student-search" label="Search" className="flex-1">
          {(p) => (
            <div className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input {...p} className="pl-8" placeholder="Name or email" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          )}
        </Field>
        <Field id="student-status" label="Admission status" className="sm:w-48">
          {(p) => (
            <NativeSelect {...p} value={status} onChange={(e) => setParam("admission_status", e.target.value)}>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s ? s.replace(/_/g, " ") : "All"}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      <QueryView
        query={students}
        loading={<LoadingSkeleton rows={6} />}
        isEmpty={(d) => d.items.length === 0}
        empty={<EmptyState title="No students found" description="Try a different search or filter." />}
      >
        {(d) => (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Showing {d.items.length} of {d.total}
            </p>
            <DataTable
              caption="Students"
              rows={d.items}
              rowKey={(r) => r.id}
              columns={[
                {
                  header: "Student",
                  cell: (r) => (
                    <div>
                      <Link href={`/admin/students/${r.id}`} className="font-medium text-primary underline">
                        {r.full_name}
                      </Link>
                      <p className="text-xs text-muted-foreground">{r.email}</p>
                    </div>
                  ),
                },
                { header: "Admission", cell: (r) => <StatusBadge status={r.admission_status ?? "not_started"} label={r.admission_status ? undefined : "Not applied"} /> },
                { header: "Mentor", cell: (r) => r.mentor?.full_name ?? "—" },
                { header: "Phase", cell: (r) => (r.current_phase ? `Phase ${r.current_phase}` : "—") },
                { header: "Minor", cell: (r) => (r.is_minor ? "Yes" : "No") },
              ]}
            />
          </div>
        )}
      </QueryView>
    </div>
  );
}
