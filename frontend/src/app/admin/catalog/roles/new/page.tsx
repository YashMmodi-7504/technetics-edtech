"use client";

import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { RoleForm } from "@/components/admin/role-form";
import { PageHeader, SectionCard } from "@/components/shared/page-header";
import { api } from "@/lib/api/client";
import type { RoleAdmin, RoleIn } from "@/lib/api/types";

export default function NewRolePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader back={{ href: "/admin/catalog/roles", label: "Roles" }} title="New career role" description="New roles start as drafts." />
      <SectionCard>
        <RoleForm
          submitLabel="Create role"
          onSubmit={async (body) => {
            const role = await api.post<RoleAdmin>("/admin/roles", body as RoleIn);
            toast.success("Role created as a draft.");
            void queryClient.invalidateQueries({ queryKey: ["admin", "roles"] });
            router.push(`/admin/catalog/roles/${role.id}`);
          }}
        />
      </SectionCard>
    </div>
  );
}
