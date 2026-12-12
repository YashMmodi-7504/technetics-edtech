import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PROVENANCE_STYLES, ProvenanceLabel } from "./provenance-label";

function renderLabel(kind: string, label: string, explain = true) {
  return render(
    <TooltipProvider>
      <ProvenanceLabel provenance={{ kind, label }} explain={explain} />
    </TooltipProvider>,
  );
}

describe("ProvenanceLabel", () => {
  it("renders the API's label text verbatim", () => {
    renderLabel("ai_generated", "AI-generated guidance");
    expect(screen.getByText("AI-generated guidance")).toBeInTheDocument();
    expect(screen.getByTestId("provenance-label")).toHaveAttribute("data-kind", "ai_generated");
  });

  it("uses a distinct style for every provenance kind", () => {
    const kinds = [
      "ai_generated",
      "rule_based",
      "verified_evidence",
      "human_authored",
      "draft_pending_review",
      "mentor_approved",
    ];
    const classNames = kinds.map((kind) => {
      const { unmount } = renderLabel(kind, `label ${kind}`, false);
      const cls = screen.getByTestId("provenance-label").className;
      unmount();
      return cls;
    });
    expect(new Set(classNames).size).toBe(kinds.length);
  });

  it("never presents rule-based content with AI styling", () => {
    renderLabel("rule_based", "Rule-based match — AI unavailable");
    const el = screen.getByTestId("provenance-label");
    expect(el).toHaveAttribute("data-kind", "rule_based");
    expect(el.className).not.toMatch(/\bai\b|text-ai|bg-ai/);
    expect(PROVENANCE_STYLES.rule_based.icon).not.toBe(PROVENANCE_STYLES.ai_generated.icon);
    expect(PROVENANCE_STYLES.rule_based.explanation).toMatch(/No AI/);
    expect(screen.getByText("Rule-based match — AI unavailable")).toBeInTheDocument();
  });

  it("shows draft content as a draft, not as approved", () => {
    renderLabel("draft_pending_review", "Draft — pending Technetics review");
    const el = screen.getByTestId("provenance-label");
    expect(el.className).toContain("border-dashed");
    expect(el.className).not.toContain("text-success");
  });

  it("falls back to a neutral style for unknown kinds but still shows the label", () => {
    renderLabel("something_new", "New kind");
    expect(screen.getByText("New kind")).toBeInTheDocument();
    expect(screen.getByTestId("provenance-label").className).toContain("text-muted-foreground");
  });

  it("explains the label through an accessible info button", async () => {
    renderLabel("ai_generated", "AI-generated guidance");
    await userEvent.click(screen.getByRole("button", { name: 'What does "AI-generated guidance" mean?' }));
    expect(await screen.findByText(/may contain mistakes/)).toBeInTheDocument();
  });

  it("renders nothing without provenance", () => {
    const { container } = render(<ProvenanceLabel provenance={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
