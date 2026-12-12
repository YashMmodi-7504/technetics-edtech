import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LoginPage from "./page";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(),
}));

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  replace.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/problem+json" },
  });
}

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LoginPage />
    </QueryClientProvider>,
  );
}

async function signIn(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/^email/i), "student@example.com");
  await user.type(screen.getByLabelText(/^password/i), "Student-Test-2026!");
  await user.click(screen.getByRole("button", { name: /sign in/i }));
}

describe("LoginPage", () => {
  it("signs in and goes to the student's home page (no verification step)", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ id: "s1", email: "student@example.com", full_name: "Test Student", role: "student", status: "active", student: null }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const user = userEvent.setup();
    renderPage();
    await signIn(user);

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/student/dashboard"));
    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/auth/login");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("shows the generic error for wrong credentials and never asks to verify an email", async () => {
    fetchMock.mockResolvedValueOnce(
      json(401, {
        status: 401,
        code: "invalid_credentials",
        title: "Invalid email or password",
        detail: "Invalid email or password",
      }),
    );
    const user = userEvent.setup();
    renderPage();
    await signIn(user);

    expect(await screen.findByText("Invalid email or password")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /resend/i })).not.toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(/verif|confirmation email|confirm your email/i);
    expect(replace).not.toHaveBeenCalled();
  });
});
