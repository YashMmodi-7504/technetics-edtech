"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "cn";

export interface SectionTab {
  href: string;
  label: string;
  /** Optional leading marker, e.g. a completion tick. */
  marker?: ReactNode;
  /** Also mark the tab current on pages below its href (e.g. a section with sub-pages). */
  matchPrefix?: boolean;
}

/** Centres `tab` in the scrolling `nav` (only the bar scrolls, never the page). */
function centre(nav: HTMLElement, tab: HTMLElement) {
  if (nav.scrollWidth <= nav.clientWidth) return;
  const left = tab.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2;
  nav.scrollLeft = Math.max(0, Math.min(left, nav.scrollWidth - nav.clientWidth));
}

/**
 * Sub-navigation inside a phase workspace. On narrow screens the bar scrolls sideways:
 * - the current tab is centred in it, also when a page kept in the background is shown again
 *   (its size changes from nothing to its real width);
 * - when more tabs are hidden on a side, that edge fades out and shows an arrow button. The arrows
 *   are for pointer and touch users; keyboard users move through the tabs with Tab, which scrolls
 *   the bar to the focused tab, so the arrows are not in the Tab order.
 */
export function SectionTabs({ label, tabs, hrefSuffix = "" }: { label: string; tabs: SectionTab[]; hrefSuffix?: string }) {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);
  const activeRef = useRef<HTMLAnchorElement>(null);
  const [more, setMore] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const nav = navRef.current;
    if (!nav) return;
    const max = nav.scrollWidth - nav.clientWidth;
    const left = max > 1 && nav.scrollLeft > 1;
    const right = max > 1 && nav.scrollLeft < max - 1;
    setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
  }, []);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    if (activeRef.current) centre(nav, activeRef.current);
    measure();
  }, [pathname, measure]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === "undefined") return;
    let width = nav.clientWidth;
    const ro = new ResizeObserver(() => {
      // Re-centre only when the bar's own width changes (shown again, rotated, resized), not when a
      // tab's label changes, so a student's own scrolling is kept.
      if (nav.clientWidth !== width && activeRef.current) centre(nav, activeRef.current);
      width = nav.clientWidth;
      measure();
    });
    ro.observe(nav);
    return () => ro.disconnect();
  }, [measure]);

  const scrollBy = (dir: -1 | 1) => {
    const nav = navRef.current;
    if (!nav) return;
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    nav.scrollBy({ left: dir * Math.max(120, nav.clientWidth * 0.6), behavior: reduce ? "auto" : "smooth" });
  };

  const arrow = "absolute top-1/2 z-10 flex size-8 -translate-y-1/2 items-center justify-center rounded-full border bg-white text-primary shadow-card transition-colors hover:bg-surface-tint";
  const fade = "pointer-events-none absolute inset-y-px w-14 from-white via-white/85 to-transparent";

  return (
    <div className="relative mb-6" data-scroll-more={more.left || more.right ? [more.left && "left", more.right && "right"].filter(Boolean).join(" ") : undefined}>
      <nav
        ref={navRef}
        aria-label={label}
        onScroll={measure}
        className="relative flex gap-1 overflow-x-auto rounded-2xl border bg-white p-1.5 shadow-card [scrollbar-width:thin]"
      >
        {tabs.map((tab) => {
          const active = pathname === tab.href || (tab.matchPrefix === true && pathname.startsWith(`${tab.href}/`));
          return (
            <Link
              key={tab.href}
              ref={active ? activeRef : undefined}
              href={`${tab.href}${hrefSuffix}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] px-4 text-[13.5px] font-semibold whitespace-nowrap transition-[background-color,color,box-shadow] duration-200",
                active ? "bg-primary text-primary-foreground shadow-primary" : "text-muted-foreground hover:bg-surface-tint hover:text-primary",
              )}
            >
              {tab.marker}
              {tab.label}
            </Link>
          );
        })}
      </nav>
      {more.left ? (
        <>
          <span aria-hidden="true" className={cn(fade, "left-px rounded-l-2xl bg-gradient-to-r")} />
          <button type="button" tabIndex={-1} aria-hidden="true" data-scroll-arrow="left" onClick={() => scrollBy(-1)} className={cn(arrow, "left-1")}>
            <ChevronLeft className="size-4" />
          </button>
        </>
      ) : null}
      {more.right ? (
        <>
          <span aria-hidden="true" className={cn(fade, "right-px rounded-r-2xl bg-gradient-to-l")} />
          <button type="button" tabIndex={-1} aria-hidden="true" data-scroll-arrow="right" onClick={() => scrollBy(1)} className={cn(arrow, "right-1")}>
            <ChevronRight className="size-4" />
          </button>
        </>
      ) : null}
    </div>
  );
}
