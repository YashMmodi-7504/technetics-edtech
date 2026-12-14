"use client";

import {
  Bell,
  ClipboardCheck,
  Compass,
  Globe,
  GraduationCap,
  LayoutDashboard,
  ListChecks,
  MessagesSquare,
  Settings,
  Sparkle,
  UserCheck,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useHydrationSafe } from "@/lib/api/hooks";
import { api } from "@/lib/api/client";
import type { AdminDashboard, MentorDashboard, MeOut, PhaseProgress } from "@/lib/api/types";
import type { Portal } from "@/lib/routes";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  count?: number;
  locked?: boolean;
  lockedReason?: string;
  /** The server reports this phase as completed. */
  done?: boolean;
}

export interface NavSection {
  heading?: string;
  items: NavItem[];
}

/** The student's phases with the server's access decision (`accessible`); shared by the sidebar and dashboard. */
export function useStudentPhases(enabled: boolean) {
  return useHydrationSafe(
    useQuery({
      queryKey: ["student", "phases"],
      queryFn: ({ signal }) => api.get<PhaseProgress[]>("/student/phases", undefined, { signal }),
      enabled,
    }),
  );
}

function phaseLock(phases: PhaseProgress[] | undefined, n: number): { locked: boolean; reason?: string; done?: boolean } {
  if (!phases) return { locked: false };
  if (phases.length === 0) return { locked: true, reason: "Unlocks when your profile is complete" };
  const p = phases.find((x) => x.phase_number === n);
  // The server's access policy decides (sequential, or all phases open for testing).
  const accessible = p?.accessible ?? (p !== undefined && p.status !== "locked");
  if (!accessible) return { locked: true, reason: `Unlocks when Phase ${n - 1} is completed` };
  return { locked: false, done: p?.status === "completed" };
}

/** `me` is null while `GET /me` is still loading (the shell renders before it resolves). */
export function useNavSections(portal: Portal, me: MeOut | null): NavSection[] {
  // Admitted or completed (Job Ready): completed students still see their finished phases.
  const admitted = me?.student?.admission_status === "admitted" || me?.student?.admission_status === "completed";
  const phases = useStudentPhases(portal === "student" && admitted);
  const mentorDash = useQuery({
    queryKey: ["mentor", "dashboard"],
    queryFn: ({ signal }) => api.get<MentorDashboard>("/mentor/dashboard", undefined, { signal }),
    enabled: portal === "mentor" && me !== null,
  });
  const adminDash = useQuery({
    queryKey: ["admin", "dashboard"],
    queryFn: ({ signal }) => api.get<AdminDashboard>("/admin/dashboard", undefined, { signal }),
    enabled: portal === "admin" && me !== null,
  });

  if (portal === "student") {
    const phaseData = admitted ? phases.data : [];
    const p1 = phaseLock(phaseData, 1);
    const p2 = phaseLock(phaseData, 2);
    const p3 = phaseLock(phaseData, 3);
    const p4 = phaseLock(phaseData, 4);
    return [
      { items: [{ href: "/student/dashboard", label: "Dashboard", icon: LayoutDashboard }] },
      {
        heading: "Phases",
        items: [
          { href: "/student/phase-1", label: "1 · Core Skills", icon: Compass, locked: p1.locked, lockedReason: p1.reason, done: p1.done },
          { href: "/student/phase-2", label: "2 · Process Management", icon: Workflow, locked: p2.locked, lockedReason: p2.reason, done: p2.done },
          { href: "/student/phase-3", label: "3 · Digital Footprint", icon: Globe, locked: p3.locked, lockedReason: p3.reason, done: p3.done },
          { href: "/student/phase-4", label: "4 · Communication", icon: MessagesSquare, locked: p4.locked, lockedReason: p4.reason, done: p4.done },
        ],
      },
      {
        heading: "General",
        items: [
          { href: "/student/progress", label: "Progress", icon: ListChecks },
          { href: "/student/notifications", label: "Notifications", icon: Bell },
          { href: "/student/settings", label: "Settings", icon: Settings },
        ],
      },
    ];
  }

  if (portal === "mentor") {
    return [
      {
        items: [
          { href: "/mentor/dashboard", label: "Dashboard", icon: LayoutDashboard },
          { href: "/mentor/students", label: "My students", icon: Users },
          {
            href: "/mentor/phase-reviews",
            label: "Phase reviews",
            icon: ClipboardCheck,
            count: mentorDash.data?.pending_phase_reviews,
          },
        ],
      },
      { items: [{ href: "/mentor/settings", label: "Settings", icon: Settings }] },
    ];
  }

  return [
    { items: [{ href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard }] },
    {
      heading: "People",
      items: [
        { href: "/admin/students", label: "Students", icon: GraduationCap },
        { href: "/admin/admissions", label: "Admissions", icon: UserCheck, count: adminDash.data?.pending_admissions },
        { href: "/admin/mentors", label: "Mentors", icon: Users },
      ],
    },
    {
      items: [
        { href: "/admin/settings", label: "Settings", icon: Settings },
      ],
    },
  ];
}

export const PORTAL_META: Record<Portal, { name: string; accentClass: string; icon: LucideIcon }> = {
  student: { name: "Student", accentClass: "bg-accent-student", icon: GraduationCap },
  mentor: { name: "Mentor", accentClass: "bg-accent-mentor", icon: Sparkle },
  admin: { name: "Admin", accentClass: "bg-accent-admin", icon: Settings },
};
