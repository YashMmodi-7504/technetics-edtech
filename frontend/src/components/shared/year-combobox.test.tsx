import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { YearCombobox } from "./year-combobox";

function Harness({ initial = null, onChange }: { initial?: number | null; onChange?: (y: number) => void }) {
  const [value, setValue] = useState<number | null>(initial);
  return (
    <YearCombobox
      id="year"
      value={value}
      min={2016}
      max={2032}
      onChange={(y) => {
        setValue(y);
        onChange?.(y);
      }}
    />
  );
}

describe("YearCombobox", () => {
  it("is an accessible combobox that lists every year in the window", () => {
    render(<Harness />);
    const input = screen.getByRole("combobox");
    expect(input).toHaveAttribute("aria-expanded", "false");
    fireEvent.focus(input);
    expect(input).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByRole("option")).toHaveLength(2032 - 2016 + 1);
  });

  it("filters by typed digits and selects with the keyboard", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "203" } });
    expect(screen.getAllByRole("option").map((o) => o.textContent?.replace(/\D/g, ""))).toEqual(["2030", "2031", "2032"]);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith(2031);
    expect(input).toHaveValue("2031");
    expect(input).toHaveAttribute("aria-expanded", "false");
  });

  it("selects a year with the mouse", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.focus(screen.getByRole("combobox"));
    fireEvent.mouseDown(screen.getByRole("option", { name: /2027/ }));
    expect(onChange).toHaveBeenCalledWith(2027);
  });

  it("ignores letters, and an incomplete or out-of-range entry reverts on blur", () => {
    const onChange = vi.fn();
    render(<Harness initial={2026} onChange={onChange} />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "20ab" } });
    expect(input).toHaveValue("20");
    fireEvent.blur(input);
    expect(input).toHaveValue("2026");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "1999" } });
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByRole("status")).toHaveTextContent("No matching year between 2016 and 2032");
    fireEvent.blur(input);
    expect(input).toHaveValue("2026");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("Escape closes the list and restores the saved year", () => {
    render(<Harness initial={2025} />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "20" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(input).toHaveValue("2025");
  });

  it("still shows a saved year outside today's window", () => {
    render(<Harness initial={2010} />);
    const input = screen.getByRole("combobox");
    expect(input).toHaveValue("2010");
    fireEvent.focus(input);
    expect(screen.getByRole("option", { name: /2010/ })).toBeInTheDocument();
  });
});
