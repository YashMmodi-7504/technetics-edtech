import { redirect } from "next/navigation";

/**
 * Email verification is no longer part of registration: accounts can sign in immediately.
 * Links in emails sent before that change still arrive here, so send them to sign in.
 */
export default function VerifyEmailRedirect() {
  redirect("/login");
}
