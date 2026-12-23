# Welcome My ConvoyApp

## Account creation

Signup checks the email address format and the domain's mail records before creating
an account, without sending a verification email. The field shows checking, passed,
invalid-domain, and retry states. Only the domain is sent to `/api/email-domain`,
which uses server-side DNS; the full email address is not sent to this endpoint. MX records are checked first, with A/AAAA
fallback where permitted; domains declaring null MX are rejected. Lookup failures
require retrying before signup. These checks do not prove that an individual
mailbox exists or who owns it, and are client-side input checks, not an authorization
boundary. The endpoint runs in Vite development/preview and as a Vercel Function
in production. Other hosts must provide the same endpoint; a static-only upload
of `dist` does not include it. See the [null MX specification](https://www.rfc-editor.org/rfc/rfc7505).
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

## Appearance

The appearance control offers Auto, Light, and Dark across the app. Auto is the
default: dark from 6 PM until 6 AM using the device's local clock. Open pages
switch at the time boundary and recheck on focus/wake. Manual choices persist
on the device and sync between tabs; select Auto to restore the schedule.

## Location on phones

Open the deployed Convoy address over HTTPS in Safari, Chrome, or the Home Screen
web app. On the convoy map, tap **Enable location** and choose **Allow** when the
device asks. Turn on
the phone's Location Services and allow location for the site if access was
previously blocked. In iPhone Safari, open **Page Menu → Website Settings →
Location** and choose **Ask** or **Allow**. Check **Settings → Privacy & Security
→ Location Services** if needed. The map's location panel offers another request
after changing the setting. Browsers may decline to show a new prompt after a
previous denial until the user changes the site setting.
If the Home Screen app still cannot get a location, try the same site directly
in Safari and check Location Services. Return to the Home Screen app and request
location again. Permission behavior can differ between the two views.

An HTTP address on a local network cannot request location on a phone. The
`localhost` exception applies to the device running the server, so opening a
computer's LAN address on the phone still needs a trusted HTTPS address. An
embedded browser may also block location. Open the page directly in Safari or
Chrome in that case.

## Offline routes

While connected, calculate a driving route in a convoy map. The selected route
and its turn instructions are saved automatically on this device. Open **Offline
routes** from the home screen or the map to revisit saved trips. Recent place
searches are also available without a connection. Up to 20 routes and 40 searches
are kept per account. Signing out clears that account's saved routes and searches
from the device.

When the connection drops, the open map keeps the planned route and uses GPS for
turn guidance. A route-only view replaces street tiles when they are unavailable.
Live convoy positions, new driving directions, rerouting and terrain estimates
require a connection. The app resumes live updates when it reconnects and the
session is still valid. GPS availability and background operation depend on the
device and browser. Keep the navigation tab open and check the GPS status.

For offline reopening, load the **production build** online first and check that
**Offline routes** says the app is ready to reopen offline. Service workers require
HTTPS or localhost and are not enabled in the Vite development server. Browser
storage can be cleared or evicted by the device. CARTO street tiles are not bulk
downloaded. Full offline street maps would require a data source and distribution
terms that permit offline map packs. See [CARTO's basemap terms](https://www.carto.com/legal/basemap-terms/index.html).

## 3D View in Convoy

Open a convoy map and select **3D View** beside Members View and Speed Clusters.
The current center and zoom stay in place, even without GPS or a route.
Use **Zoom to buildings** for street detail. Select a building, road, place
or map point to inspect it. Open **3D Layers** for visibility, orbit, camera
reset, and fallback height. Right-drag to turn and tilt, or use two fingers.
Use the app's Light and Dark controls for day and night. **2D View** returns to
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

## Turn and terrain guidance

The convoy turn banner shows the next maneuver and distance remaining. On routed
trips it also estimates sustained climbs and descents from
[Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on AWS.
See the [terrain data attributions](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)
for the underlying sources, including USGS data.
Global SRTM and GMTED2010 elevation data are courtesy of the U.S. Geological Survey.

Terrain is sampled along the route in 100 m intervals. The banner looks for
consistent changes over at least 400 m for steep slopes or 800 m for long
slopes. It can also warn about sharp turns and suggest reducing speed using
available GPS speed. These are estimates and advisory thresholds. Terrain can
differ from the road, especially on bridges, in tunnels, or where elevation
coverage is coarse. The banner does not provide posted speed limits or replace
road signs and local conditions. If terrain tiles are unavailable, turn guidance
continues without the slope estimate.

### Optional Gitagum planning map

The separate planning page at `/geomapperph` uses the local GIS project.
It opens in 2D. The barangay selector covers 11 areas. The December 14, 2026
export contains 227 usable, distinct footprints in Poblacion and 12 records
without usable polygons. None has a recorded height or floor count. The
inventory is partial and includes reviewed imagery traces. Compare density
counts one interior point per footprint in each 150 m radius circle, independent
of zoom. Empty areas indicate missing coverage. Do not interpret them as vacant.

The project road network contains 134 features and 91 junctions with at least
three connected arms at shared vertices. The road file has no measured widths
or bridge heights. Line widths use class defaults. Road centerlines intersect six
source footprints and two pairs of original footprints overlap by more than
1 m². The exporter preserves those coordinates for review. The boundaries and
building geometry use WGS 84 / UTM zone 51N (EPSG:32651). The supplied road
file declares that CRS but stores longitude and latitude. The exporter checks
its extent before accepting those ordinates. MapLibre consumes WGS 84 GeoJSON
in longitude, latitude order and renders in Web Mercator.

To refresh the web assets with GDAL, Shapely 2.1+ and pyproj, run

```sh
python3 scripts/export_geomapper.py \
  "$HOME/TrainingOne_GIS/06_Exports/Annotated_20261214/Gitagum_Poblacion_Buildings.gpkg" \
  "$HOME/boundaries.gpkg" "$HOME/gitagumroad.gpkg"
npm test
npm run build
```

The exporter reads the GeoPackages without editing them. It writes an allowlist
of map attributes and geometry to `public/geomapperph`. The files are public
when hosted. Review distribution rights before publishing a refreshed export.
Sources include Gitagum QGIS building-use and boundary layers, project roads,
manual imagery traces and reviewed Microsoft Global ML Building Footprints
([CDLA Permissive 2.0](https://cdla.dev/permissive-2-0/)). CARTO and OpenStreetMap
supply geographic context. The planning map omits the basemap building layer
to avoid a second set of overlapping polygons.
