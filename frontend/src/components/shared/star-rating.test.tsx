import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { StarDisplay, StarRating, starsLabel } from "./star-rating";

/** Filled stars = stars drawn with the primary fill (selected or previewed). */
function filledCount(container: HTMLElement) {
  return container.querySelectorAll("svg.fill-primary").length;
}

function Controlled({ initial, onChange }: { initial?: number; onChange?: (v: number) => void }) {
  const [v, setV] = useState<number | undefined>(initial);
  return (
    <StarRating
      name="q"
      label="I can introduce myself clearly."
      value={v}
      onChange={(n) => {
        setV(n);
        onChange?.(n);
      }}
    />
  );
}

describe("StarRating", () => {
  it("offers five stars, each named 'N out of 5 stars', inside a labelled group", () => {
    render(<Controlled />);
    const group = screen.getByRole("group", { name: "I can introduce myself clearly." });
    expect(group).toBeInTheDocument();
    for (const n of [1, 2, 3, 4, 5]) {
      expect(screen.getByRole("radio", { name: `I can introduce myself clearly.: ${n} out of 5 stars` })).not.toBeChecked();
    }
    expect(screen.getByText("Not rated")).toBeInTheDocument();
  });

  it("selecting a star fills it and every star before it, and reports the integer value", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = render(<Controlled onChange={onChange} />);
    for (const n of [1, 2, 3, 4, 5]) {
      await user.click(screen.getByRole("radio", { name: `I can introduce myself clearly.: ${n} out of 5 stars` }));
      await user.unhover(screen.getByRole("group"));
      expect(onChange).toHaveBeenLastCalledWith(n);
      expect(screen.getByRole("radio", { name: `I can introduce myself clearly.: ${n} out of 5 stars` })).toBeChecked();
      expect(filledCount(container)).toBe(n);
      expect(screen.getByText(`${n} of 5`)).toBeInTheDocument(); // visible text, not colour alone
    }
  });

  it("choosing a lower star lowers the rating", async () => {
    const user = userEvent.setup();
    const { container } = render(<Controlled initial={5} />);
    expect(filledCount(container)).toBe(5);
    await user.click(screen.getByRole("radio", { name: /: 2 out of 5 stars$/ }));
    await user.unhover(screen.getByRole("group"));
    expect(screen.getByRole("radio", { name: /: 2 out of 5 stars$/ })).toBeChecked();
    expect(filledCount(container)).toBe(2);
  });

  it("is keyboard operable: arrow keys move and select within the group", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Controlled initial={3} onChange={onChange} />);
    screen.getByRole("radio", { name: /: 3 out of 5 stars$/ }).focus();
    await user.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenLastCalledWith(4);
    expect(screen.getByRole("radio", { name: /: 4 out of 5 stars$/ })).toHaveFocus();
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(onChange).toHaveBeenLastCalledWith(2);
  });

  it("disabled (read-only) shows the saved rating but cannot be changed", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = render(<StarRating name="r" label="Saved" value={4} onChange={onChange} disabled />);
    for (const r of screen.getAllByRole("radio")) expect(r).toBeDisabled();
    expect(screen.getByRole("radio", { name: "Saved: 4 out of 5 stars" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "Saved: 1 out of 5 stars" }));
    expect(onChange).not.toHaveBeenCalled();
    expect(filledCount(container)).toBe(4);
  });
});

describe("StarDisplay", () => {
  it("renders a stored integer as stars with an accessible value", () => {
    for (const n of [1, 2, 3, 4, 5]) {
      const { container, unmount } = render(<StarDisplay value={n} />);
      expect(screen.getByRole("img", { name: `${n} out of 5 stars` })).toBeInTheDocument();
      expect(filledCount(container)).toBe(n);
      unmount();
    }
    expect(starsLabel(3)).toBe("3 out of 5 stars");
  });
});
