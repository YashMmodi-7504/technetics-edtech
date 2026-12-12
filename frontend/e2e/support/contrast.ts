/**
 * WCAG 2.2 contrast measurement of the rendered page. Runs inside the page via
 * `page.evaluate(scanContrast)`, so it must stay self-contained (no imports, no outer variables).
 *
 * It measures what the user sees, not class names: the computed colour of every visible text node,
 * placeholder and form-control border, against the background actually painted behind it. Background
 * colours of all ancestors are composited (alpha included). For gradients, every colour stop is tried
 * and the worst one counts. Element opacity is applied to the text colour. Colours in any CSS notation
 * (oklch, color-mix…) are converted to sRGB through a 1×1 canvas.
 *
 * Thresholds: text 4.5:1, large text (≥ 24px, or ≥ 18.66px bold) 3:1 (SC 1.4.3); form-control
 * boundaries 3:1 (SC 1.4.11). Disabled controls are exempt under WCAG and reported separately, but
 * disabled text fields are still checked, because they show content the user needs to read (for
 * example a locked, submitted answer).
 */
export interface ContrastItem {
  kind: "text" | "placeholder" | "control-border";
  text: string;
  /** Short DOM path (tag[data-slot or aria-label]) to locate the element. */
  where: string;
  fg: string;
  bg: string;
  ratio: number;
  need: number;
  exempt: boolean;
}

export function scanContrast(): ContrastItem[] {
  type RGBA = { r: number; g: number; b: number; a: number };
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const cache = new Map<string, RGBA>();
  const parse = (c: string): RGBA => {
    const hit = cache.get(c);
    if (hit) return hit;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "rgba(0,0,0,0)";
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    const v = { r, g, b, a: a / 255 };
    cache.set(c, v);
    return v;
  };
  const over = (top: RGBA, under: RGBA): RGBA => ({
    r: top.r * top.a + under.r * (1 - top.a),
    g: top.g * top.a + under.g * (1 - top.a),
    b: top.b * top.a + under.b * (1 - top.a),
    a: 1,
  });
  const lum = ({ r, g, b }: RGBA) => {
    const f = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (x: RGBA, y: RGBA) => {
    const [hi, lo] = [lum(x), lum(y)].sort((p, q) => q - p);
    return (hi + 0.05) / (lo + 0.05);
  };
  const hex = ({ r, g, b }: RGBA) => "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  const COLOR_FN = /(?:rgba?|oklch|oklab|lab|lch|hsla?|color)\([^()]*\)|#[0-9a-f]{3,8}\b|\btransparent\b/gi;

  /** Every possible painted background behind `el` (one per gradient-stop combination); null for images. */
  const backgrounds = (el: Element): RGBA[] | null => {
    const layers: RGBA[][] = [];
    for (let e: Element | null = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (/url\(/.test(s.backgroundImage)) return null;
      const base = parse(s.backgroundColor);
      const stops = s.backgroundImage !== "none" ? (s.backgroundImage.match(COLOR_FN) ?? []).map(parse) : [];
      if (stops.length) {
        const layer = stops.map((g) => (base.a > 0 ? { ...over(g, { ...base, a: 1 }), a: Math.max(g.a, base.a) } : g));
        layers.push(layer);
        if (layer.every((x) => x.a >= 1)) break;
      } else if (base.a > 0) {
        layers.push([base]);
        if (base.a >= 1) break;
      }
    }
    let result: RGBA[] = [{ r: 255, g: 255, b: 255, a: 1 }];
    for (const alts of layers.reverse()) result = result.flatMap((under) => alts.map((l) => over(l, under))).slice(0, 64);
    return result;
  };
  const opacity = (el: Element) => {
    let o = 1;
    for (let e: Element | null = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
    return o;
  };
  const where = (el: Element) => {
    const path: string[] = [];
    for (let e: Element | null = el; e && e !== document.body && path.length < 4; e = e.parentElement) {
      const id = e.getAttribute("data-slot") || e.getAttribute("aria-label") || "";
      path.unshift(e.tagName.toLowerCase() + (id ? `[${id.slice(0, 28)}]` : ""));
    }
    return path.join(" > ");
  };
  const isTextField = (el: Element) => el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !["checkbox", "radio", "button", "submit", "range"].includes((el as HTMLInputElement).type));
  const isDisabled = (el: Element) => Boolean(el.closest("[disabled],[aria-disabled=true],[data-disabled]"));

  const items: ContrastItem[] = [];
  const seen = new Set<string>();
  const measure = (el: Element, kind: ContrastItem["kind"], text: string, color: RGBA, need: number, exempt: boolean, behind?: RGBA[] | null) => {
    const bgs = behind ?? backgrounds(el);
    if (!bgs) return;
    const op = kind === "control-border" ? 1 : opacity(el);
    let worst: { r: number; fg: RGBA; bg: RGBA } | null = null;
    for (const bg of bgs) {
      const fg = over({ ...color, a: color.a * op }, bg);
      const r = ratio(fg, bg);
      if (!worst || r < worst.r) worst = { r, fg, bg };
    }
    if (!worst) return;
    const key = `${kind}|${text}|${hex(worst.fg)}|${hex(worst.bg)}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ kind, text: text.slice(0, 60), where: where(el), fg: hex(worst.fg), bg: hex(worst.bg), ratio: Math.round(worst.r * 100) / 100, need, exempt });
  };

  for (const el of Array.from(document.querySelectorAll("body *"))) {
    if (el.closest("[aria-hidden=true],.sr-only,nextjs-portal,script,style,svg,noscript")) continue;
    const s = getComputedStyle(el);
    if (s.visibility === "hidden" || s.display === "none") continue;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    const disabled = isDisabled(el);

    const own = Array.from(el.childNodes)
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => (n.textContent ?? "").trim())
      .join(" ")
      .trim();
    if (own && /[\p{L}\p{N}]/u.test(own)) {
      const size = parseFloat(s.fontSize);
      const large = size >= 24 || (Number(s.fontWeight) >= 700 && size >= 18.66);
      measure(el, "text", own, parse(s.color), large ? 3 : 4.5, disabled && !isTextField(el));
    }
    if (isTextField(el)) {
      const field = el as HTMLInputElement | HTMLTextAreaElement;
      if (field.placeholder && !field.value) {
        const ps = getComputedStyle(el, "::placeholder");
        measure(el, "placeholder", `placeholder "${field.placeholder}"`, parse(ps.color), 4.5, false);
      }
    }
    const control = isTextField(el) || el.tagName === "SELECT" || ["checkbox", "radio", "switch"].includes(el.getAttribute("role") ?? "");
    if (control && parseFloat(s.borderTopWidth) > 0 && el.parentElement) {
      const behind = backgrounds(el.parentElement);
      // A boundary must stand out from what surrounds the control: compare with the lightest candidate.
      const lightest = behind ? [behind.reduce((w, c) => (lum(c) > lum(w) ? c : w))] : null;
      measure(el, "control-border", `${el.tagName.toLowerCase()}${el.getAttribute("role") ? `[role=${el.getAttribute("role")}]` : ""} ${el.getAttribute("aria-label") ?? (el.textContent ?? "").trim().slice(0, 20)}`, parse(s.borderTopColor), 3, disabled, lightest);
    }
  }
  return items;
}
