/**
 * Calendar periods for Phase 2 recurring tasks, mirroring backend app/engines/periods.py.
 * Dates are ISO "YYYY-MM-DD" strings in India time; the server's `today` is the reference,
 * so the browser's own time zone never decides which period is current.
 */

export type Cadence = "daily" | "weekly" | "quarterly";

export const CADENCES: Cadence[] = ["daily", "weekly", "quarterly"];
export const CADENCE_LABEL: Record<Cadence, string> = { daily: "Daily", weekly: "Weekly", quarterly: "Quarterly" };
export const PERIOD_NOUN: Record<Cadence, string> = { daily: "day", weekly: "week", quarterly: "quarter" };

function parse(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function periodStart(cadence: Cadence, day: string): string {
  const d = parse(day);
  if (cadence === "daily") return iso(d);
  if (cadence === "weekly") {
    const offset = (d.getUTCDay() + 6) % 7; // Monday = 0
    d.setUTCDate(d.getUTCDate() - offset);
    return iso(d);
  }
  return iso(new Date(Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3, 1)));
}

export function shiftPeriod(cadence: Cadence, start: string, steps: number): string {
  const d = parse(start);
  if (cadence === "daily") d.setUTCDate(d.getUTCDate() + steps);
  else if (cadence === "weekly") d.setUTCDate(d.getUTCDate() + 7 * steps);
  else d.setUTCMonth(d.getUTCMonth() + 3 * steps);
  return iso(d);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function periodLabel(cadence: Cadence, start: string): string {
  const d = parse(start);
  const day = String(d.getUTCDate()).padStart(2, "0");
  const month = MONTHS[d.getUTCMonth()];
  const year = d.getUTCFullYear();
  if (cadence === "daily") return `${DAYS[d.getUTCDay()]} ${day} ${month} ${year}`;
  if (cadence === "weekly") return `Week of ${day} ${month} ${year}`;
  const q = Math.floor(d.getUTCMonth() / 3);
  return `Q${q + 1} ${year} (${["Jan–Mar", "Apr–Jun", "Jul–Sep", "Oct–Dec"][q]})`;
}

/** Default history range: last 14 days, 8 weeks or 4 quarters, ending with the current period. */
export const HISTORY_SPAN: Record<Cadence, number> = { daily: 14, weekly: 8, quarterly: 4 };
