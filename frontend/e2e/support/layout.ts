/**
 * Rendered-geometry measurements of the Communication Excellence landing page. Runs inside the page via
 * `page.evaluate(measureLanding)`, so it must stay self-contained (no imports, no outer variables).
 * Everything is measured from layout boxes and text ranges, not from CSS class names.
 */
export interface LandingGeometry {
  heading: { text: string; inViewport: boolean };
  /** Text lines of the intro column that fall outside the card (should be empty). */
  introTextOutsideCard: string[];
  /** Any text in the card that falls outside the card (should be empty). */
  cardTextOutsideCard: string[];
  /** Text lines of the progress panel outside the panel (should be empty). */
  panelTextOutsidePanel: string[];
  panelInsideCard: boolean;
  /** Elements in the card that hide part of their own content (overflow hidden/clip), x or y. */
  selfClipped: string[];
  cta: {
    text: string;
    href: string | null;
    width: number;
    height: number;
    lines: number;
    textOutsideButton: number;
    /** Label lines whose centre point is covered by another element or cut off. */
    occludedLines: number;
    overflowsHorizontally: boolean;
    insidePanel: boolean;
    insideCard: boolean;
  };
  gridColumns: number;
  panelBesideIntro: boolean;
  stepCardsOutsideList: number;
  stepListOutsideSection: boolean;
  /** Interactive elements in the card that are not fully inside it. */
  clippedInteractive: string[];
  pageOverflowX: number;
}

export function measureLanding(): LandingGeometry {
  const TOL = 1; // sub-pixel rounding
  const card = document.querySelector<HTMLElement>('section[aria-labelledby="ce-intro"]');
  if (!card) throw new Error("Communication Excellence intro card not found");
  const grid = card.firstElementChild as HTMLElement;
  const [intro, panel] = Array.from(grid.children) as HTMLElement[];
  const cta = panel.querySelector<HTMLAnchorElement>("a");
  if (!cta) throw new Error("Landing call to action not found");

  // elementFromPoint only sees the viewport: scroll the window (never the card, which would hide clipping).
  window.scrollTo(0, window.scrollY + cta.getBoundingClientRect().top - window.innerHeight / 2);

  const box = (e: Element) => e.getBoundingClientRect();
  const inside = (r: DOMRect, c: DOMRect) => r.left >= c.left - TOL && r.right <= c.right + TOL && r.top >= c.top - TOL && r.bottom <= c.bottom + TOL;
  const textLines = (root: Element) => {
    const lines: { rect: DOMRect; text: string }[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.textContent ?? "").trim();
      if (!text) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const rect of Array.from(range.getClientRects())) if (rect.width && rect.height) lines.push({ rect, text: text.slice(0, 40) });
    }
    return lines;
  };
  const outside = (root: Element, container: Element) =>
    textLines(root)
      .filter(({ rect }) => !inside(rect, box(container)))
      .map(({ text, rect }) => `"${text}" (right ${Math.round(rect.right)}, container right ${Math.round(box(container).right)})`);

  const selfClipped = Array.from(card.querySelectorAll<HTMLElement>("*"))
    .filter((e) => {
      const s = getComputedStyle(e);
      const clipsX = /(hidden|clip)/.test(s.overflowX);
      const clipsY = /(hidden|clip)/.test(s.overflowY);
      return (clipsX && e.scrollWidth > e.clientWidth + TOL) || (clipsY && e.scrollHeight > e.clientHeight + TOL);
    })
    .map((e) => `<${e.tagName.toLowerCase()}> scroll ${e.scrollWidth}×${e.scrollHeight} > client ${e.clientWidth}×${e.clientHeight}`);

  const ctaLines = textLines(cta);
  const occluded = ctaLines.filter(({ rect }) => {
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return !(hit && cta.contains(hit));
  }).length;

  const list = document.querySelector('ol[aria-label="Communication Excellence steps"]');
  if (!list) throw new Error("Communication Excellence step list not found");
  const listSection = list.closest("section") ?? list.parentElement!;
  const h1 = document.querySelector("h1")!;
  const doc = document.documentElement;

  return {
    heading: { text: (h1.textContent ?? "").trim(), inViewport: box(h1).left >= -TOL && box(h1).right <= doc.clientWidth + TOL && h1.scrollWidth <= h1.clientWidth + TOL },
    introTextOutsideCard: outside(intro, card),
    cardTextOutsideCard: outside(card, card),
    panelTextOutsidePanel: outside(panel, panel),
    panelInsideCard: inside(box(panel), box(card)),
    selfClipped,
    cta: {
      text: (cta.textContent ?? "").replace(/\s+/g, " ").trim(),
      href: cta.getAttribute("href"),
      width: Math.round(box(cta).width),
      height: Math.round(box(cta).height),
      lines: new Set(ctaLines.map(({ rect }) => Math.round(rect.top))).size,
      textOutsideButton: outside(cta, cta).length,
      occludedLines: occluded,
      overflowsHorizontally: cta.scrollWidth > cta.clientWidth + TOL,
      insidePanel: inside(box(cta), box(panel)),
      insideCard: inside(box(cta), box(card)),
    },
    gridColumns: getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length,
    panelBesideIntro: box(panel).left >= box(intro).right - TOL,
    stepCardsOutsideList: Array.from(list.children).filter((li) => !inside(box(li), box(list))).length,
    stepListOutsideSection: !inside(box(list), box(listSection)),
    clippedInteractive: Array.from(card.querySelectorAll("a, button, input, select, textarea, [tabindex]"))
      .filter((e) => !inside(box(e), box(card)))
      .map((e) => `<${e.tagName.toLowerCase()}> "${(e.textContent ?? "").trim().slice(0, 40)}"`),
    pageOverflowX: doc.scrollWidth - doc.clientWidth,
  };
}

/** Focus indicator of the active element: visible (outline or ring) and with room inside the card. */
export function focusIndicator(): { onCta: boolean; visible: boolean; roomInCard: number } {
  const card = document.querySelector('section[aria-labelledby="ce-intro"]');
  const cta = card?.querySelector("a");
  const active = document.activeElement as HTMLElement | null;
  if (!card || !cta || active !== cta) return { onCta: false, visible: false, roomInCard: 0 };
  const s = getComputedStyle(active);
  const visible = (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || (Boolean(s.boxShadow) && s.boxShadow !== "none");
  const r = active.getBoundingClientRect();
  const c = card.getBoundingClientRect();
  return { onCta: true, visible, roomInCard: Math.min(r.left - c.left, c.right - r.right) };
}
