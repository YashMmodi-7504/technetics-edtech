import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountSettings } from "./account-settings";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/student/settings",
  useRouter: () => ({ replace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  replace.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const ME = {
  id: "s1",
  email: "student@example.com",
  full_name: "Asha Test",
  role: "student",
  status: "active",
  student: {
    is_minor: false,
    guardian_consent_status: null,
    onboarding_completed: true,
    admission_status: "admitted",
    admission_mode: "automatic",
    current_phase: 1,
    mentor: null,
  },
};

const PROFILE = {
  qualification: "btech",
  specialization: "Computer Science",
  passing_year: 2027,
  preferred_sector: "it",
  career_interests: [],
  mobile: null,
  institution: null,
  institution_name_other: "St. Xavier's College, Mumbai",
  onboarding_completed_at: "2026-12-13T10:00:00Z",
};

function serve() {
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    if (url.endsWith("/auth/logout") && init?.method === "POST") return Promise.resolve(new Response(null, { status: 204 }));
    if (url.endsWith("/me")) return Promise.resolve(json(ME));
    if (url.endsWith("/student/profile")) return Promise.resolve(json(PROFILE));
    if (url.endsWith("/reference/onboarding-options"))
      return Promise.resolve(
        json({
          qualifications: [{ code: "btech", label: "B.Tech" }],
          sectors: [{ code: "it", label: "Information technology" }],
          career_interests: [],
          graduation_years: { min: 2016, max: 2032 },
        }),
      );
    if (url.endsWith("/me/sessions")) return Promise.resolve(json({ items: [] }));
    return Promise.resolve(json({}, 404));
  });
}

function renderSettings() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, ...render(<AccountSettings />, { wrapper }) };
}

describe("Account settings", () => {
  it("shows the student's saved college and graduation year, read-only once complete", async () => {
    serve();
    renderSettings();
    expect(await screen.findByText("St. Xavier's College, Mumbai")).toBeInTheDocument();
    expect(screen.getByText("2027")).toBeInTheDocument();
    expect(screen.getByText(/Education details are locked/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Complete profile/ })).not.toBeInTheDocument();
    expect(screen.getByText("student@example.com")).toBeInTheDocument();
  });

  it("asks for confirmation, then signs out, clears cached data and goes to the login page", async () => {
    serve();
    const { client } = renderSettings();
    await screen.findByText("St. Xavier's College, Mumbai");

    fireEvent.click(screen.getByRole("button", { name: /^Sign out$/ }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Sign out of Technetics?")).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith("/auth/logout"))).toBe(false);

    fireEvent.click(within(dialog).getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(fetchMock.mock.calls.some(([u, i]) => String(u).endsWith("/auth/logout") && i?.method === "POST")).toBe(true);
    expect(client.getQueryCache().getAll()).toHaveLength(0);
    // Signing out never deletes the account.
    expect(fetchMock.mock.calls.some(([, i]) => i?.method === "DELETE")).toBe(false);
  });

  it("cancelling the confirmation keeps the student signed in", async () => {
    serve();
    renderSettings();
    await screen.findByText("St. Xavier's College, Mumbai");
    fireEvent.click(screen.getByRole("button", { name: /^Sign out$/ }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(replace).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith("/auth/logout"))).toBe(false);
  });
});
