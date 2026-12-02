import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Eye, EyeOff, Navigation } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function ResetPassword() {
  const location = useLocation();
  const [checking, setChecking] = useState(true);
  const [hasSession, setHasSession] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const params = new URLSearchParams(location.search);
  const fragment = new URLSearchParams(location.hash.slice(1));
  const invalidLink = [params, fragment].some((values) => values.has("error") || values.has("error_code"));

  useEffect(() => {
    let active = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setHasSession(Boolean(session));
    });

    // getSession waits for Supabase to finish processing the recovery URL.
    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (active) setHasSession(!sessionError && Boolean(data.session));
    }).catch(() => {
      if (active) setHasSession(false);
    }).finally(() => {
      if (active) setChecking(false);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting || checking || !hasSession || invalidLink || complete) return;
    setError(null);
    if (password.length < 6) {
      setError("Use at least 6 characters for your new password.");
      return;
    }
    if (password !== confirmation) {
      setError("Passwords don't match. Enter the same password in both fields.");
      return;
    }

    setSubmitting(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setPassword("");
      setConfirmation("");
      setComplete(true);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Couldn't update your password. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-background px-4 py-12">
      <div className="mx-auto w-full max-w-md space-y-8">
        <div className="text-center space-y-2">
          <div className="inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 mb-4">
            <Navigation className="h-8 w-8 text-primary" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight">Convoy</h1>
          <p className="text-muted-foreground">Navigate together, arrive together</p>
        </div>
        <Card className="border-border/50 shadow-lg">
          <CardHeader>
            <CardTitle>{complete ? "Password updated" : "Reset password"}</CardTitle>
            <CardDescription>
              {complete ? "Use your new password the next time you sign in." : "Choose a new password for your account."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {complete ? (
              <div className="space-y-4">
                <p role="status" className="text-sm">Your password has been updated successfully.</p>
                <Button asChild className="w-full"><Link to="/">Continue to Convoy</Link></Button>
              </div>
            ) : checking ? (
              <p role="status" className="text-sm text-muted-foreground">Checking your reset link...</p>
            ) : invalidLink || !hasSession ? (
              <div className="space-y-4">
                <p role="alert" className="text-sm text-destructive">
                  This reset link is invalid or has expired. Request a new link to reset your password.
                </p>
                <Button asChild className="w-full"><Link to="/login?mode=forgot-password">Request a new reset link</Link></Button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="new-password">New password</Label>
                  <div className="relative">
                    <Input id="new-password" type={showPassword ? "text" : "password"} autoComplete="new-password"
                      value={password} onChange={(event) => setPassword(event.target.value)}
                      minLength={6} required disabled={submitting} className="pr-10" aria-describedby="password-hint" />
                    <button type="button" onClick={() => setShowPassword((visible) => !visible)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute inset-y-0 right-2 flex items-center text-muted-foreground hover:text-foreground">
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <p id="password-hint" className="text-xs text-muted-foreground">Use at least 6 characters.</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="confirm-password">Confirm new password</Label>
                  <Input id="confirm-password" type={showPassword ? "text" : "password"} autoComplete="new-password"
                    value={confirmation} onChange={(event) => setConfirmation(event.target.value)}
                    minLength={6} required disabled={submitting} />
                </div>
                {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
                <Button type="submit" className="w-full" disabled={submitting}>
                  {submitting ? "Updating password..." : "Update password"}
                </Button>
              </form>
            )}
            {!complete && <Link to="/login" className="block text-center text-sm text-muted-foreground hover:text-foreground">Back to sign in</Link>}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
