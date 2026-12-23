import { AuthApiError } from "@supabase/supabase-js";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "@/contexts/AuthContext";
import Auth from "@/pages/Auth";

const { auth, checkEmailDomain } = vi.hoisted(() => ({
  checkEmailDomain: vi.fn(),
  auth: {
    signUp: vi.fn(),
    signInWithPassword: vi.fn(),
    getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
    onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
  },
}));

vi.mock("@/lib/email-domain", () => ({ checkEmailDomain }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth } }));
vi.mock("@/components/MapExamplesSection", () => ({ default: () => null }));

const email = "driver@example.test";

async function renderAuth() {
  await act(async () => {
    render(
      <MemoryRouter initialEntries={["/login"]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<Auth />} />
            <Route path="/" element={<h1>My convoys</h1>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );
  });
}

function fillSignup(address = email) {
  fireEvent.click(screen.getByRole("button", { name: /sign up/i }));
  fireEvent.change(screen.getByLabelText("Display Name"), { target: { value: "Test Driver" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: address } });
  fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "test-password" } });
}

async function submitSignup() {
  const button = await screen.findByRole("button", { name: "Create Account" });
  fireEvent.submit(button.closest("form")!);
}

describe("signup with email validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    checkEmailDomain.mockResolvedValue({ status: "valid" });
    window.localStorage.setItem("convoy.location_prompt_seen", "1");
  });

  it("opens the app after signup returns a session without a confirmation timestamp", async () => {
    auth.signUp.mockResolvedValueOnce({ data: { user: { email }, session: { user: { email } } }, error: null });
    await renderAuth();
    expect(screen.queryByRole("button", { name: "Resend verification email" })).not.toBeInTheDocument();
    fillSignup(`  ${email}  `);
    await submitSignup();

    expect(await screen.findByRole("heading", { name: "My convoys" })).toBeInTheDocument();
    expect(auth.signUp).toHaveBeenCalledWith({
      email,
      password: "test-password",
      options: { data: { display_name: "Test Driver" } },
    });
    expect(screen.queryByText("Verify your email first")).not.toBeInTheDocument();
  });

  it.each(["not-an-email", "driver@example", "driver@@example.com", "driver name@example.com"])(
    "rejects invalid address %s before signup", async (address) => {
      await renderAuth();
      fillSignup(address);
      fireEvent.blur(screen.getByLabelText("Email"));
      await submitSignup();
      expect(screen.getByRole("alert")).toHaveTextContent("Enter a valid email address");
      expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
      expect(auth.signUp).not.toHaveBeenCalled();
      fireEvent.change(screen.getByLabelText("Email"), { target: { value: "driver+trip@mail.example.com" } });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    },
  );

  it("does not claim success or open the app without a session", async () => {
    auth.signUp.mockResolvedValueOnce({ data: { user: { email }, session: null }, error: null });
    await renderAuth();
    fillSignup();
    await submitSignup();
    expect(await screen.findByRole("alert")).toHaveTextContent("Account creation couldn't finish");
    expect(screen.queryByRole("heading", { name: "My convoys" })).not.toBeInTheDocument();
  });

  it("shows Supabase's duplicate-account error and allows retry", async () => {
    auth.signUp.mockResolvedValueOnce({ error: new AuthApiError("User already registered", 422, "user_already_exists") });
    await renderAuth();
    fillSignup();
    await submitSignup();
    expect(await screen.findByRole("alert")).toHaveTextContent("User already registered");
    expect(screen.getByRole("button", { name: "Create Account" })).toBeEnabled();
  });


  it("blocks signup for a domain that cannot receive mail", async () => {
    checkEmailDomain.mockResolvedValue({ status: "invalid", reason: "no-mail" });
    await renderAuth();
    fillSignup();
    expect(await screen.findByText("This domain doesn't accept email")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create Account" })).toBeDisabled();
    await submitSignup();
    expect(auth.signUp).not.toHaveBeenCalled();
    expect(checkEmailDomain).toHaveBeenCalledWith("example.test", expect.any(AbortSignal));
  });

  it("offers a retry after a failed lookup and enables signup only after success", async () => {
    checkEmailDomain.mockRejectedValueOnce(new Error("offline"));
    await renderAuth();
    fillSignup();
    expect(await screen.findByText("We couldn't check this domain")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create Account" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Retry email check" }));
    expect(await screen.findByText("Email checks passed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create Account" })).toBeEnabled();
  });

  it("ignores an old lookup result after the email domain changes", async () => {
    let finishOld: (result: { status: string }) => void = () => {};
    checkEmailDomain.mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }));
    checkEmailDomain.mockResolvedValueOnce({ status: "invalid", reason: "not-found" });
    await renderAuth();
    fillSignup();
    await waitFor(() => expect(checkEmailDomain).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "driver@missing.invalid" } });
    expect(await screen.findByText("Email domain not found")).toBeInTheDocument();
    await act(async () => finishOld({ status: "valid" }));
    expect(screen.queryByText("Email checks passed")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create Account" })).toBeDisabled();
  });

  it("allows a successful password sign-in without a client confirmation gate", async () => {
    auth.signInWithPassword.mockResolvedValueOnce({ data: { user: { email }, session: { user: { email } } }, error: null });
    await renderAuth();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
    fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "test-password" } });
    fireEvent.click(screen.getByRole("button", { name: /^Sign In$/ }));
    expect(await screen.findByRole("heading", { name: "My convoys" })).toBeInTheDocument();
  });
});
