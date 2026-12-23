import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { LngLatBounds } from "maplibre-gl";
import { ArrowLeft, CloudDownload, LocateFixed, MapPin, Route, Trash2, WifiOff } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useConnectionStatus } from "@/hooks/use-connection-status";
import { useOfflineShellReady } from "@/hooks/use-offline-shell-ready";
import { useConvoyPosition } from "@/hooks/use-convoy-position";
import { Button } from "@/components/ui/button";
import { ConvoyTurnBanner } from "@/components/ConvoyTurnBanner";
import {
  Map as AppMap, MapControls, MapMarker, MapRoute, MarkerContent, type MapRef,
} from "@/components/ui/map";
import { isRoutingFix } from "@/lib/convoy-position";
import { formatDistance } from "@/lib/convoy-routing";
import { offlineMapStyles } from "@/lib/offline-map-style";
import { deleteOfflineTrip, getOfflineOwner, getOfflineTrip, listOfflineTrips, type OfflineTrip } from "@/lib/offline-trips";

function useOfflineAccount() {
  const { user, loading } = useAuth();
  const connection = useConnectionStatus();
  const owner = user?.id ?? (!loading && connection !== "online" ? getOfflineOwner() : null);
  return { owner, connection, loading: loading || connection === "checking" };
}

export function OfflineTrips() {
  const { owner, connection, loading } = useOfflineAccount();
  const shellReady = useOfflineShellReady();
  const [trips, setTrips] = useState<OfflineTrip[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let canceled = false;
    setLoaded(false);
    setTrips([]);
    setError(null);
    if (!owner) { setLoaded(true); return; }
    void listOfflineTrips(owner).then((items) => {
      if (!canceled) { setTrips(items); setLoaded(true); }
    }).catch(() => {
      if (!canceled) { setError("Device storage could not be opened."); setLoaded(true); }
    });
    return () => { canceled = true; };
  }, [owner]);

  const remove = async (trip: OfflineTrip) => {
    if (!owner || !window.confirm(`Remove the saved route to ${trip.destination.name} from this device?`)) return;
    try {
      await deleteOfflineTrip(owner, trip.id);
      setTrips((previous) => previous.filter((item) => item.id !== trip.id));
    } catch { setError("The saved route could not be removed."); }
  };

  return (
    <main className="min-h-screen bg-background px-4 py-6 text-foreground">
      <div className="mx-auto max-w-2xl space-y-5">
        <header className="flex items-center gap-3">
          <Button asChild variant="ghost" size="icon"><Link to="/" aria-label="Home"><ArrowLeft className="size-5" /></Link></Button>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold">Saved offline routes</h1>
            <p className="text-sm text-muted-foreground">Routes are saved automatically on this device.</p>
          </div>
        </header>
        <div className="flex items-start gap-3 rounded-xl border bg-card p-4 text-sm">
          {connection === "offline" || connection === "limited"
            ? <WifiOff className="mt-0.5 size-5 shrink-0 text-amber-500" />
            : <CloudDownload className="mt-0.5 size-5 shrink-0 text-primary" />}
          <div>
            <p className="font-medium">{connection === "online" ? "Connected" : connection === "checking" ? "Checking connection" : "Offline or limited connection"}</p>
            <p className="text-muted-foreground">{shellReady ? "The app is ready to reopen offline."
              : "Keep this tab open. Offline reopening is not ready on this build or browser."}</p>
            <p className="mt-1 text-xs text-muted-foreground">Saved routes include the route line and turns. Live members, new routes and map streets need a connection.</p>
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {(loading || !loaded) ? <p role="status" className="text-sm text-muted-foreground">Loading saved routes…</p>
          : !owner ? <p className="text-sm text-muted-foreground">Sign in while connected to see routes saved to your account.</p>
          : !trips.length ? <p className="text-sm text-muted-foreground">No routes saved yet. Calculate a driving route while connected to save it here.</p>
          : <ul className="space-y-2">
            {trips.map((trip) => (
              <li key={trip.id} className="flex items-center gap-2 rounded-xl border bg-card p-3">
                <Link to={`/offline/${trip.id}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg hover:bg-muted">
                  <Route className="size-5 shrink-0 text-primary" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{trip.destination.name}</span>
                    <span className="block text-xs text-muted-foreground">{trip.convoyName} · {formatDistance(trip.route.distance)} · {new Date(trip.savedAt).toLocaleDateString()}</span>
                  </span>
                </Link>
                <Button variant="ghost" size="icon" aria-label={`Remove route to ${trip.destination.name}`} onClick={() => void remove(trip)}>
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
          </ul>}
      </div>
    </main>
  );
}

export function OfflineTripMap() {
  const { tripId } = useParams<{ tripId: string }>();
  const { owner, connection, loading } = useOfflineAccount();
  const navigate = useNavigate();
  const [result, setResult] = useState<{ owner: string; id: string; trip: OfflineTrip | null } | null>(null);
  useEffect(() => {
    let canceled = false;
    if (!owner || !tripId) return;
    void getOfflineTrip(owner, tripId).then((trip) => {
      if (!canceled) setResult({ owner, id: tripId, trip });
    }).catch(() => { if (!canceled) setResult({ owner, id: tripId, trip: null }); });
    return () => { canceled = true; };
  }, [owner, tripId]);
  const trip = result?.owner === owner && result?.id === tripId ? result.trip : null;
  const { fix, stale, retry, phase } = useConvoyPosition(Boolean(trip));
  const liveFix = !stale && isRoutingFix(fix) ? fix : null;
  const [map, setMap] = useState<MapRef | null>(null);
  const [following, setFollowing] = useState(true);
  const [basemapUnavailable, setBasemapUnavailable] = useState(false);

  useEffect(() => {
    if (connection !== "online") { setBasemapUnavailable(false); return; }
    if (!map) return;
    const onError = ({ error }: { error: Error & { url?: string } }) => {
      const detail = `${error?.message ?? ""} ${error?.url ?? ""}`;
      if (/cartocdn\.com/i.test(detail) || (!map.isStyleLoaded() && /failed to fetch|networkerror/i.test(detail))) {
        setBasemapUnavailable(true);
      }
    };
    map.on("error", onError);
    return () => { map.off("error", onError); };
  }, [connection, map]);

  const overview = () => {
    if (!map || !trip) return;
    const bounds = trip.route.coordinates.reduce((current, point) => current.extend(point), new LngLatBounds());
    map.fitBounds(bounds, { padding: 55, maxZoom: 16, duration: 600 });
  };
  useEffect(() => {
    if (!map || !trip) return;
    const frame = () => {
      const bounds = trip.route.coordinates.reduce((current, point) => current.extend(point), new LngLatBounds());
      map.fitBounds(bounds, { padding: 55, maxZoom: 16, duration: 0 });
    };
    if (map.loaded()) frame();
    else map.once("load", frame);
    const pause = ({ originalEvent }: { originalEvent?: Event }) => { if (originalEvent) setFollowing(false); };
    map.on("movestart", pause);
    return () => { map.off("load", frame); map.off("movestart", pause); };
  }, [map, trip]);
  useEffect(() => {
    if (map && liveFix && following) {
      map.easeTo({ center: [liveFix.lng, liveFix.lat], zoom: Math.max(15, map.getZoom()), duration: 450 });
    }
  }, [map, liveFix, following]);

  if (!trip) return (
    <main className="min-h-screen space-y-3 p-6">
      <Link to="/offline" className="inline-flex items-center gap-2 text-sm"><ArrowLeft className="size-4" /> Saved routes</Link>
      <p role="status">{loading || (owner && !result) ? "Loading saved route…" : "This saved route is unavailable for this account."}</p>
    </main>
  );
  const start = trip.route.coordinates[0];
  const end = trip.route.coordinates[trip.route.coordinates.length - 1];
  return (
    <main className="flex h-[calc(100dvh-4rem)] min-h-0 flex-col bg-background">
      <header className="flex shrink-0 items-center gap-3 border-b bg-card p-3">
        <Button asChild size="sm" variant="ghost"><Link to="/offline" aria-label="Saved routes" title="Saved routes">
          <ArrowLeft className="size-5" /><span className="hidden sm:inline">Saved routes</span>
        </Link></Button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-semibold">{trip.destination.name}</h1>
          <p className="text-xs text-muted-foreground">Saved route · {formatDistance(trip.route.distance)}</p>
        </div>
        {connection === "online" && <Button size="sm" variant="outline" onClick={() => navigate(`/convoy/${trip.convoyId}/map`)}>Live map</Button>}
      </header>
      <div className="relative min-h-0 flex-1">
        <AppMap ref={setMap} className="absolute inset-0"
          styles={connection === "online" && !basemapUnavailable ? undefined : offlineMapStyles} center={start} zoom={14}>
          <MapRoute id="saved" coordinates={trip.route.coordinates} color="#6366f1" width={7} interactive={false} />
          <MapMarker longitude={start[0]} latitude={start[1]}><MarkerContent>
            <span className="rounded-full bg-primary px-2 py-1 text-xs font-bold text-primary-foreground">Start</span>
          </MarkerContent></MapMarker>
          <MapMarker longitude={end[0]} latitude={end[1]}><MarkerContent>
            <MapPin className="size-7 fill-red-500 text-white drop-shadow" />
          </MarkerContent></MapMarker>
          {liveFix && <MapMarker longitude={liveFix.lng} latitude={liveFix.lat}><MarkerContent>
            <span className="block size-5 rounded-full border-2 border-white bg-blue-500 shadow-lg" />
          </MarkerContent></MapMarker>}
          <MapControls position="bottom-left" showZoom showCompass />
          <div className="absolute left-3 top-3 z-30 flex gap-1 rounded-xl border bg-card p-1 shadow">
            <Button size="icon" variant={following && liveFix ? "secondary" : "ghost"} aria-label={liveFix ? "Follow my location" : "Enable GPS"}
              title={liveFix ? "Follow my location" : "Enable GPS"} disabled={phase === "requesting"}
              onClick={() => { setFollowing(true); if (!liveFix) retry.current(); }}><LocateFixed className="size-5" /></Button>
            <Button size="icon" variant="ghost" aria-label="Show entire route" title="Show entire route"
              onClick={() => { setFollowing(false); overview(); }}><Route className="size-5" /></Button>
          </div>
          <ConvoyTurnBanner route={trip.route} position={liveFix ?? (stale ? fix : null)} speedKph={liveFix?.speed ?? null}
            locationStale={Boolean(stale && fix)}
            offline={connection !== "online" || basemapUnavailable} is3D={false} onPlanRoute={() => navigate("/offline")} />
          <div className="absolute right-3 top-3 z-20 max-w-[50%] rounded-lg border bg-card/95 px-2 py-1 text-right text-xs text-muted-foreground">
            {connection !== "online" || basemapUnavailable ? "Route-only view" : "Saved route"} · {liveFix ? "GPS active" : "GPS needed"}
            {basemapUnavailable && connection === "online" && <button type="button" className="ml-2 underline"
              onClick={() => setBasemapUnavailable(false)}>Retry map</button>}
          </div>
        </AppMap>
      </div>
      <footer className="shrink-0 border-t bg-card px-3 py-2 text-xs text-muted-foreground">
        {connection === "online" && !basemapUnavailable
          ? "This route is saved on this device. Open the live map to see convoy members."
          : "Live roads and convoy members are unavailable in route-only view."}{" "}
        <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
      </footer>
    </main>
  );
}
