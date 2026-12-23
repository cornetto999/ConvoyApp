import { isValidCoordinate, type Coordinate } from "./convoy-position";

export type RouteCoordinate = [number, number];
export type RouteManeuver = {
  type: string;
  modifier?: string;
  name?: string;
  exit?: number;
  offsetMeters: number;
};
export type RouteOption = {
  coordinates: RouteCoordinate[];
  duration: number;
  distance: number;
  mode: "routed" | "direct";
  maneuvers?: RouteManeuver[];
};

const UNAVAILABLE = "Driving directions are unavailable right now.";
const NO_ROUTE = "No driving route connects these points. Try a starting point or entrance near a road.";

export function sameRoutePoint(a: Coordinate | null | undefined, b: Coordinate | null | undefined) {
  return a?.lat === b?.lat && a?.lng === b?.lng;
}

function parseManeuvers(value: unknown, distance: number): RouteManeuver[] | undefined {
  if (!Array.isArray(value) || !value.length) return undefined;
  let previousOffset = 0;
  const maneuvers: RouteManeuver[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return undefined;
    const { type, modifier, name, exit, offsetMeters } = item as Record<string, unknown>;
    if (typeof type !== "string" || !type || type.length > 40
      || typeof offsetMeters !== "number" || !Number.isFinite(offsetMeters)
      || offsetMeters < previousOffset || offsetMeters > distance + 1) return undefined;
    maneuvers.push({
      type,
      offsetMeters: Math.min(offsetMeters, distance),
      ...(typeof modifier === "string" && modifier.length <= 40 ? { modifier } : {}),
      ...(typeof name === "string" && name ? { name: name.slice(0, 150) } : {}),
      ...(typeof exit === "number" && Number.isInteger(exit) && exit > 0 && exit <= 20 ? { exit } : {}),
    });
    previousOffset = offsetMeters;
  }
  return maneuvers;
}

function readOsrmManeuvers(legs: unknown, distance: number): RouteManeuver[] | undefined {
  if (!Array.isArray(legs) || !legs.length) return undefined;
  const maneuvers: RouteManeuver[] = [];
  let offsetMeters = 0;
  let previousArrivalBearing: number | undefined;
  for (const [legIndex, leg] of legs.entries()) {
    if (!leg || !Array.isArray(leg.steps)) return undefined;
    for (const step of leg.steps) {
      if (!step || !step.maneuver || typeof step.distance !== "number"
        || !Number.isFinite(step.distance) || step.distance < 0) return undefined;
      const { exit, bearing_after: after, bearing_before: before } = step.maneuver;
      let { type, modifier } = step.maneuver;
      // OSRM starts each leg with "depart", even when the waypoint requires a turn.
      if (type === "depart" && legIndex > 0 && Number.isFinite(previousArrivalBearing) && Number.isFinite(after)) {
        const angle = ((after - previousArrivalBearing + 540) % 360) - 180;
        const magnitude = Math.abs(angle);
        if (magnitude >= 30) {
          type = "turn";
          const side = angle > 0 ? "right" : "left";
          modifier = magnitude >= 165 ? "uturn" : magnitude < 55 ? `slight ${side}`
            : magnitude >= 135 ? `sharp ${side}` : side;
        }
      }
      if (type === "arrive" && Number.isFinite(before)) previousArrivalBearing = before;
      if (type !== "arrive" || legIndex === legs.length - 1) {
        maneuvers.push({ type, modifier, exit, name: step.name, offsetMeters: Math.min(offsetMeters, distance) });
      }
      offsetMeters += step.distance;
    }
  }
  if (Math.abs(offsetMeters - distance) > Math.max(10, distance * 0.01)) return undefined;
  return parseManeuvers(maneuvers, distance);
}

export function parseDrivingRoute(value: unknown): RouteOption | null {
  if (!value || typeof value !== "object") return null;
  const { coordinates, duration, distance, maneuvers } = value as Record<string, unknown>;
  if (!Array.isArray(coordinates) || coordinates.length < 2
    || !coordinates.every((point) => Array.isArray(point) && point.length === 2 && isValidCoordinate(point[1], point[0]))
    || typeof distance !== "number" || !Number.isFinite(distance) || distance < 0
    || typeof duration !== "number" || !Number.isFinite(duration) || duration < 0) return null;
  const parsedManeuvers = parseManeuvers(maneuvers, distance);
  return { coordinates, duration, distance, mode: "routed", ...(parsedManeuvers ? { maneuvers: parsedManeuvers } : {}) };
}

export function sameRoute(a: RouteOption | null | undefined, b: RouteOption | null | undefined) {
  if (!a || !b || a.mode !== b.mode || a.coordinates.length !== b.coordinates.length) return false;
  return a === b || a.coordinates.every(([lng, lat], index) => {
    const point = b.coordinates[index];
    return lng === point[0] && lat === point[1];
  });
}

export async function fetchDrivingRoutes(
  origin: Coordinate,
  destination: Coordinate,
  signal: AbortSignal,
  alternatives = false,
  via?: Coordinate,
): Promise<{ routes: RouteOption[]; message: string | null }> {
  if (signal.aborted) return { routes: [], message: UNAVAILABLE };

  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(abort, 12_000);
  try {
    const points = via ? [origin, via, destination] : [origin, destination];
    const endpoints = points.map(({ lng, lat }) => `${lng},${lat}`).join(";");
    const params = new URLSearchParams({
      overview: "full",
      geometries: "geojson",
      steps: "true",
      alternatives: alternatives && !via ? "3" : "false",
      radiuses: points.map(() => "150").join(";"),
    });
    const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${endpoints}?${params}`, {
      signal: controller.signal,
    });
    const data = await response.json() as {
      code?: string;
      waypoints?: { distance: number }[];
      routes?: { geometry?: { coordinates: RouteCoordinate[] }; distance: number; duration: number; legs?: unknown }[];
    };
    if (data.code === "NoRoute" || data.code === "NoSegment") return { routes: [], message: NO_ROUTE };
    if (!response.ok || data.code !== "Ok" || !Array.isArray(data.routes)) {
      return { routes: [], message: UNAVAILABLE };
    }

    const routes: RouteOption[] = [];
    for (const result of data.routes) {
      const route = parseDrivingRoute({
        coordinates: result?.geometry?.coordinates,
        distance: result?.distance,
        duration: result?.duration,
        maneuvers: readOsrmManeuvers(result?.legs, result?.distance),
      });
      if (route && !routes.some((previous) => sameRoute(previous, route))) routes.push(route);
    }
    if (!routes.length) return { routes: [], message: UNAVAILABLE };

    return {
      routes,
      message: Array.isArray(data.waypoints) && data.waypoints.some((waypoint) => waypoint?.distance > 40)
        ? "A route pin snapped to a nearby road. Check the pins and use an entrance for a closer match."
        : null,
    };
  } catch {
    return { routes: [], message: UNAVAILABLE };
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
  }
}

export function haversineMeters(a: Coordinate, b: Coordinate) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinLat = Math.sin((lat2 - lat1) / 2);
  const sinLon = Math.sin(toRad(b.lng - a.lng) / 2);
  const arc = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(arc, 1)));
}

export function formatDuration(seconds: number) {
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

export function formatDistance(meters: number) {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}
