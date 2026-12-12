import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * WCAG AA contrast contract for the design tokens in `globals.css` (audit finding M-1, 2026-12-10).
 *
 * Every foreground/background token pair the UI uses is listed with its role and its threshold:
 * 4.5:1 for normal text and 3:1 for large text (SC 1.4.3), 3:1 for control boundaries, focus
 * indicators and progress fills (SC 1.4.11). Ratios are calculated from the token values, so changing
 * a colour in `globals.css` that breaks a pair fails here, naming the role and both colours.
 * The rendered pages are measured by the Playwright suite (`e2e/contrast.spec.ts`).
 */

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

/** Custom properties declared in a block that starts with `selector {`. */
function declarations(selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`${selector} block not found in globals.css`);
  let depth = 0;
  let end = start;
  for (let i = css.indexOf("{", start); i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) {
      end = i;
      break;
    }
  }
  const body = css.slice(start, end).replace(/\/\*[\s\S]*?\*\//g, "");
  return new Map(Array.from(body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g), (m) => [m[1], m[2].trim()]));
}

const root = declarations(":root");
const theme = declarations("@theme inline");

/** A token's final hex value, following `var(--x)` references. */
function token(name: string): string {
  let value = root.get(`--${name}`);
  for (let hops = 0; value && value.startsWith("var(") && hops < 5; hops++) value = root.get(value.slice(4, -1).trim());
  if (!value || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`--${name} is not a 6-digit hex colour (got ${value})`);
  return value.toLowerCase();
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = 4.5;
const LARGE_TEXT = 3;
const NON_TEXT = 3;

/** Light surfaces text is placed on. */
const SURFACES = ["background", "surface-subtle", "surface-tint", "sky"];
const TINTS = ["primary-soft", "lavender", "cyan-soft", "mint", "amber-soft", "info-bg", "success-bg"];

type Pair = { role: string; fg: string; bg: string[]; min: number };
const PAIRS: Pair[] = [
  // Text (SC 1.4.3)
  { role: "body text and headings", fg: "text", bg: [...SURFACES, ...TINTS], min: TEXT },
  { role: "secondary and helper text (muted-foreground)", fg: "muted-foreground", bg: [...SURFACES, ...TINTS], min: TEXT },
  { role: "small labels, timestamps, sidebar section labels, placeholders (text-subtle)", fg: "text-subtle", bg: SURFACES, min: TEXT },
  { role: "blue text: eyebrows, links, active navigation, badges, avatar initials (text-primary)", fg: "primary-text", bg: [...SURFACES, ...TINTS], min: TEXT },
  { role: "primary button label", fg: "primary-foreground", bg: ["primary", "primary-hover"], min: TEXT },
  { role: "success text", fg: "success", bg: ["background", "success-bg", "mint"], min: TEXT },
  { role: "warning text", fg: "warning", bg: ["background", "warning-bg", "amber-soft"], min: TEXT },
  { role: "error text", fg: "danger", bg: ["background", "danger-bg"], min: TEXT },
  { role: "info text", fg: "info", bg: ["background", "info-bg"], min: TEXT },
  { role: "evidence label", fg: "evidence", bg: ["background", "evidence-bg"], min: TEXT },
  { role: "AI label", fg: "ai", bg: ["background", "ai-bg"], min: TEXT },
  { role: "completed label (mint)", fg: "mint-strong", bg: ["background", "mint"], min: TEXT },
  { role: "lavender label", fg: "lavender-strong", bg: ["background", "lavender"], min: TEXT },
  { role: "cyan label", fg: "cyan-strong", bg: ["background", "cyan-soft"], min: TEXT },
  { role: "portal accent label", fg: "accent-student", bg: ["background"], min: TEXT },
  { role: "portal accent label", fg: "accent-mentor", bg: ["background"], min: TEXT },
  { role: "portal accent label", fg: "accent-admin", bg: ["background"], min: TEXT },
  { role: "large headings in brand blue", fg: "primary", bg: [...SURFACES, ...TINTS], min: LARGE_TEXT },
  // Non-text (SC 1.4.11)
  { role: "form control border", fg: "input", bg: ["background", "surface-subtle", "mint"], min: NON_TEXT },
  { role: "keyboard focus outline", fg: "primary", bg: [...SURFACES, ...TINTS], min: NON_TEXT },
  { role: "progress fill against its track", fg: "primary", bg: ["primary-soft", "background"], min: NON_TEXT },
  { role: "completed progress fill against its track", fg: "mint-strong", bg: ["mint", "background"], min: NON_TEXT },
];

describe("contrast calculation", () => {
  it("matches WCAG reference values", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
    expect(contrastRatio("#ffffff", "#767676")).toBeCloseTo(contrastRatio("#767676", "#ffffff"), 10);
  });
});

describe("design token contrast (WCAG 2.2 AA)", () => {
  it.each(PAIRS.flatMap((p) => p.bg.map((bg) => ({ ...p, bg }))))("$role: --$fg on --$bg ≥ $min:1", ({ role, fg, bg, min }) => {
    const ratio = contrastRatio(token(fg), token(bg));
    expect(
      Math.floor(ratio * 100) / 100,
      `${role}: --${fg} ${token(fg)} on --${bg} ${token(bg)} is ${ratio.toFixed(2)}:1, needs ${min}:1`,
    ).toBeGreaterThanOrEqual(min);
  });

  it("routes text-primary to the accessible text blue, leaving fills and borders on the brand blue", () => {
    expect(theme.get("--text-color-primary"), "@theme inline must map text-primary to --primary-text").toBe("var(--primary-text)");
    expect(theme.get("--color-primary"), "bg-/border-/ring-primary keep the brand blue").toBe("var(--primary)");
  });

  it("keeps the label hierarchy: text-subtle is lighter than muted, which is lighter than body text", () => {
    const white = token("background");
    const subtle = contrastRatio(token("text-subtle"), white);
    const muted = contrastRatio(token("text-muted"), white);
    expect(subtle, "text-subtle should stay lighter than text-muted").toBeLessThan(muted);
    expect(muted, "text-muted should stay lighter than body text").toBeLessThan(contrastRatio(token("text"), white));
  });
});
