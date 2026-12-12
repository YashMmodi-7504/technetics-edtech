import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AuthBrand, SidebarBrand } from "./brand";

describe("SidebarBrand", () => {
  it("shows the official logo with only the portal name below it", () => {
    const { container } = render(<SidebarBrand portalName="Student" />);
    const logo = screen.getByRole("img", { name: "Technetics IT Services" });
    expect(logo.getAttribute("src")).toContain("/images/Technetics_logo.jpeg");
    expect(screen.getByText("Student Portal")).toBeInTheDocument();
    expect(container.textContent).not.toContain("Technetics EdTech");
  });
});

describe("AuthBrand", () => {
  it("keeps Technetics EdTech as the product name on sign-in pages", () => {
    render(<AuthBrand />);
    expect(screen.getByRole("img", { name: "Technetics IT Services" })).toBeInTheDocument();
    expect(screen.getByText("Technetics EdTech")).toBeInTheDocument();
  });
});
