# Welcome My ConvoyApp

## Account creation

Signup checks the email address format and creates a signed-in session without a
verification email. Format validation does not prove mailbox existence or ownership.
In the hosted Supabase project's **Authentication → Sign In / Providers**, turn
off **Confirm email** for this flow. The app reports an error instead of claiming
signup succeeded if Supabase does not return a session.

## Password recovery

The sign-in screen includes **Forgot password?**. Supabase sends the recovery email,
then redirects the user to `/reset-password` to choose and confirm a new password.

In Supabase **Authentication → URL Configuration → Redirect URLs**, allow
`https://<your-app-domain>/reset-password` and the corresponding local development
URL (for example, `http://localhost:8080/reset-password`). Configure email delivery
for the project, and keep the reset-password email template's confirmation link
pointing to `{{ .ConfirmationURL }}` so Supabase verifies the token before redirecting.
See the [Supabase password recovery documentation](https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail).

Run `npm test` and `npm run build` to check the app. Tests mock Supabase; to verify
delivery, request a reset for a test account, open the email link, save a new
password, then sign out and sign in with it. Also check that an expired link offers
another reset request.
