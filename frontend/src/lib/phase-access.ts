import type { PhaseProgress } from "@/lib/api/types";

/**
 * Phase access, as decided by the server (`PHASE_ACCESS_POLICY`). Access and completion are separate:
 *
 * - `sequential` (default): a phase can be opened once it is unlocked in the phase sequence.
 * - `open` (temporary all-phase access): every phase of an admitted student can be opened. The phase
 *   keeps its real status (`locked` until the previous phase is completed), so nothing is shown as
 *   completed, and completing it still follows the sequence.
 *
 * The frontend never decides access itself: it only reads `accessible` from `GET /student/phases`.
 * The fallback for responses without `accessible` (older APIs, staff views) is the sequential rule.
 */
type AccessFields = Pick<PhaseProgress, "status"> & Partial<Pick<PhaseProgress, "accessible">>;

/** Whether the student may open this phase. */
export function canOpenPhase(phase: AccessFields | undefined): boolean {
  if (!phase) return false;
  return phase.accessible ?? phase.status !== "locked";
}

/** Locked in the phase sequence, but opened by the all-phase access policy. */
export function isOpenedEarly(phase: AccessFields): boolean {
  return phase.status === "locked" && phase.accessible === true;
}
