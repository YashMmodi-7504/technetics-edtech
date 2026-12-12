import type { Role } from "@/lib/api/types";

export type Portal = "student" | "mentor" | "admin";

/** Portal routing from doc 16 §0: student → /student, mentor → /mentor, admin & super_admin → /admin. */
export function portalForRole(role: Role): Portal {
  if (role === "student") return "student";
  if (role === "mentor") return "mentor";
  return "admin";
}

export function homeForRole(role: Role): string {
  return `/${portalForRole(role)}/dashboard`;
}

export function roleAllowedInPortal(role: Role, portal: Portal): boolean {
  return portalForRole(role) === portal;
}

/** Only allow same-site relative redirects after login (prevents open redirects). */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next) return null;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null;
  return next;
}
