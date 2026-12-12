import { Suspense } from "react";
import { AcceptInviteAlias } from "@/components/auth/accept-invitation-form";

/** Alias for the route name used in doc 06 (A5); forwards the token. */
export default function AcceptInviteAliasPage() {
  return (
    <Suspense>
      <AcceptInviteAlias />
    </Suspense>
  );
}
