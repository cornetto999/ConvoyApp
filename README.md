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

## 3D View in Convoy

Open a convoy map and select **3D View** beside Members View and Speed Clusters.
The current center and zoom stay in place, even without GPS or a route.
Use **Zoom to buildings** for street detail. Select a building, road, place
or map point to inspect it. Open **3D Layers** for visibility, orbit, camera
reset, and fallback height. Right-drag to turn and tilt, or use two fingers.
The map follows the current light or dark theme. **2D View** returns to
the normal map. Go uses the selected view. Route lines, cluster clicks, and
pin placement retain priority over inspecting the basemap.

This view reads the current CARTO vector tiles wherever the map travels.
Polygon availability, usable heights, names, crossing points, traffic signals
and use classifications vary by location and zoom. Missing attributes stay
unknown. Heights use positive recorded metres, then whole floors at 3.2 m
per floor, then a selectable estimate (6 m initially). The 3D layer uses the
same MapLibre instance as the route, with no new database tables or map key.
When enabled, terrain requests [Mapzen elevation tiles on AWS](https://registry.opendata.aws/terrain-tiles/)
with [source attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).
Shadows are a cartographic approximation. Use the original survey for measurements.
