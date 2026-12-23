import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { isAuthError } from "@supabase/supabase-js";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import MapExamplesSection from "@/components/MapExamplesSection";
import {
  GEOLOCATION_PERMISSION_DENIED,
  GEOLOCATION_POSITION_UNAVAILABLE,
  GEOLOCATION_TIMEOUT,
  INITIAL_POSITION_OPTIONS,
  getGeolocationErrorMessage,
  getGeolocationUnsupportedMessage,
  requestCurrentPosition,
  saveLastKnownLocation,
} from "@/lib/geolocation";
import { toast } from "sonner";
import { Navigation, Route, Users, Zap } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { ArrowRight, CheckCircle2, CircleAlert, Eye, EyeOff, Loader2, Mail, RotateCw } from "lucide-react";
import { emailAddressSchema } from "@/lib/email";
import { useEmailDomainCheck } from "@/hooks/use-email-domain-check";
import { cn } from "@/lib/utils";

const LOCATION_PROMPT_SEEN_KEY = "convoy.location_prompt_seen";
const RESET_COOLDOWN_MS = 60_000;
type AuthMode = "sign-in" | "sign-up" | "forgot-password";

function getAuthFormError(error: unknown, mode: AuthMode) {
  const code = isAuthError(error) ? error.code : undefined;
  const message = error instanceof Error ? error.message : "";

  switch (code) {
    case "email_not_confirmed":
      return "This account is not ready to sign in. Please contact support.";
    case "email_address_not_authorized":
      return "This email can't receive an email link right now. The app's email service is limited to approved test addresses.";
    case "over_email_send_rate_limit":
      return "The email sending limit was reached. Wait before requesting another link.";
    case "over_request_rate_limit":
      return "Too many requests. Wait a moment before trying again.";
  }

  if (/error sending .*email/i.test(message)) {
    return "The email service couldn't send an email link. Try again later.";
  }

  if (mode === "forgot-password") return message || "Couldn't request a password reset link. Try again.";
  return message || "Authentication failed. Try again.";
}

export default function Auth() {
  const location = useLocation();
  const [mode, setMode] = useState<AuthMode>(() =>
    new URLSearchParams(location.search).get("mode") === "forgot-password" ? "forgot-password" : "sign-in",
  );
  const isLogin = mode === "sign-in";
  const isForgotPassword = mode === "forgot-password";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [locationPromptOpen, setLocationPromptOpen] = useState(false);
  const [locationPromptMessage, setLocationPromptMessage] = useState<string | null>(null);
  const [emailTouched, setEmailTouched] = useState(false);
  const [resetCooldownEmail, setResetCooldownEmail] = useState<string | null>(null);
  const [resetRequested, setResetRequested] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [requestingLocation, setRequestingLocation] = useState(false);
  const { signIn, signUp } = useAuth();
  const navigate = useNavigate();
  const emailResult = emailAddressSchema.safeParse(email);
  const emailError = emailTouched && !emailResult.success ? emailResult.error.issues[0].message : null;
  const emailDomain = mode === "sign-up" && emailResult.success ? emailResult.data.split("@")[1].toLowerCase() : "";
  const domainCheck = useEmailDomainCheck(emailDomain);
  const domainInvalid = domainCheck.status === "invalid";
  const signupReady = mode !== "sign-up" || (emailResult.success && domainCheck.status === "valid");
  const resetCoolingDown = resetCooldownEmail === email.trim().toLowerCase();

  const markLocationPromptSeen = () => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(LOCATION_PROMPT_SEEN_KEY, "1");
  };

  const finishAuth = async () => {
    if (typeof window === "undefined") {
      navigateToApp();
      return;
    }

    if (window.localStorage.getItem(LOCATION_PROMPT_SEEN_KEY) === "1") {
      navigateToApp();
      return;
    }

    if (!("geolocation" in navigator)) {
      navigateToApp();
      return;
    }

    try {
      if ("permissions" in navigator && navigator.permissions?.query) {
        const permissionStatus = await navigator.permissions.query({
          name: "geolocation" as PermissionName,
        });

        if (permissionStatus.state !== "prompt") {
          navigateToApp();
          return;
        }
      }
    } catch {
      // Fall back to showing the prompt once when permission state can't be inspected.
    }

    setLocationPromptMessage(null);
    setLocationPromptOpen(true);
  };

  const navigateToApp = () => {
    setLocationPromptMessage(null);
    setLocationPromptOpen(false);
    navigate("/");
  };

  const handleSkipLocationPrompt = () => {
    markLocationPromptSeen();
    navigateToApp();
  };

  const handleEnableLocation = async () => {
    if (!("geolocation" in navigator)) {
      markLocationPromptSeen();
      toast.error(getGeolocationUnsupportedMessage("auth"));
      navigateToApp();
      return;
    }

    setLocationPromptMessage(null);
    setRequestingLocation(true);

    try {
      const position = await requestCurrentPosition(INITIAL_POSITION_OPTIONS);
      saveLastKnownLocation({
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        heading:
          typeof position.coords.heading === "number" && !Number.isNaN(position.coords.heading)
            ? position.coords.heading
            : 0,
        speed:
          typeof position.coords.speed === "number" && !Number.isNaN(position.coords.speed) && position.coords.speed > 0
            ? position.coords.speed * 3.6
            : 0,
        updatedAt: Date.now(),
      });
      markLocationPromptSeen();
      toast.success("Location enabled.");
      navigateToApp();
    } catch (error) {
      const locationRequestError = error as { code?: number; message?: string | null };
      const message = getGeolocationErrorMessage(locationRequestError, "auth");
      setLocationPromptMessage(message);

      if (locationRequestError.code === GEOLOCATION_PERMISSION_DENIED) {
        markLocationPromptSeen();
        toast.error(message);
        navigateToApp();
        return;
      }

      if (
        locationRequestError.code === GEOLOCATION_POSITION_UNAVAILABLE ||
        locationRequestError.code === GEOLOCATION_TIMEOUT
      ) {
        markLocationPromptSeen();
        toast.message("Location is still unavailable. You can try again from the convoy map.");
        navigateToApp();
        return;
      }

      toast.error(message);
    } finally {
      setRequestingLocation(false);
    }
  };

  useEffect(() => {
    if (!resetCooldownEmail) return;
    const timeout = window.setTimeout(() => setResetCooldownEmail(null), RESET_COOLDOWN_MS);
    return () => window.clearTimeout(timeout);
  }, [resetCooldownEmail]);

  const switchMode = (nextMode: AuthMode) => {
    setAuthError(null);
    setEmailTouched(false);
    setResetRequested(false);
    setPassword("");
    setShowPassword(false);
    setMode(nextMode);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || (isForgotPassword && resetCoolingDown)) return;
    setEmailTouched(true);
    if (!emailResult.success || !signupReady) return;
    const address = emailResult.data;
    setAuthError(null);
    setSubmitting(true);
    try {
      if (isForgotPassword) {
        setResetRequested(false);
        const { error } = await supabase.auth.resetPasswordForEmail(address, {
          redirectTo: new URL("/reset-password", window.location.origin).href,
        });
        if (error) throw error;
        setResetCooldownEmail(address.toLowerCase());
        setResetRequested(true);
      } else if (isLogin) {
        await signIn(address, password);
        toast.success("Welcome back!");
        await finishAuth();
      } else {
        await signUp(address, password, displayName);
        toast.success("Account created!");
        await finishAuth();
      }
    } catch (error) {
      setAuthError(getAuthFormError(error, mode));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setSubmitting(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/~oauth/complete` },
    });
    if (error) toast.error(error.message || "Google sign-in failed");
    setSubmitting(false);
  };

  const handleAppleLogin = async () => {
    setSubmitting(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "apple",
      options: { redirectTo: `${window.location.origin}/~oauth/complete` },
    });
    if (error) toast.error(error.message || "Apple sign-in failed");
    setSubmitting(false);
  };

  return (
    <div className="min-h-screen bg-background p-4">
      <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-8 py-8">
        <div className="w-full max-w-md space-y-8">
          {/* Logo */}
          <div className="text-center space-y-2">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary/10 mb-4">
              <Navigation className="w-8 h-8 text-primary" />
            </div>
            <h1 className="text-3xl font-bold tracking-tight">Convoy</h1>
            <p className="text-muted-foreground">Navigate together, arrive together</p>
          </div>

          <Card className="border-border/50 shadow-lg">
            <CardHeader className="space-y-1 pb-4">
              <CardTitle className="text-xl">
                {isForgotPassword ? "Forgot password?" : isLogin ? "Sign in" : "Create account"}
              </CardTitle>
              <CardDescription>
                {isForgotPassword
                  ? "Enter your email to request a password reset link."
                  : isLogin
                    ? "Enter your credentials to access your convoys"
                    : "Your next trip starts here. Set up your driver profile."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {!isForgotPassword && (
                <div className="space-y-4">
                  {/* Social logins */}
                  <div className="grid grid-cols-2 gap-3">
                    <Button
                      variant="outline"
                      className="gap-2"
                      onClick={handleGoogleLogin}
                      disabled={submitting}
                    >
                      <svg className="w-4 h-4" viewBox="0 0 24 24">
                        <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4" />
                        <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                        <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                        <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                      </svg>
                      Google
                    </Button>
                    <Button
                      variant="outline"
                      className="gap-2"
                      onClick={handleAppleLogin}
                      disabled={submitting}
                    >
                      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
                      </svg>
                      Apple
                    </Button>
                  </div>

                  <div className="relative">
                    <div className="absolute inset-0 flex items-center">
                      <Separator className="w-full" />
                    </div>
                    <div className="relative flex justify-center text-xs uppercase">
                      <span className="bg-card px-2 text-muted-foreground">or continue with email</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Email form */}
              <form onSubmit={handleSubmit} className="space-y-5">
                {mode === "sign-up" && (
                  <div className="space-y-2">
                    <Label htmlFor="displayName">Display Name</Label>
                    <Input
                      id="displayName"
                      placeholder="What should we call you?"
                      className="h-12 rounded-xl"
                      autoComplete="nickname"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      required
                      disabled={submitting}
                    />
                  </div>
                )}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="email">Email</Label>
                    {mode === "sign-up" && domainCheck.status === "valid" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> Checked
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <Input
                      id="email"
                      type="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setAuthError(null);
                        setResetRequested(false);
                      }}
                      onBlur={() => setEmailTouched(true)}
                      aria-invalid={Boolean(emailError) || domainInvalid}
                      aria-describedby={emailError ? "email-error" : mode === "sign-up" ? "email-check" : undefined}
                      autoComplete="email"
                      autoCapitalize="none"
                      spellCheck={false}
                      disabled={submitting}
                      required
                      className={cn("h-12 rounded-xl pl-10 pr-11 transition-colors", {
                        "border-emerald-500/60 bg-emerald-500/[0.03] focus-visible:ring-emerald-500/30": domainCheck.status === "valid",
                        "border-destructive/60 focus-visible:ring-destructive/30": Boolean(emailError) || domainInvalid,
                      })}
                    />
                    <div className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center" aria-hidden="true">
                      {domainCheck.status === "checking" ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                        : domainCheck.status === "valid" ? <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                        : emailError || domainInvalid ? <CircleAlert className="h-4 w-4 text-destructive" /> : null}
                    </div>
                  </div>
                  {emailError ? (
                    <p id="email-error" role="alert" className="text-sm text-destructive">{emailError}</p>
                  ) : mode === "sign-up" ? (
                    <div id="email-check" role="status" aria-live="polite" className={cn("rounded-xl border px-3.5 py-3 text-xs leading-relaxed transition-colors", {
                      "border-border/60 bg-muted/30 text-muted-foreground": domainCheck.status === "idle" || domainCheck.status === "checking",
                      "border-emerald-500/20 bg-emerald-500/5 text-emerald-800 dark:text-emerald-200": domainCheck.status === "valid",
                      "border-destructive/20 bg-destructive/5 text-destructive": domainInvalid,
                      "border-amber-500/25 bg-amber-500/5 text-amber-800 dark:text-amber-200": domainCheck.status === "unavailable",
                    })}>
                      <p className="font-medium">
                        {domainCheck.status === "valid" ? "Email checks passed"
                          : domainCheck.status === "checking" ? "Checking email domain…"
                          : domainCheck.status === "invalid" ? domainCheck.reason === "not-found" ? "Email domain not found" : "This domain doesn't accept email"
                          : domainCheck.status === "unavailable" ? "We couldn't check this domain"
                          : "A quick check. No verification email."}
                      </p>
                      <p className="mt-0.5 opacity-80 break-words">
                        {domainCheck.status === "valid" ? `The format looks right and ${emailDomain} has mail records. This doesn't verify the individual inbox.`
                          : domainCheck.status === "checking" ? "Looking for mail records. This usually takes a moment."
                          : domainInvalid ? "Check the part after @ for a typo, or use another email address."
                          : domainCheck.status === "unavailable" ? "Check your connection and retry before creating your account."
                          : "We'll check the format and mail domain as you type."}
                      </p>
                      {domainCheck.status === "unavailable" && (
                        <button type="button" onClick={domainCheck.retry} className="mt-2 inline-flex min-h-8 items-center gap-1.5 rounded-md font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <RotateCw className="h-3.5 w-3.5" aria-hidden="true" /> Retry email check
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
                {!isForgotPassword && (
                  <div className="space-y-2">
                    <Label htmlFor="password">Password</Label>
                    <div className="relative">
                      <Input
                        id="password"
                        type={showPassword ? "text" : "password"}
                        placeholder="Enter your password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete={isLogin ? "current-password" : "new-password"}
                        disabled={submitting}
                        required
                        minLength={6}
                        className="h-12 rounded-xl pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute inset-y-0 right-2 flex items-center text-muted-foreground hover:text-foreground"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}
                {authError && <p role="alert" className="text-sm text-destructive">{authError}</p>}
                {isForgotPassword && resetRequested && (
                  <p role="status" className="text-sm text-muted-foreground">
                    If an account exists for this email, look for a password reset link in your inbox or spam folder.
                  </p>
                )}
                <Button type="submit" className="h-12 w-full gap-2 rounded-xl font-semibold shadow-sm" disabled={submitting || !signupReady || (isForgotPassword && resetCoolingDown)}>
                  {isForgotPassword
                    ? submitting ? "Requesting link..." : resetCoolingDown ? "Try again in a minute" : "Send reset link"
                    : submitting ? "Loading..." : isLogin ? "Sign In" : domainCheck.status === "checking" ? "Checking email…" : "Create Account"}
                  {!submitting && mode === "sign-up" && signupReady && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
                </Button>
              </form>

              <div className="flex flex-col items-center gap-3 text-center">
                {isLogin && (
                  <button
                    type="button"
                    className="text-sm font-medium text-primary hover:underline"
                    disabled={submitting}
                    onClick={() => switchMode("forgot-password")}
                  >
                    Forgot password?
                  </button>
                )}
                <button
                  type="button"
                  className="text-sm text-muted-foreground hover:text-foreground transition-colors"
                  disabled={submitting}
                  onClick={() => switchMode(isLogin ? "sign-up" : "sign-in")}
                >
                  {isLogin
                    ? "Don't have an account? Sign up"
                    : isForgotPassword
                      ? "Back to sign in"
                      : "Already have an account? Sign in"}
                </button>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="w-full space-y-6">
          <div className="grid gap-6 pt-2 sm:grid-cols-3">
            <div className="space-y-2 text-center">
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10">
                <Route className="w-6 h-6 text-primary" />
              </div>
              <h3 className="font-semibold">Shared Routes</h3>
              <p className="text-sm text-muted-foreground">
                Leader sets the destination, everyone follows the same route
              </p>
            </div>
            <div className="space-y-2 text-center">
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/10">
                <Users className="w-6 h-6 text-accent" />
              </div>
              <h3 className="font-semibold">Live Tracking</h3>
              <p className="text-sm text-muted-foreground">
                See every member&apos;s position, speed, and status in real time
              </p>
            </div>
            <div className="space-y-2 text-center">
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/10">
                <Zap className="w-6 h-6 text-destructive" />
              </div>
              <h3 className="font-semibold">Smart Alerts</h3>
              <p className="text-sm text-muted-foreground">
                Off-route warnings, regroup calls, and gap alerts keep everyone safe
              </p>
            </div>
          </div>

          <MapExamplesSection />
        </div>
      </div>

      <AlertDialog open={locationPromptOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Turn on location?</AlertDialogTitle>
            <AlertDialogDescription>
              Location helps Convoy show your live position, speed, and regroup alerts once you join a trip.
            </AlertDialogDescription>
            {locationPromptMessage && (
              <p className="text-sm text-amber-600">{locationPromptMessage}</p>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={handleSkipLocationPrompt} disabled={requestingLocation}>
              Maybe later
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleEnableLocation()} disabled={requestingLocation}>
              {requestingLocation ? "Enabling..." : "Turn on location"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
