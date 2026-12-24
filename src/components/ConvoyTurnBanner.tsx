import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, ArrowUp, ArrowUpLeft, ArrowUpRight, CornerUpLeft, CornerUpRight,
  MapPin, Navigation, RotateCcw, RotateCw, TrendingDown, TrendingUp, X,
} from "lucide-react";
import type { Coordinate } from "@/lib/convoy-position";
import { formatDistance, type RouteOption } from "@/lib/convoy-routing";
import {
  buildNavigationPath, formatTurnDistance, getTurnGuidance, OFF_ROUTE_METERS,
  projectRouteProgress, type NavigationPath, type RouteProgress, type TurnKind,
} from "@/lib/convoy-navigation";
import {
  findSharpTurn, findTerrainAdvisory, loadTerrainProfile, shouldReduceSpeed, terrainWindow,
  type TerrainSample,
} from "@/lib/convoy-terrain";
import type { RerouteStatus } from "@/hooks/use-automatic-rerouting";

const TURN_ICONS = {
  left: CornerUpLeft, right: CornerUpRight, "slight-left": ArrowUpLeft,
  "slight-right": ArrowUpRight, uturn: RotateCcw, roundabout: RotateCw,
  straight: ArrowUp, arrival: MapPin,
} satisfies Record<TurnKind, typeof ArrowUp>;

type Props = {
  route: RouteOption | null;
  position: Coordinate | null;
  speedKph?: number | null;
  offline?: boolean;
  locationStale?: boolean;
  rerouteStatus?: RerouteStatus;
  updatedRoute?: boolean;
  is3D: boolean;
  locationPromptVisible?: boolean;
  onPlanRoute: () => void;
  onStopNavigation?: () => void;
};

type Match = { path: NavigationPath; position: Coordinate; progress: RouteProgress };

export function ConvoyTurnBanner({
  route, position, speedKph = null, offline = false, locationStale = false, rerouteStatus = "idle",
  updatedRoute = false, is3D, locationPromptVisible = false, onPlanRoute,
  onStopNavigation,
}: Props) {
  const path = useMemo(() => route?.mode === "routed" && route.maneuvers?.length
    ? buildNavigationPath(route) : null, [route]);
  const previousMatch = useRef<Match | null>(null);
  const [match, setMatch] = useState<Match | null>(null);
  const [terrain, setTerrain] = useState<{ path: NavigationPath; anchor: number; samples: TerrainSample[] } | null>(null);
  const lat = position?.lat;
  const lng = position?.lng;

  useEffect(() => {
    if (!path || lat === undefined || lng === undefined) {
      previousMatch.current = null;
      setMatch(null);
      return;
    }
    const fix = { lat, lng };
    const previous = previousMatch.current?.path === path ? previousMatch.current : null;
    const progress = projectRouteProgress(path, fix, previous
      ? { position: previous.position, meters: previous.progress.meters } : undefined);
    const next = { path, position: fix, progress };
    if (progress.offRouteMeters <= OFF_ROUTE_METERS) previousMatch.current = next;
    setMatch(next);
  }, [path, lat, lng]);

  const currentMatch = match?.path === path ? match : null;
  const guidance = route && (!position || currentMatch)
    ? getTurnGuidance(route, position ? currentMatch.progress : null, position ?? undefined) : null;
  const progress = position ? currentMatch?.progress.meters ?? 0 : 0;
  const anchor = !offline && path && guidance && guidance.status !== "off-route" && guidance.status !== "arrived"
    ? Math.floor(progress / 1000) * 1000 : null;

  useEffect(() => {
    if (!path || anchor === null) return;
    const controller = new AbortController();
    let retry: number | undefined;
    const load = () => {
      const { start, end } = terrainWindow(anchor, path.distance);
      void loadTerrainProfile(path, start, end, controller.signal).then((samples) => {
        if (!controller.signal.aborted) setTerrain({ path, anchor, samples });
      }).catch(() => {
        if (!controller.signal.aborted && retry === undefined) retry = window.setTimeout(load, 5000);
      });
    };
    load();
    return () => { controller.abort(); window.clearTimeout(retry); };
  }, [path, anchor]);

  const slope = terrain?.path === path && terrain?.anchor === anchor
    ? findTerrainAdvisory(terrain.samples, progress) : null;
  const sharp = route && guidance && guidance.status !== "off-route" && guidance.status !== "arrived"
    ? findSharpTurn(route, progress, speedKph) : null;
  const reduceSpeed = !locationStale && shouldReduceSpeed(sharp, slope, speedKph);
  const placement = `absolute left-3 ${onStopNavigation ? "top-3" : locationPromptVisible ? "top-32" : "top-20"} z-20 ${is3D && !onStopNavigation ? "w-[min(20rem,calc(100%-4.75rem))]" : "w-[min(24rem,calc(100%-1.5rem))]"}`;
  const stopButton = onStopNavigation && <button type="button" aria-label="Stop navigation"
    onClick={onStopNavigation}
    className="pointer-events-auto ml-auto flex size-9 shrink-0 items-center justify-center rounded-full border border-border/70 bg-background/70 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
    <X className="size-4" aria-hidden="true" />
  </button>;
  const rerouteMessage = rerouteStatus === "recalculating" ? "Recalculating route…"
    : rerouteStatus === "offline" ? "Offline · showing last route"
    : rerouteStatus === "failed" ? "Couldn't update route · retrying" : null;
  const rerouteNotice = rerouteMessage && <p role="status"
    className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
    {rerouteStatus === "recalculating" ? <RotateCw className="size-4 shrink-0 animate-spin motion-reduce:animate-none" />
      : <AlertTriangle className="size-4 shrink-0" />}{rerouteMessage}
  </p>;

  if (!guidance) {
    if (path && position && !currentMatch) return <div aria-label="Turn guidance"
      className={`${placement} flex items-center gap-2 rounded-xl border bg-card/95 p-3 text-sm font-medium text-foreground shadow-lg backdrop-blur-md`}>
      <Navigation className="size-4 shrink-0 text-primary" aria-hidden="true" />
      <span role="status" className="min-w-0 flex-1">Finding your position on the route…</span>
      {stopButton}
    </div>;
    if (rerouteNotice) return <div className={`${placement} flex items-center gap-2 rounded-xl border bg-card/95 p-3 shadow-lg`}>
      <div className="min-w-0 flex-1">{rerouteNotice}</div>{stopButton}
    </div>;
    return (
      <div className={placement}>
        <button type="button" onClick={onPlanRoute}
          className="flex max-w-full items-center gap-2 rounded-xl border bg-card/95 px-3 py-2 text-left text-xs font-medium text-foreground shadow-md backdrop-blur-md hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Navigation className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0 flex-1">{route ? "Turn guidance unavailable" : "Plan a route for turn guidance"}</span>
          {stopButton}
        </button>
      </div>
    );
  }

  const Icon = TURN_ICONS[guidance.kind];
  const announcement = [
    guidance.instruction,
    locationStale && "GPS signal lost. Showing last position",
    slope && `Estimated ${slope.steep ? "steep" : "long"} ${slope.kind}`,
    sharp && "Sharp turn ahead",
    reduceSpeed && "Reduce speed",
  ].filter(Boolean).join(". ");
  return (
    <section aria-label="Turn guidance" className={`${placement} pointer-events-none rounded-2xl border bg-card/95 p-2.5 text-foreground shadow-lg backdrop-blur-md`}>
      <span className="sr-only" role="status">{announcement}</span>
      <div className="flex items-center gap-2.5">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <Icon className="size-6" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-tight">{guidance.instruction}</p>
          {guidance.street && <p className="truncate text-xs text-muted-foreground">{guidance.street}</p>}
          {guidance.status === "off-route" && <p className="text-xs text-muted-foreground">
            {offline ? "Reconnect to recalculate" : rerouteMessage ? "Updating directions" : "Checking your position"}
          </p>}
        </div>
        {guidance.status !== "off-route" && guidance.status !== "arrived" && (
          <span className="shrink-0 text-sm font-bold tabular-nums">{formatTurnDistance(guidance.turnDistance)}</span>
        )}
        {stopButton}
      </div>
      <p className="mt-1.5 pl-0.5 text-[11px] text-muted-foreground">
        {locationStale ? "Last GPS position · " : updatedRoute ? "Updated route · "
          : guidance.status === "preview" ? "Route preview · " : ""}
        {guidance.status === "off-route" ? "Outside the planned route" : `${formatDistance(guidance.remainingDistance)} left`}
      </p>
      {rerouteNotice}
      {(slope || sharp) && (
        <div className="mt-2 space-y-1 border-t border-border/70 pt-2">
          {slope && (
            <div className="flex items-center gap-1.5 text-xs font-medium">
              {slope.kind === "downhill"
                ? <TrendingDown className="size-4 shrink-0 text-amber-500" aria-hidden="true" />
                : <TrendingUp className="size-4 shrink-0 text-primary" aria-hidden="true" />}
              <span>{slope.steep ? "Steep" : "Long"} {slope.kind}
                {slope.startMeters > progress + 15 ? ` in ${formatTurnDistance(slope.startMeters - progress)}` : ""}
              </span>
              <span className="ml-auto shrink-0 text-muted-foreground">~{Math.round(slope.gradePercent)}%</span>
            </div>
          )}
          {sharp && (
            <div className="flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              <span>{reduceSpeed && <><strong>Reduce speed</strong> · </>}
                Sharp turn {sharp.distance < 15 ? "now" : `in ${formatTurnDistance(sharp.distance)}`}</span>
            </div>
          )}
          {reduceSpeed && !sharp && (
            <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" /> Reduce speed
            </p>
          )}
          {slope && (
            <p className="text-[10px] text-muted-foreground">
              Terrain estimate · <a className="pointer-events-auto underline" target="_blank" rel="noreferrer"
                href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md"
                title="Mapzen terrain sources. Road grades can differ on bridges and tunnels.">Mapzen data</a>
            </p>
          )}
        </div>
      )}
    </section>
  );
}
