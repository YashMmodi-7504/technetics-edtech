"use client";

import { createContext, useContext, type ReactNode } from "react";

/**
 * Whether Section B of Phase 4 is Interview Preparation (Phase 4B) or the existing Interview Q&A.
 *
 * The value is decided on the server by the release guard (`interviewPrepOpen()` in
 * `@/lib/interview-prep-guard`, read in `app/student/phase-4/layout.tsx`) and handed down here. It is
 * `false` unless the guard is open, so with the guard closed (every production build until G7) the
 * Phase 4 navigation, overview and Section B are exactly as before.
 */
const IntegratedContext = createContext(false);

export function InterviewPrepIntegration({ open, children }: { open: boolean; children: ReactNode }) {
  return <IntegratedContext.Provider value={open}>{children}</IntegratedContext.Provider>;
}

export function useInterviewPrepIntegrated(): boolean {
  return useContext(IntegratedContext);
}
