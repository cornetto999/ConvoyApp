import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildNavigationPath, OFF_ROUTE_METERS, projectRouteProgress } from "@/lib/convoy-navigation";
import { isRoutingFix, type ConvoyFix, type Coordinate } from "@/lib/convoy-position";
import { remainingVia, REROUTE_RETRY_MS, updateDeviation, type Deviation } from "@/lib/convoy-rerouting";
import { fetchDrivingRoutes, type RouteOption } from "@/lib/convoy-routing";

export type RerouteStatus = "idle" | "recalculating" | "offline" | "failed";
type Options = {
  route: RouteOption | null;
  destination: Coordinate | null;
  fix: ConvoyFix | null;
  via: Coordinate | null;
  enabled: boolean;
  online: boolean;
  onRoute: (route: RouteOption, origin: Coordinate, via: Coordinate | null) => void;
};

export function useAutomaticRerouting(options: Options): RerouteStatus {
  const { route, destination, fix, via, enabled, online } = options;
  const path = useMemo(() => route?.mode === "routed" ? buildNavigationPath(route) : null, [route]);
  const latest = useRef({ ...options, path });
  latest.current = { ...options, path };
  const evidence = useRef<Deviation | null>(null);
  const request = useRef<AbortController | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const retryAt = useRef(0);
  const failures = useRef(0);
  const [status, setStatus] = useState<RerouteStatus>("idle");

  const cancel = useCallback(() => {
    request.current?.abort();
    request.current = null;
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }, []);

  const attempt = useCallback(function attempt() {
    const current = latest.current;
    if (!current.enabled || !current.path || !current.destination || !evidence.current?.confirmed
      || !isRoutingFix(current.fix) || request.current) return;
    if (!current.online) { setStatus("offline"); return; }
    const wait = retryAt.current - Date.now();
    if (wait > 0) {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(attempt, wait);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    const origin = { lat: current.fix.lat, lng: current.fix.lng };
    const waypoint = remainingVia(current.path, origin, current.via);
    setStatus("recalculating");
    void fetchDrivingRoutes(origin, current.destination, controller.signal, false, waypoint ?? undefined)
      .then(({ routes }) => {
        if (controller.signal.aborted || request.current !== controller) return;
        request.current = null;
        const next = routes[0];
        const latestFix = latest.current.fix;
        const nextPath = next?.mode === "routed" ? buildNavigationPath(next) : null;
        const usable = nextPath && isRoutingFix(latestFix)
          && projectRouteProgress(nextPath, origin).offRouteMeters <= OFF_ROUTE_METERS
          && projectRouteProgress(nextPath, latestFix).offRouteMeters <= OFF_ROUTE_METERS;
        if (usable && latest.current.enabled && latest.current.online
          && latest.current.path === current.path && latest.current.destination?.lat === current.destination?.lat
          && latest.current.destination?.lng === current.destination?.lng) {
          evidence.current = null;
          retryAt.current = 0;
          failures.current = 0;
          setStatus("idle");
          current.onRoute(next, origin, waypoint);
          return;
        }
        failures.current += 1;
        const delay = Math.min(60_000, REROUTE_RETRY_MS * 2 ** (failures.current - 1));
        retryAt.current = Date.now() + delay;
        setStatus("failed");
        timer.current = window.setTimeout(attempt, delay);
      }).catch(() => {
        if (controller.signal.aborted || request.current !== controller) return;
        request.current = null;
        retryAt.current = Date.now() + REROUTE_RETRY_MS;
        setStatus("failed");
        timer.current = window.setTimeout(attempt, REROUTE_RETRY_MS);
      });
  }, []);

  useEffect(() => {
    cancel();
    evidence.current = null;
    retryAt.current = 0;
    failures.current = 0;
    setStatus("idle");
    return cancel;
  }, [cancel, path, destination?.lat, destination?.lng, via?.lat, via?.lng, enabled]);

  useEffect(() => {
    if (!online) {
      cancel();
      if (evidence.current?.confirmed) setStatus("offline");
    } else if (evidence.current?.confirmed) {
      attempt();
    }
  }, [online, cancel, attempt]);

  useEffect(() => {
    const target = latest.current.destination;
    if (!enabled || !path || !target || !isRoutingFix(fix)) {
      cancel();
      evidence.current = null;
      setStatus("idle");
      return;
    }
    evidence.current = updateDeviation(evidence.current, fix, path, target);
    if (!evidence.current?.confirmed) {
      cancel();
      retryAt.current = 0;
      failures.current = 0;
      setStatus("idle");
      return;
    }
    if (!online) { setStatus("offline"); return; }
    attempt();
  }, [enabled, path, destination?.lat, destination?.lng, fix, online, cancel, attempt]);

  return status;
}
