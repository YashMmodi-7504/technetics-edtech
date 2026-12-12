"use client";

import { useParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { AdmissionDialog, ReasonActionDialog } from "@/components/admin/dialogs";
import { Student360 } from "@/components/staff/student-360";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api/client";
import type { StaffStudent } from "@/lib/api/types";

function AdminActions({ s }: { s: StaffStudent }) {
  const queryClient = useQueryClient();
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["staff", "students", s.student.id] });
    void queryClient.invalidateQueries({ queryKey: ["admin"] });
  };
  const decidable = s.enrolment.status !== "admitted";
  const consentActive = s.is_minor && s.guardian_consent_status === "granted";

  return (
    <>
      {decidable ? <AdmissionDialog student={s.student} trigger={<Button>Admission decision</Button>} /> : null}
      {consentActive ? (
        <ReasonActionDialog
          trigger={<Button variant="outline">Revoke guardian consent</Button>}
          title="Revoke guardian consent?"
          description={
            <>
              <p>Use this when a guardian withdraws consent by contacting Technetics.</p>
              <p>Consent-dependent features are restricted immediately and the enrolment is paused. The student and guardian are notified.</p>
            </>
          }
          confirmLabel="Revoke consent"
          destructive
          onConfirm={async (reason) => {
            await api.post(`/admin/students/${s.student.id}/guardian-consent/revoke`, { reason });
            toast.success("Guardian consent revoked.");
            refresh();
          }}
        />
      ) : null}
      <ReasonActionDialog
        trigger={<Button variant="destructive">Suspend account</Button>}
        title={`Suspend ${s.student.full_name}?`}
        description={<p>The student is signed out and can&apos;t sign in until an admin reactivates the account.</p>}
        confirmLabel="Suspend"
        destructive
        onConfirm={async (reason) => {
          await api.post(`/admin/users/${s.student.id}/suspend`, { reason });
          toast.success("Account suspended.");
          refresh();
        }}
      />
      <ReasonActionDialog
        trigger={<Button variant="outline">Reactivate</Button>}
        title={`Reactivate ${s.student.full_name}?`}
        description={<p>The student can sign in again. Use this only for a suspended account.</p>}
        confirmLabel="Reactivate"
        onConfirm={async (reason) => {
          await api.post(`/admin/users/${s.student.id}/reactivate`, { reason });
          toast.success("Account reactivated.");
          refresh();
        }}
      />
    </>
  );
}

export default function AdminStudentPage() {
  const { id } = useParams<{ id: string }>();
  return <Student360 id={id} back={{ href: "/admin/students", label: "Students" }} actions={(s) => <AdminActions s={s} />} />;
}
