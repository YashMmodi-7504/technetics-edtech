import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RegisterPage from "./page";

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

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RegisterPage />
    </QueryClientProvider>,
  );
}

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const REGISTERED = { message: "Registration received. Sign in with your email address and password." };
const ME = { id: "s1", email: "student@example.com", full_name: "Test Student", role: "student", status: "active", student: null };

async function fillAdult(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/full name/i), "Test Student");
  await user.type(screen.getByLabelText(/^email/i), "student@example.com");
  fireEvent.change(screen.getByLabelText(/date of birth/i), { target: { value: "2003-06-15" } });
  await user.type(screen.getByLabelText(/^password/i), "Student-Test-2026!");
  await user.type(screen.getByLabelText(/confirm password/i), "Student-Test-2026!");
  await user.click(screen.getByLabelText(/terms of use/i));
  await user.click(screen.getByLabelText(/privacy notice/i));
}

describe("RegisterPage", () => {
  it("registers an adult and signs them in straight away (no verification step)", async () => {
    fetchMock.mockResolvedValueOnce(reply(201, REGISTERED)).mockResolvedValueOnce(reply(200, ME));
    const user = userEvent.setup();
    renderPage();
    await fillAdult(user);
    await user.click(screen.getByRole("button", { name: /create account/i }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/student/dashboard"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/auth/register");
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ email: "student@example.com", full_name: "Test Student", date_of_birth: "2003-06-15" });
    expect(body).not.toHaveProperty("guardian"); // hidden guardian fields must not block it
    const [loginUrl, loginInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(loginUrl).toBe("/api/v1/auth/login");
    expect(JSON.parse(String(loginInit.body))).toEqual({ email: "student@example.com", password: "Student-Test-2026!" });
    expect(document.body.textContent ?? "").not.toMatch(/check your email|verif/i);
  });

  it("asks the student to sign in when the automatic sign-in does not work", async () => {
    // e.g. the email already had an account: registration answers the same either way.
    fetchMock
      .mockResolvedValueOnce(reply(201, REGISTERED))
      .mockResolvedValueOnce(reply(401, { status: 401, code: "invalid_credentials", title: "Invalid email or password", detail: "Invalid email or password" }));
    const user = userEvent.setup();
    renderPage();
    await fillAdult(user);
    await user.click(screen.getByRole("button", { name: /create account/i }));

    expect(await screen.findByText(REGISTERED.message)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to sign in" })).toHaveAttribute("href", "/login");
    expect(replace).not.toHaveBeenCalled();
    expect(document.body.textContent ?? "").not.toMatch(/check your email|verif|resend/i);
  });

  it("shows the server's validation error and does not try to sign in", async () => {
    fetchMock.mockResolvedValueOnce(
      reply(422, { status: 422, code: "validation_error", title: "Validation failed", detail: "Enter a valid email address.", errors: [{ field: "email", message: "Enter a valid email address." }] }),
    );
    const user = userEvent.setup();
    renderPage();
    await fillAdult(user);
    await user.click(screen.getByRole("button", { name: /create account/i }));

    expect((await screen.findAllByText("Enter a valid email address.")).length).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it("shows a message instead of failing silently when the form is invalid", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("button", { name: /create account/i }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await screen.findByText("Please check the highlighted fields.")).toBeInTheDocument();
    expect(screen.getByText("Enter your full name.")).toBeInTheDocument();
  });

  it("requires guardian details for under-18s", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText(/full name/i), "Young Student");
    await user.type(screen.getByLabelText(/^email/i), "young@example.com");
    const dob = new Date();
    dob.setFullYear(dob.getFullYear() - 17);
    fireEvent.change(screen.getByLabelText(/date of birth/i), { target: { value: dob.toISOString().slice(0, 10) } });
    await user.type(screen.getByLabelText(/^password/i), "Student-Test-2026!");
    await user.type(screen.getByLabelText(/confirm password/i), "Student-Test-2026!");
    await user.click(screen.getByLabelText(/terms of use/i));
    await user.click(screen.getByLabelText(/privacy notice/i));
    await user.click(screen.getByRole("button", { name: /create account/i }));
    expect(await screen.findByText("Enter the guardian's full name.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
