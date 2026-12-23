import { isRoutingFix, type ConvoyFix, type Coordinate } from "./convoy-position";
import { projectRouteProgress, type NavigationPath } from "./convoy-navigation";
import { haversineMeters } from "./convoy-routing";

export type Deviation = {
  firstTimestamp: number;
  lastTimestamp: number;
  count: number;
  confirmed: boolean;
};

export const REROUTE_RETRY_MS = 15_000;
const MIN_DEVIATION_METERS = 50;
const CONFIRM_MS = 5_000;
const ARRIVAL_METERS = 35;

/** Require several fresh fixes outside the route before requesting new directions. */
export function updateDeviation(
  previous: Deviation | null,
  fix: ConvoyFix,
  path: NavigationPath,
  destination: Coordinate,
  now = Date.now(),
): Deviation | null {
  if (!isRoutingFix(fix, now) || !path.coordinates.length
    || haversineMeters(fix, destination) <= ARRIVAL_METERS) return null;
  const { offRouteMeters } = projectRouteProgress(path, fix);
  if (offRouteMeters <= Math.max(MIN_DEVIATION_METERS, fix.accuracy * 1.5)) return null;
  if (previous && fix.timestamp <= previous.lastTimestamp) return previous;
  const firstTimestamp = previous?.firstTimestamp ?? fix.timestamp;
  const count = (previous?.count ?? 0) + 1;
  return {
    firstTimestamp, lastTimestamp: fix.timestamp, count,
    confirmed: count >= 3 && fix.timestamp - firstTimestamp >= CONFIRM_MS,
  };
}

/** Retain a user-pinned road only while it is still ahead on the current route. */
export function remainingVia(path: NavigationPath, fix: Coordinate, via: Coordinate | null): Coordinate | null {
  if (!via) return null;
  const current = projectRouteProgress(path, fix);
  const waypoint = projectRouteProgress(path, via);
  return waypoint.offRouteMeters <= 150 && waypoint.meters > current.meters + 40 ? via : null;
}
