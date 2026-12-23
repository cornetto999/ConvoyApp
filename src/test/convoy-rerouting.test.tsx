import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAutomaticRerouting } from "@/hooks/use-automatic-rerouting";
import { buildNavigationPath } from "@/lib/convoy-navigation";
import type { ConvoyFix } from "@/lib/convoy-position";
import { remainingVia, REROUTE_RETRY_MS, updateDeviation } from "@/lib/convoy-rerouting";
import { fetchDrivingRoutes, type RouteOption } from "@/lib/convoy-routing";

vi.mock("@/lib/convoy-routing", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/convoy-routing")>(),
  fetchDrivingRoutes: vi.fn(),
}));

const start = 1_800_000_000_000;
const destination = { lat: 0, lng: 0.01 };
const route: RouteOption = {
  mode: "routed", coordinates: [[0, 0], [0.005, 0], [0.01, 0]], distance: 1112, duration: 120,
};
const detour: RouteOption = {
  mode: "routed", coordinates: [[0.001, 0.001], [0.006, 0.001], [0.01, 0]], distance: 1100, duration: 100,
};
const fix = (timestamp: number, lat = 0.001, lng = 0.001): ConvoyFix => ({
  lat, lng, timestamp, accuracy: 8, speed: null, heading: null,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(start);
  vi.mocked(fetchDrivingRoutes).mockReset();
});
afterEach(() => { vi.useRealTimers(); });

describe("automatic route diversion detection", () => {
  it("ignores noise, duplicates, stale fixes and arrival, and confirms sustained deviation", () => {
    const path = buildNavigationPath(route);
    expect(updateDeviation(null, fix(start, 0.0002), path, destination)).toBeNull();
    let evidence = updateDeviation(null, fix(start), path, destination);
    expect(evidence?.confirmed).toBe(false);
    expect(updateDeviation(evidence, fix(start), path, destination)).toEqual(evidence);
    vi.setSystemTime(start + 2500);
    evidence = updateDeviation(evidence, fix(start + 2500), path, destination);
    vi.setSystemTime(start + 5000);
    evidence = updateDeviation(evidence, fix(start + 5000), path, destination);
    expect(evidence?.confirmed).toBe(true);
    expect(updateDeviation(evidence, fix(start + 5000, 0), path, destination)).toBeNull();
    expect(updateDeviation(evidence, fix(start - 31_000), path, destination)).toBeNull();
    expect(updateDeviation(evidence, fix(start + 5000, 0.0001, 0.01), path, destination)).toBeNull();
  });

  it("keeps a pinned waypoint only while it is ahead on the route", () => {
    const path = buildNavigationPath(route);
    const via = { lat: 0, lng: 0.005 };
    expect(remainingVia(path, { lat: 0, lng: 0.002 }, via)).toEqual(via);
    expect(remainingVia(path, { lat: 0, lng: 0.007 }, via)).toBeNull();
    expect(remainingVia(path, { lat: 0, lng: 0.002 }, { lat: 1, lng: 0.005 })).toBeNull();
  });
});

describe("automatic rerouting", () => {
  it("requests directions from the latest GPS fix and applies the new route", async () => {
    let resolve!: (value: { routes: RouteOption[]; message: null }) => void;
    vi.mocked(fetchDrivingRoutes).mockReturnValue(new Promise(done => { resolve = done; }));
    const onRoute = vi.fn();
    const options = { route, destination, via: null, enabled: true, online: true, onRoute };
    const { result, rerender } = renderHook(props => useAutomaticRerouting(props),
      { initialProps: { ...options, fix: fix(start) } });
    act(() => { vi.setSystemTime(start + 2500); rerender({ ...options, fix: fix(start + 2500) }); });
    expect(fetchDrivingRoutes).not.toHaveBeenCalled();
    act(() => { vi.setSystemTime(start + 5000); rerender({ ...options, fix: fix(start + 5000) }); });
    expect(result.current).toBe("recalculating");
    expect(fetchDrivingRoutes).toHaveBeenCalledOnce();
    expect(vi.mocked(fetchDrivingRoutes).mock.calls[0][0]).toEqual({ lat: 0.001, lng: 0.001 });
    expect(vi.mocked(fetchDrivingRoutes).mock.calls[0][1]).toEqual(destination);
    expect(onRoute).not.toHaveBeenCalled();
    await act(async () => { resolve({ routes: [detour], message: null }); });
    expect(onRoute).toHaveBeenCalledWith(detour, { lat: 0.001, lng: 0.001 }, null);
  });

  it("keeps the old route offline, retries failures with backoff, and cancels when back on route", async () => {
    vi.mocked(fetchDrivingRoutes).mockResolvedValue({ routes: [], message: "Unavailable" });
    const onRoute = vi.fn();
    const options = { route, destination, via: null, enabled: true, online: false, onRoute };
    const { result, rerender } = renderHook(props => useAutomaticRerouting(props),
      { initialProps: { ...options, fix: fix(start) } });
    act(() => { vi.setSystemTime(start + 2500); rerender({ ...options, fix: fix(start + 2500) }); });
    act(() => { vi.setSystemTime(start + 5000); rerender({ ...options, fix: fix(start + 5000) }); });
    expect(result.current).toBe("offline");
    expect(fetchDrivingRoutes).not.toHaveBeenCalled();
    await act(async () => { rerender({ ...options, online: true, fix: fix(start + 5000) }); });
    expect(result.current).toBe("failed");
    expect(fetchDrivingRoutes).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime(REROUTE_RETRY_MS); });
    expect(fetchDrivingRoutes).toHaveBeenCalledTimes(2);
    act(() => { rerender({ ...options, online: true, fix: fix(Date.now(), 0) }); });
    expect(result.current).toBe("idle");
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(fetchDrivingRoutes).toHaveBeenCalledTimes(2);
    expect(onRoute).not.toHaveBeenCalled();
  });

  it("ignores a response after the destination changes", async () => {
    let resolve!: (value: { routes: RouteOption[]; message: null }) => void;
    vi.mocked(fetchDrivingRoutes).mockReturnValue(new Promise(done => { resolve = done; }));
    const onRoute = vi.fn();
    const options = { route, destination, via: null, enabled: true, online: true, onRoute };
    const { rerender } = renderHook(props => useAutomaticRerouting(props),
      { initialProps: { ...options, fix: fix(start) } });
    act(() => { vi.setSystemTime(start + 2500); rerender({ ...options, fix: fix(start + 2500) }); });
    act(() => { vi.setSystemTime(start + 5000); rerender({ ...options, fix: fix(start + 5000) }); });
    const signal = vi.mocked(fetchDrivingRoutes).mock.calls[0][2];
    act(() => { rerender({ ...options, destination: { lat: 0, lng: 0.02 }, fix: fix(start + 5000) }); });
    expect(signal.aborted).toBe(true);
    await act(async () => { resolve({ routes: [detour], message: null }); });
    expect(onRoute).not.toHaveBeenCalled();
  });

  it("does not replace the route with directions snapped far from the driver", async () => {
    vi.mocked(fetchDrivingRoutes).mockResolvedValue({ routes: [route], message: null });
    const onRoute = vi.fn();
    const options = { route, destination, via: null, enabled: true, online: true, onRoute };
    const { result, rerender } = renderHook(props => useAutomaticRerouting(props),
      { initialProps: { ...options, fix: fix(start) } });
    act(() => { vi.setSystemTime(start + 2500); rerender({ ...options, fix: fix(start + 2500) }); });
    await act(async () => { vi.setSystemTime(start + 5000); rerender({ ...options, fix: fix(start + 5000) }); });
    expect(result.current).toBe("failed");
    expect(onRoute).not.toHaveBeenCalled();
  });
});
