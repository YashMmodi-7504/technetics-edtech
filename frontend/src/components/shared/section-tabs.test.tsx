import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SectionTabs } from "./section-tabs";

const nav = vi.hoisted(() => ({ pathname: "/p/c" }));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), usePathname: () => nav.pathname }));

const TABS = ["a", "b", "c", "d", "e"].map((k) => ({ href: `/p/${k}`, label: `Tab ${k.toUpperCase()}` }));

/** jsdom has no layout: give the bar a fixed size and each tab a position (100 px wide, side by side). */
function layout({ scrollWidth, clientWidth }: { scrollWidth: number; clientWidth: number }) {
  const spies = [
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.tagName === "NAV" ? scrollWidth : 0;
    }),
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.tagName === "NAV" ? clientWidth : 0;
    }),
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.tagName === "A" ? 100 : 0;
    }),
    vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) {
      return this.tagName === "A" ? Array.from(this.parentElement!.children).indexOf(this) * 100 : 0;
    }),
  ];
  return () => spies.forEach((s) => s.mockRestore());
}

let restore = () => {};
afterEach(() => restore());

describe("SectionTabs (UX-M1)", () => {
  it("shows no arrows or fades when every tab fits", () => {
    restore = layout({ scrollWidth: 500, clientWidth: 500 });
    const { container } = render(<SectionTabs label="Steps" tabs={TABS} />);
    expect(container.querySelector("[data-scroll-arrow]")).toBeNull();
    expect(screen.getByRole("link", { name: "Tab C" })).toHaveAttribute("aria-current", "page");
  });

  it("centres the current tab and shows a cue on each side that has more tabs", () => {
    restore = layout({ scrollWidth: 500, clientWidth: 200 });
    const { container } = render(<SectionTabs label="Steps" tabs={TABS} />);
    const bar = screen.getByRole("navigation", { name: "Steps" });
    // Tab C spans 200..300; centred in a 200 px bar the bar scrolls to 150.
    expect(bar.scrollLeft).toBe(150);
    expect(container.querySelector('[data-scroll-arrow="left"]')).not.toBeNull();
    expect(container.querySelector('[data-scroll-arrow="right"]')).not.toBeNull();
    act(() => {
      bar.scrollLeft = 300;
      fireEvent.scroll(bar);
    });
    expect(container.querySelector('[data-scroll-arrow="left"]')).not.toBeNull();
    expect(container.querySelector('[data-scroll-arrow="right"]')).toBeNull();
  });

  it("keeps the arrows out of the Tab order and the accessibility tree; the tabs stay plain links", () => {
    restore = layout({ scrollWidth: 500, clientWidth: 200 });
    const { container } = render(<SectionTabs label="Steps" tabs={TABS} />);
    for (const b of Array.from(container.querySelectorAll("[data-scroll-arrow]"))) {
      expect(b).toHaveAttribute("tabindex", "-1");
      expect(b).toHaveAttribute("aria-hidden", "true");
    }
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getAllByRole("link")).toHaveLength(5);
  });

  it("scrolls the bar when an arrow is used", () => {
    restore = layout({ scrollWidth: 500, clientWidth: 200 });
    const scrollBy = vi.fn();
    HTMLElement.prototype.scrollBy = scrollBy;
    const { container } = render(<SectionTabs label="Steps" tabs={TABS} />);
    fireEvent.click(container.querySelector('[data-scroll-arrow="right"]')!);
    expect(scrollBy).toHaveBeenCalledWith(expect.objectContaining({ left: 120 }));
    fireEvent.click(container.querySelector('[data-scroll-arrow="left"]')!);
    expect(scrollBy).toHaveBeenLastCalledWith(expect.objectContaining({ left: -120 }));
  });
});
