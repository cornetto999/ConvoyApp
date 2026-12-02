import { AuthApiError } from "@supabase/supabase-js";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "@/contexts/AuthContext";
import Auth from "@/pages/Auth";
import ResetPassword from "@/pages/ResetPassword";

const { auth } = vi.hoisted(() => ({
  auth: {
    resetPasswordForEmail: vi.fn(),
    updateUser: vi.fn(),
    getSession: vi.fn(),
    onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
  },
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth } }));
vi.mock("@/components/MapExamplesSection", () => ({ default: () => null }));

async function renderPage(path = "/login") {
  await act(async () => {
    render(
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/login" element={<AuthProvider><Auth /></AuthProvider>} />
          <Route path="/reset-password" element={<ResetPassword />} />
        </Routes>
      </MemoryRouter>,
    );
  });
}

function fillPasswords(confirmation = "new-password") {
  fireEvent.change(screen.getByLabelText("New password", { exact: true }), { target: { value: "new-password" } });
  fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: confirmation } });
  fireEvent.click(screen.getByRole("button", { name: "Update password" }));
}

describe("password recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
  });

  it("preserves the sign-in email, requests a reset, and prevents repeated sends", async () => {
    auth.resetPasswordForEmail.mockResolvedValueOnce({ error: null });
    await renderPage();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "driver@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    expect(screen.getByLabelText("Email")).toHaveValue("driver@example.test");
    expect(screen.queryByLabelText("Password", { exact: true })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByRole("status")).toHaveTextContent("If an account exists for this email");
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith("driver@example.test", {
      redirectTo: new URL("/reset-password", window.location.origin).href,
    });
    expect(screen.getByRole("button", { name: "Try again in a minute" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(screen.getByLabelText("Password", { exact: true })).toBeInTheDocument();
  });

  it("shows request failures without claiming a link was sent", async () => {
    auth.resetPasswordForEmail.mockResolvedValueOnce({
      error: new AuthApiError("email rate limit exceeded", 429, "over_email_send_rate_limit"),
    });
    await renderPage("/login?mode=forgot-password");
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "driver@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("email sending limit was reached");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send reset link" })).toBeEnabled();
  });

  it("rejects mismatched passwords before updating the account", async () => {
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: "driver" } } }, error: null });
    await renderPage("/reset-password");
    fillPasswords("different-password");
    expect(screen.getByRole("alert")).toHaveTextContent("Passwords don't match");
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("updates the password for a recovery session and confirms success", async () => {
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: "driver" } } }, error: null });
    auth.updateUser.mockResolvedValueOnce({ error: null });
    await renderPage("/reset-password");
    fillPasswords();
    expect(await screen.findByRole("status")).toHaveTextContent("updated successfully");
    expect(auth.updateUser).toHaveBeenCalledWith({ password: "new-password" });
    expect(screen.queryByLabelText("New password", { exact: true })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Continue to Convoy" })).toHaveAttribute("href", "/");
  });

  it("allows retry after the server rejects a password", async () => {
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: "driver" } } }, error: null });
    auth.updateUser.mockResolvedValueOnce({ error: new AuthApiError("New password must differ from the old password", 422, "same_password") });
    await renderPage("/reset-password");
    fillPasswords();
    expect(await screen.findByRole("alert")).toHaveTextContent("must differ");
    expect(screen.getByRole("button", { name: "Update password" })).toBeEnabled();
    expect(screen.queryByText("Password updated")).not.toBeInTheDocument();
  });

  it("offers a new reset link when no session exists", async () => {
    await renderPage("/reset-password");
    expect(screen.getByRole("alert")).toHaveTextContent("invalid or has expired");
    expect(screen.queryByRole("button", { name: "Update password" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Request a new reset link" }));
    expect(await screen.findByRole("button", { name: "Send reset link" })).toBeInTheDocument();
  });

  it("rejects an expired link even when another session is already present", async () => {
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: "driver" } } }, error: null });
    await renderPage("/reset-password#error=access_denied&error_code=otp_expired");
    expect(screen.getByRole("alert")).toHaveTextContent("invalid or has expired");
    expect(screen.queryByRole("button", { name: "Update password" })).not.toBeInTheDocument();
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("waits for the recovery URL to finish establishing a session", async () => {
    let finishSession: (value: unknown) => void = () => {};
    auth.getSession.mockReturnValueOnce(new Promise((resolve) => { finishSession = resolve; }));
    await renderPage("/reset-password");
    expect(screen.getByRole("status")).toHaveTextContent("Checking your reset link");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await act(async () => finishSession({ data: { session: { user: { id: "driver" } } }, error: null }));
    expect(screen.getByRole("button", { name: "Update password" })).toBeEnabled();
  });
});
