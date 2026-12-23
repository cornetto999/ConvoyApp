import { useCallback, useEffect, useRef, useState } from "react";
import { LngLatBounds } from "maplibre-gl";
import { Clock, ExternalLink, Loader2, LocateFixed, Map as MapIcon, MapPin, Navigation, Route } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  Map as AppMap,
  MapControls,
  MapMarker,
  MapRoute,
  MarkerContent,
  MarkerPopup,
  type MapRef,
  useMap,
} from "@/components/ui/map";
import { useConvoyPosition } from "@/hooks/use-convoy-position";
import { isRoutingFix, type Coordinate } from "@/lib/convoy-position";
import { fetchDrivingRoutes, formatDistance, formatDuration, haversineMeters, type RouteOption } from "@/lib/convoy-routing";
import { offlineMapStyles } from "@/lib/offline-map-style";

type PreviewRoute = { origin: Coordinate; route: RouteOption };
const PREVIEW_REROUTE_METERS = 100;

function RouteOverlay({ origin, route, lat, lng }: PreviewRoute & Coordinate) {
  const { map, isStyleReady } = useMap();
  const hasFramedRoute = useRef(false);

  useEffect(() => {
    if (!map || !isStyleReady || hasFramedRoute.current) return;
    hasFramedRoute.current = true;
    const bounds = new LngLatBounds([origin.lng, origin.lat], [lng, lat]);
    route.coordinates.forEach((coordinate) => bounds.extend(coordinate));
    map.fitBounds(bounds, { padding: { top: 48, bottom: 44, left: 24, right: 48 }, maxZoom: 15, duration: 500 });
  }, [isStyleReady, lat, lng, map, origin, route.coordinates]);

  return (
    <>
      <MapRoute coordinates={route.coordinates} color="#3b82f6" width={5} opacity={1} interactive={false} />
      <MapMarker longitude={origin.lng} latitude={origin.lat}>
        <MarkerContent>
          <div className="size-4 rounded-full border-2 border-white bg-blue-600 shadow-md" />
        </MarkerContent>
        <MarkerPopup>Route starting point</MarkerPopup>
      </MapMarker>
    </>
  );
}

export function DestinationRoutePreview({
  lat, lng, address, plannerPath,
}: Coordinate & { address: string; plannerPath: string }) {
  const [routeOrigin, setRouteOrigin] = useState<Coordinate | null>(null);
  const [preview, setPreview] = useState<PreviewRoute | null>(null);
  const [calculating, setCalculating] = useState(false);
  const [routeMessage, setRouteMessage] = useState<string | null>(null);
  const [routeRetry, setRouteRetry] = useState(0);
  const [map, setMap] = useState<MapRef | null>(null);
  const [mapUnavailable, setMapUnavailable] = useState(false);
  const [mapLoaded, setMapLoaded] = useState(false);
  const configureDestinationPreview = useCallback((map: MapRef | null) => {
    setMap(map);
    map?.touchZoomRotate.disableRotation();
  }, []);
  const { fix, stale, permission, environmentError, phase, retry } = useConvoyPosition(true);
  const liveFix = !stale && isRoutingFix(fix) ? fix : null;

  useEffect(() => {
    const offline = () => setMapUnavailable(true);
    const online = () => { setMapLoaded(false); setMapUnavailable(false); };
    if (!navigator.onLine) offline();
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
    };
  }, []);

  useEffect(() => {
    if (!map) return;
    const resize = () => map.resize();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    observer?.observe(map.getContainer());
    const frame = window.requestAnimationFrame(resize);
    return () => { observer?.disconnect(); window.cancelAnimationFrame(frame); };
  }, [map]);

  useEffect(() => {
    if (!map || mapUnavailable) return;
    let loaded = false;
    const onError = ({ error }: { error: Error & { url?: string } }) => {
      const detail = `${error?.message ?? ""} ${error?.url ?? ""}`;
      if (!navigator.onLine || /basemaps\.cartocdn\.com\/gl\/.*style\.json/i.test(detail)) setMapUnavailable(true);
    };
    const onReady = () => {
      if (map.loaded()) { loaded = true; setMapLoaded(true); }
    };
    map.on("error", onError);
    map.on("idle", onReady);
    onReady();
    const timeout = window.setTimeout(() => { if (!loaded) setMapUnavailable(true); }, 30_000);
    return () => {
      map.off("error", onError);
      map.off("idle", onReady);
      window.clearTimeout(timeout);
    };
  }, [map, mapUnavailable]);

  useEffect(() => {
    if (!liveFix) return;
    setRouteOrigin((previous) => previous && haversineMeters(previous, liveFix) < PREVIEW_REROUTE_METERS
      ? previous
      : liveFix);
  }, [liveFix]);

  useEffect(() => {
    if (!routeOrigin) return;
    const controller = new AbortController();
    setCalculating(true);
    setRouteMessage(null);
    void fetchDrivingRoutes(routeOrigin, { lat, lng }, controller.signal).then(({ routes, message }) => {
      if (controller.signal.aborted) return;
      setPreview(routes[0] ? { origin: routeOrigin, route: routes[0] } : null);
      setRouteMessage(message);
      setCalculating(false);
    });
    return () => controller.abort();
  }, [lat, lng, routeOrigin, routeRetry]);

  const handleShowRoute = () => {
    if (!liveFix) {
      retry.current();
    } else {
      setRouteOrigin(liveFix);
      setRouteRetry((previous) => previous + 1);
    }
  };

  const findingLocation = !liveFix && (phase === "requesting" || phase === "locating" || phase === "retrying");
  let status = "Use your location to see a driving route.";
  if (calculating) status = "Calculating the driving route...";
  else if (!preview && routeMessage) status = routeMessage;
  else if (preview && !liveFix) status = "Showing the route from your last precise location.";
  else if (preview) status = "Driving route from your location";
  else if (permission === "denied") status = "Location access is blocked. Choose a starting point in the route planner.";
  else if (environmentError) status = environmentError;
  else if (phase === "requesting" && permission !== "granted") status = "Allow location access in your browser to continue.";
  else if (phase === "unavailable") status = "Your location is unavailable. Try again or choose a starting point.";
  else if (findingLocation) status = fix ? "Waiting for a more precise location..." : "Finding your location...";

  const directionsUrl = new URL("https://www.google.com/maps/dir/");
  directionsUrl.search = new URLSearchParams({
    api: "1",
    destination: `${lat},${lng}`,
    travelmode: "driving",
    dir_action: "navigate",
  }).toString();

  return (
    <div className="space-y-4">
      <div className="relative h-[clamp(16rem,36vw,25rem)] w-full overflow-hidden rounded-xl border bg-muted">
        <AppMap
          ref={configureDestinationPreview}
          className="absolute inset-0"
          styles={mapUnavailable ? offlineMapStyles : undefined}
          showLoadingIndicator={false}
          center={[lng, lat]}
          zoom={15}
          cooperativeGestures
          dragPan
          dragRotate={false}
          scrollZoom={false}
          doubleClickZoom={false}
          boxZoom={false}
          touchZoomRotate={{ around: "center" }}
          touchPitch={false}
          keyboard={false}
          attributionControl={{ compact: true }}
        >
          <MapMarker longitude={lng} latitude={lat} anchor="bottom">
            <MarkerContent>
              <div className="relative flex flex-col items-center" aria-hidden="true">
                <div className="relative flex size-11 items-center justify-center rounded-full border-[3px] border-white bg-primary text-primary-foreground shadow-lg">
                  <MapPin className="size-5" />
                </div>
                <div className="-mt-1.5 size-3 rotate-45 rounded-[2px] border-b-2 border-r-2 border-white bg-primary shadow-md" />
              </div>
            </MarkerContent>
            <MarkerPopup className="min-w-[180px]">
              <p className="font-semibold">Destination</p>
              <p className="text-xs text-muted-foreground">{address}</p>
            </MarkerPopup>
          </MapMarker>
          {preview && <RouteOverlay {...preview} lat={lat} lng={lng} />}
          <MapControls className="bottom-9 right-3" />
        </AppMap>
        <div role="status" className="pointer-events-none absolute left-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-full border bg-card/95 px-2.5 py-1 text-xs font-medium text-foreground shadow-sm">
          {!mapUnavailable && !mapLoaded ? <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />
            : <MapIcon className="size-3.5 text-primary" aria-hidden="true" />}
          {mapUnavailable ? "Route preview" : mapLoaded ? "Map preview" : "Loading map…"}
        </div>
        <Button type="button" variant="outline" size="icon" aria-label="Center on destination" title="Center on destination"
          className="absolute right-3 top-3 z-10 size-9 bg-card text-foreground shadow-sm hover:bg-muted hover:text-foreground"
          onClick={() => map?.easeTo({ center: [lng, lat], zoom: 15, bearing: 0, duration: 450 })}>
          <LocateFixed className="size-4" />
        </Button>
      </div>
      <div className="space-y-3">
        {mapUnavailable && <p role="status" className="text-sm text-muted-foreground">
          Street map unavailable. <button type="button" className="font-medium text-foreground underline"
            onClick={() => { setMapLoaded(false); setMapUnavailable(false); }}>Retry map</button>
        </p>}
        <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <span className="flex items-center gap-2 text-muted-foreground">
            {calculating || findingLocation ? <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              : <Route className="size-4 shrink-0 text-primary" aria-hidden="true" />}
            {status}
          </span>
          {preview && (
            <span className="inline-flex items-center gap-3">
              <span className="flex items-center gap-1.5 font-medium text-foreground">
                <MapIcon className="size-4 text-muted-foreground" aria-hidden="true" /> {formatDistance(preview.route.distance)}
              </span>
              <span className="flex items-center gap-1.5 font-medium text-foreground">
                <Clock className="size-4" aria-hidden="true" /> {formatDuration(preview.route.duration)}
              </span>
            </span>
          )}
        </div>
        {preview && routeMessage && <p className="text-xs text-muted-foreground">{routeMessage}</p>}
        <div className="flex flex-wrap gap-2 border-t pt-4">
          <Button size="sm" asChild className="gap-2">
            <Link to={plannerPath}><Navigation className="size-4" /> Open convoy map</Link>
          </Button>
          {!preview && !calculating && !findingLocation && !environmentError && (
            <Button size="sm" variant="outline" onClick={handleShowRoute}>
              <LocateFixed className="size-4" />
              {phase === "idle" && permission !== "denied" ? "Show my route" : "Try again"}
            </Button>
          )}
          <Button size="sm" variant="ghost" asChild className="text-muted-foreground hover:bg-muted hover:text-foreground">
            <a href={directionsUrl.href} target="_blank" rel="noreferrer" aria-label="Open Google Maps directions in a new tab">
              <ExternalLink className="size-4" /> Google Maps
            </a>
          </Button>
        </div>
      </div>
    </div>
  );
}
