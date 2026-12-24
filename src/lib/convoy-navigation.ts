import type { Coordinate } from "./convoy-position";
import { formatDistance, haversineMeters, type RouteCoordinate, type RouteManeuver, type RouteOption } from "./convoy-routing";

const EARTH_RADIUS = 6_371_000;
export const OFF_ROUTE_METERS = 75;
const TURN_PASSED_METERS = 12;

export type NavigationPath = {
  coordinates: RouteCoordinate[];
  cumulative: number[];
  length: number;
  distance: number;
};

export type RouteProgress = { meters: number; offRouteMeters: number };
export type TurnKind = "left" | "right" | "slight-left" | "slight-right" | "uturn" | "roundabout" | "straight" | "arrival";
export type TurnGuidance = {
  kind: TurnKind;
  instruction: string;
  street?: string;
  turnDistance: number;
  remainingDistance: number;
  status: "preview" | "live" | "off-route" | "arrived";
};

function longitudeDelta(from: number, to: number) {
  return ((to - from + 540) % 360) - 180;
}

export function buildNavigationPath(route: RouteOption): NavigationPath {
  const cumulative = [0];
  let length = 0;
  for (let i = 1; i < route.coordinates.length; i++) {
    const [aLng, aLat] = route.coordinates[i - 1];
    const [bLng, bLat] = route.coordinates[i];
    length += haversineMeters({ lat: aLat, lng: aLng }, { lat: bLat, lng: bLng });
    cumulative.push(length);
  }
  return { coordinates: route.coordinates, cumulative, length, distance: route.distance };
}

/** Return the section ahead of the current position for an in-progress route. */
export function remainingRouteCoordinates(path: NavigationPath, progressMeters: number): RouteCoordinate[] {
  if (path.coordinates.length < 2) return path.coordinates;
  if (progressMeters <= 0 || path.distance <= 0) return path.coordinates;

  const progress = Math.min(progressMeters, path.distance) / path.distance * path.length;
  if (progress >= path.length) return [path.coordinates[path.coordinates.length - 1]];

  let segment = 1;
  while (segment < path.cumulative.length - 1 && path.cumulative[segment] <= progress) segment += 1;
  const segmentLength = path.cumulative[segment] - path.cumulative[segment - 1];
  const fraction = segmentLength > 0 ? (progress - path.cumulative[segment - 1]) / segmentLength : 0;
  const start = path.coordinates[segment - 1];
  const end = path.coordinates[segment];
  const longitudeDelta = ((end[0] - start[0] + 540) % 360) - 180;
  const longitude = ((start[0] + longitudeDelta * fraction + 180) % 360 + 360) % 360 - 180;
  const position: RouteCoordinate = [longitude, start[1] + (end[1] - start[1]) * fraction];
  return [position, ...path.coordinates.slice(segment)];
}

/** Project a GPS fix onto the route, using the last progress to resolve nearby crossings. */
export function projectRouteProgress(
  path: NavigationPath,
  position: Coordinate,
  previous?: { position: Coordinate; meters: number },
): RouteProgress {
  const scale = EARTH_RADIUS * Math.PI / 180;
  const longitudeScale = scale * Math.cos(position.lat * Math.PI / 180);
  const travelled = previous ? haversineMeters(previous.position, position) : 0;
  let bestScore = Infinity;
  let bestDistance = Infinity;
  let bestAlong = 0;
  for (let i = 1; i < path.coordinates.length; i++) {
    const [aLng, aLat] = path.coordinates[i - 1];
    const [bLng, bLat] = path.coordinates[i];
    const ax = longitudeDelta(position.lng, aLng) * longitudeScale;
    const ay = (aLat - position.lat) * scale;
    const dx = longitudeDelta(aLng, bLng) * longitudeScale;
    const dy = (bLat - aLat) * scale;
    const squaredLength = dx * dx + dy * dy;
    const fraction = squaredLength ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / squaredLength)) : 0;
    const x = ax + fraction * dx;
    const y = ay + fraction * dy;
    const distanceSquared = x * x + y * y;
    const along = path.cumulative[i - 1] + fraction * (path.cumulative[i] - path.cumulative[i - 1]);
    const meters = path.length ? along / path.length * path.distance : 0;
    const backwards = previous ? Math.max(0, previous.meters - meters - 25) : 0;
    const forwards = previous ? Math.max(0, meters - previous.meters - travelled - 80) : 0;
    const score = distanceSquared + backwards * backwards + forwards * forwards;
    if (score < bestScore) {
      bestScore = score;
      bestDistance = Math.sqrt(distanceSquared);
      bestAlong = meters;
    }
  }
  return { meters: bestAlong, offRouteMeters: bestDistance };
}

function ordinal(value: number) {
  const remainder = value % 100;
  const suffix = remainder >= 11 && remainder <= 13 ? "th"
    : value % 10 === 1 ? "st" : value % 10 === 2 ? "nd" : value % 10 === 3 ? "rd" : "th";
  return `${value}${suffix}`;
}

function describeManeuver(maneuver: RouteManeuver): Pick<TurnGuidance, "kind" | "instruction" | "street"> | null {
  const { type, modifier, name, exit } = maneuver;
  const street = name || undefined;
  if (type === "arrive") return { kind: "arrival", instruction: "Arrive at destination" };
  if (["roundabout", "rotary", "roundabout turn"].includes(type)) {
    return { kind: "roundabout", instruction: exit ? `Take the ${ordinal(exit)} exit` : "Enter the roundabout", street };
  }
  if (!["turn", "end of road", "fork", "continue", "merge", "on ramp", "off ramp"].includes(type)) return null;
  if (modifier === "uturn") return { kind: "uturn", instruction: "Make a U-turn", street };
  if (modifier?.includes("left") || modifier?.includes("right")) {
    const side = modifier.includes("left") ? "left" : "right";
    if (type === "fork") return { kind: side, instruction: `Keep ${side}`, street };
    if (type === "off ramp") return { kind: side, instruction: `Exit ${side}`, street };
    if (type === "merge" || type === "on ramp") return { kind: side, instruction: `Merge ${side}`, street };
    if (modifier.startsWith("slight")) return { kind: `slight-${side}`, instruction: `Bear ${side}`, street };
    return { kind: side, instruction: `Turn ${side}`, street };
  }
  if (type === "merge" || type === "on ramp") return { kind: "straight", instruction: "Merge ahead", street };
  if (type === "off ramp") return { kind: "straight", instruction: "Take the exit", street };
  return null;
}

export function getTurnGuidance(
  route: RouteOption,
  progress: RouteProgress | null,
  position?: Coordinate,
): TurnGuidance | null {
  if (route.mode !== "routed" || !route.maneuvers?.length) return null;
  const meters = Math.max(0, Math.min(route.distance, progress?.meters ?? 0));
  const remainingDistance = Math.max(0, route.distance - meters);
  if (progress && progress.offRouteMeters > OFF_ROUTE_METERS) {
    return { kind: "straight", instruction: "Off route", turnDistance: 0, remainingDistance, status: "off-route" };
  }
  const last = route.coordinates[route.coordinates.length - 1];
  if (position && last && remainingDistance <= 25
    && haversineMeters(position, { lng: last[0], lat: last[1] }) <= 25) {
    return { kind: "arrival", instruction: "You have arrived", turnDistance: 0, remainingDistance, status: "arrived" };
  }
  for (const maneuver of route.maneuvers) {
    if (maneuver.offsetMeters < meters - TURN_PASSED_METERS) continue;
    const description = describeManeuver(maneuver);
    if (!description) continue;
    return {
      ...description,
      turnDistance: Math.max(0, maneuver.offsetMeters - meters),
      remainingDistance,
      status: position ? "live" : "preview",
    };
  }
  return {
    kind: "arrival", instruction: "Continue to destination", turnDistance: remainingDistance,
    remainingDistance, status: position ? "live" : "preview",
  };
}

export function formatTurnDistance(meters: number) {
  if (meters < 15) return "Now";
  if (meters < 100) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  if (meters < 1000) return formatDistance(Math.round(meters / 10) * 10);
  return formatDistance(meters);
}
