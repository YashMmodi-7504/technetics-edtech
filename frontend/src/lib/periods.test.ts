import { describe, expect, it } from "vitest";
import { periodLabel, periodStart, shiftPeriod } from "./periods";

describe("Phase 2 periods (mirror backend app/engines/periods.py)", () => {
  it("weeks start on Monday, including across the new year", () => {
    expect(periodStart("weekly", "2026-11-26")).toBe("2026-11-23"); // Thursday
    expect(periodStart("weekly", "2026-11-29")).toBe("2026-11-23"); // Sunday ends the week
    expect(periodStart("weekly", "2026-11-30")).toBe("2026-11-30"); // Monday
    expect(periodStart("weekly", "2027-01-01")).toBe("2026-12-28");
  });

  it("uses calendar quarters", () => {
    expect(periodStart("quarterly", "2026-03-31")).toBe("2026-01-01");
    expect(periodStart("quarterly", "2026-04-01")).toBe("2026-04-01");
    expect(periodStart("quarterly", "2026-09-30")).toBe("2026-07-01");
    expect(periodStart("quarterly", "2026-12-31")).toBe("2026-10-01");
    expect(periodLabel("quarterly", "2026-10-01")).toBe("Q4 2026 (Oct–Dec)");
  });

  it("moves between periods", () => {
    expect(shiftPeriod("daily", "2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftPeriod("weekly", "2026-11-23", -1)).toBe("2026-11-16");
    expect(shiftPeriod("quarterly", "2026-10-01", 1)).toBe("2027-01-01");
    expect(shiftPeriod("quarterly", "2026-01-01", -1)).toBe("2025-10-01");
  });

  it("labels days and weeks", () => {
    expect(periodLabel("daily", "2026-11-26")).toBe("Thu 26 Nov 2026");
    expect(periodLabel("weekly", "2026-11-23")).toBe("Week of 23 Nov 2026");
  });
});
