"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { UserPlus } from "lucide-react";
import { z } from "zod";
import { CreateDialog } from "@/components/admin/dialogs";
import { DataTable } from "@/components/shared/data-table";
import { Field, FormError } from "@/components/shared/form";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState, LoadingSkeleton, QueryView } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/api/client";
import { useApiQuery } from "@/lib/api/hooks";
import type { Items, MentorRow } from "@/lib/api/types";
import { applyApiFieldErrors } from "@/lib/forms";

const schema = z.object({
  full_name: z.string().trim().min(2, "Enter the mentor's full name."),
  email: z.email("Enter a valid email address."),
  designation: z.string().trim(),
  max_students: z.string().regex(/^$|^\d{1,3}$/, "Enter a whole number."),
});
type Values = z.infer<typeof schema>;

function CreateMentor() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { full_name: "", email: "", designation: "", max_students: "" } });

  async function onSubmit(v: Values) {
    setFormError(null);
    try {
      await api.post<{ id: string }>("/admin/mentors", {
        full_name: v.full_name,
        email: v.email.trim(),
        ...(v.designation ? { designation: v.designation } : {}),
        ...(v.max_students ? { max_students: Number(v.max_students) } : {}),
      });
      toast.success(`Invitation sent to ${v.email}.`);
      reset();
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
    } catch (error) {
      applyApiFieldErrors(error, setError, ["full_name", "email", "designation", "max_students"]);
      setFormError(errorMessage(error));
    }
  }

  return (
    <CreateDialog
      open={open}
      onOpenChange={setOpen}
      title="Add a mentor"
      description="The mentor receives an invitation email to set their password."
      trigger={
        <Button>
          <UserPlus aria-hidden="true" /> Add mentor
        </Button>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <Field id="mentor-name" label="Full name" required error={errors.full_name?.message}>
          {(p) => <Input {...p} {...register("full_name")} />}
        </Field>
        <Field id="mentor-email" label="Email" required error={errors.email?.message}>
          {(p) => <Input {...p} type="email" {...register("email")} />}
        </Field>
        <Field id="mentor-designation" label="Designation" hint="Optional" error={errors.designation?.message}>
          {(p) => <Input {...p} {...register("designation")} />}
        </Field>
        <Field id="mentor-max" label="Maximum students" hint="Optional; the system default applies if empty." error={errors.max_students?.message}>
          {(p) => <Input {...p} inputMode="numeric" {...register("max_students")} />}
        </Field>
        <FormError message={formError} />
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Sending…" : "Send invitation"}
        </Button>
      </form>
    </CreateDialog>
  );
}

export default function MentorsPage() {
  const mentors = useApiQuery<Items<MentorRow>>(["admin", "mentors"], "/admin/mentors");
  return (
    <div className="space-y-6">
      <PageHeader title="Mentors" actions={<CreateMentor />} />
      <QueryView
        query={mentors}
        loading={<LoadingSkeleton rows={4} />}
        isEmpty={(d) => d.items.length === 0}
        empty={<EmptyState title="No mentors yet" description="Add a mentor so you can admit students." />}
      >
        {(d) => (
          <DataTable
            caption="Mentors"
            rows={d.items}
            rowKey={(r) => r.id}
            columns={[
              { header: "Mentor", cell: (r) => <span className="font-medium">{r.full_name}</span> },
              { header: "Email", cell: (r) => r.email },
              {
                header: "Load",
                cell: (r) => (
                  <span className={r.assigned >= r.max_students ? "font-medium text-warning" : undefined}>
                    {r.assigned} / {r.max_students}
                  </span>
                ),
              },
            ]}
          />
        )}
      </QueryView>
    </div>
  );
}
