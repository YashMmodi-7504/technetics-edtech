import { Compass, Globe, MessagesSquare, Workflow, type LucideIcon } from "lucide-react";
import { cn } from "cn";

/**
 * Visual identity of the four phases (design tokens only; no data). Each phase keeps the same
 * card structure and differs only by icon and a light accent shade.
 */
export const PHASE_THEME: Record<number, { name: string; icon: LucideIcon; tint: string; header: string; text: string; ring: string }> = {
  1: { name: "Core Skills", icon: Compass, tint: "bg-primary-soft/70", header: "bg-primary-soft/35", text: "text-primary", ring: "ring-primary/15" },
  2: { name: "Process Management", icon: Workflow, tint: "bg-cyan-soft", header: "bg-cyan-soft/70", text: "text-cyan-strong", ring: "ring-cyan-strong/15" },
  3: { name: "Digital Footprint", icon: Globe, tint: "bg-lavender", header: "bg-lavender/80", text: "text-lavender-strong", ring: "ring-lavender-strong/15" },
  4: { name: "Communication", icon: MessagesSquare, tint: "bg-sky", header: "bg-sky/80", text: "text-sky-strong", ring: "ring-sky-strong/15" },
};

/** The phase's icon on its accent tile (decorative). */
export function PhaseIconTile({ phase, className }: { phase: number; className?: string }) {
  const t = PHASE_THEME[phase];
  if (!t) return null;
  return (
    <span aria-hidden="true" className={cn("flex size-12 items-center justify-center rounded-2xl ring-1 ring-inset", t.tint, t.text, t.ring, className)}>
      <t.icon className="size-6" />
    </span>
  );
}

/** "Phase 2 of 4 · Process Management"; just "Phase 2 of 4" when the page title already names the phase. */
export function phaseEyebrow(phase: number, title?: unknown): string {
  const named = typeof title === "string" && title.startsWith(`Phase ${phase}`);
  return named ? `Phase ${phase} of 4` : `Phase ${phase} of 4 · ${PHASE_THEME[phase]?.name ?? ""}`;
}
