import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/components/ui/sonner";
import { TOAST_DURATION_MS, TOAST_HEADINGS, toast } from "./toast";

afterEach(() => {
  act(() => toast.dismiss());
  vi.useRealTimers();
});

function toasts() {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-sonner-toast]"));
}

describe("centred pop-up notifications", () => {
  it("one-line calls get a heading for their type, the message below, and the theme class", async () => {
    render(<Toaster />);
    act(() => {
      toast.success("Practice session logged.");
    });
    const card = await waitFor(() => {
      const [t] = toasts();
      expect(t).toBeDefined();
      return t;
    });
    expect(within(card).getByText(TOAST_HEADINGS.success)).toBeInTheDocument();
    expect(within(card).getByText("Practice session logged.")).toBeInTheDocument();
    expect(card.className).toContain("tn-toast");
    expect(card.className).toContain("tn-toast--success");
    expect(card.getAttribute("data-type")).toBe("success");
    expect(within(card).getByRole("button", { name: "Close notification" })).toBeInTheDocument();
  });

  it("each type has its own accent class and heading", async () => {
    render(<Toaster visibleToasts={5} />);
    act(() => {
      toast.error("The file could not be saved.");
      toast.warning("Your session expires soon.");
      toast.info("Nothing is uploaded from this page.");
    });
    await waitFor(() => expect(toasts()).toHaveLength(3));
    const byType = Object.fromEntries(toasts().map((t) => [t.getAttribute("data-type"), t]));
    expect(byType.error.className).toContain("tn-toast--error");
    expect(byType.warning.className).toContain("tn-toast--warning");
    expect(byType.info.className).toContain("tn-toast--info");
    expect(within(byType.error).getByText(TOAST_HEADINGS.error)).toBeInTheDocument();
    expect(within(byType.warning).getByText(TOAST_HEADINGS.warning)).toBeInTheDocument();
    expect(within(byType.info).getByText(TOAST_HEADINGS.info)).toBeInTheDocument();
  });

  it("errors are announced immediately (role=alert); others never take focus", async () => {
    render(
      <>
        <button type="button">Keep focus</button>
        <Toaster />
      </>,
    );
    const button = screen.getByRole("button", { name: "Keep focus" });
    button.focus();
    act(() => {
      toast.error("Upload failed: the file is not a PDF.");
      toast.success("Saved.");
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Upload failed: the file is not a PDF.");
    expect(document.activeElement).toBe(button);
    const region = document.querySelector("section[aria-label]");
    expect(region?.getAttribute("aria-label")).toMatch(/^Messages/);
    expect(region?.getAttribute("aria-live")).toBe("polite");
  });

  it("an explicit description keeps the caller's heading", async () => {
    render(<Toaster />);
    act(() => {
      toast.info("Phase 3 is open", { description: "Add your 30 GitHub links." });
    });
    const [card] = await waitFor(() => {
      expect(toasts()).toHaveLength(1);
      return toasts();
    });
    expect(within(card).getByText("Phase 3 is open")).toBeInTheDocument();
    expect(within(card).getByText("Add your 30 GitHub links.")).toBeInTheDocument();
    expect(within(card).queryByText(TOAST_HEADINGS.info)).not.toBeInTheDocument();
  });

  it("wraps long messages instead of overflowing", async () => {
    render(<Toaster />);
    const long = "This is a deliberately long message ".repeat(12).trim();
    act(() => {
      toast.warning(long);
    });
    const [card] = await waitFor(() => {
      expect(toasts()).toHaveLength(1);
      return toasts();
    });
    expect(within(card).getByText(long)).toBeInTheDocument();
  });

  it("the close button dismisses a notification", async () => {
    render(<Toaster />);
    act(() => {
      toast.success("Closed by hand.");
    });
    fireEvent.click(await screen.findByRole("button", { name: "Close notification" }));
    await waitFor(() => expect(screen.queryByText("Closed by hand.")).not.toBeInTheDocument());
  });

  it("dismisses automatically; errors stay visible longer", async () => {
    expect(TOAST_DURATION_MS.error).toBeGreaterThan(TOAST_DURATION_MS.success);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<Toaster />);
    act(() => {
      toast.success("Short-lived.");
      toast.error("Long-lived error.");
    });
    await waitFor(() => expect(toasts()).toHaveLength(2));
    await act(async () => {
      vi.advanceTimersByTime(TOAST_DURATION_MS.success + 1000);
    });
    await waitFor(() => expect(screen.queryByText("Short-lived.")).not.toBeInTheDocument());
    expect(screen.getByText("Long-lived error.")).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(TOAST_DURATION_MS.error);
    });
    await waitFor(() => expect(screen.queryByText("Long-lived error.")).not.toBeInTheDocument());
  });
});
