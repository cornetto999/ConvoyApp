import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useConvoyPosition } from "@/hooks/use-convoy-position";
import { isRoutingFix } from "@/lib/convoy-position";
import { GEOLOCATION_MAX_RETRIES, GEOLOCATION_RETRY_DELAY_MS, GEOLOCATION_TIMEOUT } from "@/lib/geolocation";

function createPosition(accuracy: number): GeolocationPosition {
  return {
    timestamp: Date.now(),
    coords: {
      latitude: 8.48, longitude: 124.65, accuracy,
      altitude: null, altitudeAccuracy: null, speed: null, heading: null,
      toJSON: () => ({}),
    },
    toJSON: () => ({}),
  };
}

function setupBrowser(state: PermissionState) {
  const permission = Object.assign(new EventTarget(), { state });
  const geolocation = {
    getCurrentPosition: vi.fn<(success: PositionCallback, error: PositionErrorCallback, options: PositionOptions) => void>(),
    watchPosition: vi.fn<(success: PositionCallback, error: PositionErrorCallback, options: PositionOptions) => number>()
      .mockImplementation(() => geolocation.watchPosition.mock.calls.length),
    clearWatch: vi.fn(),
  };
  vi.stubGlobal("navigator", {
    geolocation,
    permissions: { query: vi.fn(async () => permission) },
  });
  return { geolocation, permission };
}

async function mountTracker() {
  const hook = renderHook(() => useConvoyPosition(true));
  await act(async () => {});
  return hook;
}

const timeout: GeolocationPositionError = {
  code: GEOLOCATION_TIMEOUT, message: "Timeout", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3,
};

describe("convoy location recovery", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("isSecureContext", true);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("waits for a click when permission is pending and upgrades a coarse fix through the watch", async () => {
    const { geolocation, permission } = setupBrowser("prompt");
    const { result } = await mountTracker();

    act(() => vi.advanceTimersByTime(60_000));
    expect(result.current.phase).toBe("idle");
    expect(result.current.attempt).toBe(0);
    expect(geolocation.watchPosition).not.toHaveBeenCalled();

    act(() => result.current.retry.current());
    expect(result.current.phase).toBe("requesting");
    const [success, , options] = geolocation.getCurrentPosition.mock.calls[0];
    expect(options.enableHighAccuracy).toBe(false);

    act(() => {
      permission.state = "granted";
      permission.dispatchEvent(new Event("change"));
    });
    expect(geolocation.watchPosition).not.toHaveBeenCalled();

    act(() => success(createPosition(300)));
    expect(isRoutingFix(result.current.fix)).toBe(false);
    expect(geolocation.watchPosition.mock.calls[0][2].enableHighAccuracy).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1);
      geolocation.watchPosition.mock.calls[0][0](createPosition(12));
    });
    expect(isRoutingFix(result.current.fix)).toBe(true);
    expect(result.current.phase).toBe("tracking");
  });

  it("finishes a silent permission request without starting automatic retries", async () => {
    const { geolocation } = setupBrowser("prompt");
    const { result } = await mountTracker();

    act(() => result.current.retry.current());
    act(() => vi.advanceTimersByTime(30_000));

    expect(result.current.phase).toBe("unavailable");
    expect(result.current.permission).toBe("prompt");
    expect(result.current.attempt).toBe(0);
    expect(geolocation.watchPosition).not.toHaveBeenCalled();
  });

  it("accepts permission and a position after a slow phone prompt", async () => {
    const { geolocation } = setupBrowser("prompt");
    const { result } = await mountTracker();
    act(() => result.current.retry.current());
    const [success] = geolocation.getCurrentPosition.mock.calls[0];
    act(() => vi.advanceTimersByTime(30_000));
    expect(result.current.phase).toBe("unavailable");
    act(() => success(createPosition(12)));
    expect(result.current.permission).toBe("granted");
    expect(result.current.phase).toBe("tracking");
    expect(geolocation.watchPosition).toHaveBeenCalledOnce();
  });

  it("requests location when the browser cannot query permission status", async () => {
    const { geolocation } = setupBrowser("prompt");
    vi.stubGlobal("navigator", { geolocation, permissions: { query: () => { throw new Error("Unsupported"); } } });
    const { result } = await mountTracker();
    act(() => result.current.retry.current());
    expect(geolocation.getCurrentPosition).toHaveBeenCalledOnce();
    expect(result.current.phase).toBe("requesting");
  });

  it("lets a user request location when a mobile browser initially reports denied", async () => {
    const { geolocation, permission } = setupBrowser("denied");
    const { result } = await mountTracker();
    expect(result.current.permission).toBe("unknown");
    expect(result.current.error).toBeNull();
    act(() => result.current.retry.current());
    expect(geolocation.getCurrentPosition).toHaveBeenCalledOnce();
    act(() => permission.dispatchEvent(new Event("change")));
    expect(result.current.phase).toBe("requesting");
    act(() => geolocation.getCurrentPosition.mock.calls[0][0](createPosition(12)));
    expect(result.current.permission).toBe("granted");
    expect(result.current.phase).toBe("tracking");
  });

  it("reports a native denial and allows another user-initiated request", async () => {
    const { geolocation } = setupBrowser("prompt");
    const { result } = await mountTracker();
    act(() => result.current.retry.current());
    act(() => geolocation.getCurrentPosition.mock.calls[0][1]({ ...timeout, code: 1 }));
    expect(result.current.permission).toBe("denied");
    act(() => result.current.retry.current());
    expect(result.current.phase).toBe("requesting");
    expect(result.current.permission).toBe("unknown");
    act(() => geolocation.getCurrentPosition.mock.calls[1][0](createPosition(12)));
    expect(result.current.phase).toBe("tracking");
  });

  it("stops tracking when an existing location grant is revoked", async () => {
    const { geolocation, permission } = setupBrowser("granted");
    const { result } = await mountTracker();
    expect(geolocation.watchPosition).toHaveBeenCalledOnce();
    act(() => {
      permission.state = "denied";
      permission.dispatchEvent(new Event("change"));
    });
    expect(result.current.permission).toBe("denied");
    expect(geolocation.clearWatch).toHaveBeenCalledOnce();
  });

  it("explains why a phone on an HTTP network address cannot request location", async () => {
    const { geolocation } = setupBrowser("prompt");
    vi.stubGlobal("isSecureContext", false);
    const { result } = await mountTracker();
    expect(result.current.environmentError).toContain("HTTPS");
    act(() => result.current.retry.current());
    expect(geolocation.getCurrentPosition).not.toHaveBeenCalled();
  });

  it("recovers when the browser rejects a location request synchronously", async () => {
    const { geolocation } = setupBrowser("prompt");
    geolocation.getCurrentPosition.mockImplementationOnce(() => { throw new Error("Unavailable"); });
    const { result } = await mountTracker();
    act(() => result.current.retry.current());
    expect(result.current.phase).toBe("unavailable");
    act(() => result.current.retry.current());
    expect(geolocation.getCurrentPosition).toHaveBeenCalledTimes(2);
    expect(result.current.phase).toBe("requesting");
  });

  it("stops restarting at the retry limit and accepts recovery from the last watch", async () => {
    const { geolocation } = setupBrowser("granted");
    const { result } = await mountTracker();

    for (let index = 0; index <= GEOLOCATION_MAX_RETRIES; index += 1) {
      act(() => geolocation.watchPosition.mock.calls[index][1](timeout));
      act(() => vi.advanceTimersByTime(GEOLOCATION_RETRY_DELAY_MS));
    }
    expect(result.current.phase).toBe("unavailable");
    expect(result.current.attempt).toBe(GEOLOCATION_MAX_RETRIES);
    expect(geolocation.watchPosition).toHaveBeenCalledTimes(GEOLOCATION_MAX_RETRIES + 1);

    act(() => geolocation.watchPosition.mock.calls.at(-1)![0](createPosition(12)));
    expect(result.current.phase).toBe("tracking");
    expect(result.current.error).toBeNull();
    expect(isRoutingFix(result.current.fix)).toBe(true);
  });
});
