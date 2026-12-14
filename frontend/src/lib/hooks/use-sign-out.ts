"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { pauseNotifications } from "@/lib/api/notifications";

/**
 * Signs out of this device: the server revokes the session and clears the auth cookies
 * (`POST /auth/logout`), the client drops every cached query, then the login page replaces the
 * current page (so Back can't return to it). The account and profile are untouched.
 */
export function useSignOut() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    pauseNotifications(queryClient); // before the session is revoked: no bell request after this
    try {
      await api.post("/auth/logout", undefined, { skipRefresh: true });
    } catch {
      // Even if the API call fails, leave the portal; the session cookie is httpOnly.
    } finally {
      queryClient.clear();
      router.replace("/login");
    }
  }

  return { signOut, pending };
}
