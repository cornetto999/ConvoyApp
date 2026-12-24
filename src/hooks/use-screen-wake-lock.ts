import { useEffect } from "react";

/** Keep the visible navigation screen awake when the browser supports Screen Wake Lock. */
export function useScreenWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;

    let disposed = false;
    let requesting = false;
    let acquireWhenReady = false;
    let sentinel: WakeLockSentinel | null = null;

    const release = () => {
      const current = sentinel;
      sentinel = null;
      if (current && !current.released) void current.release().catch(() => {});
    };

    const acquire = async () => {
      if (disposed || sentinel || document.visibilityState !== "visible") return;
      if (requesting) {
        acquireWhenReady = true;
        return;
      }
      requesting = true;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (disposed || document.visibilityState !== "visible") {
          if (!next.released) await next.release();
          return;
        }
        sentinel = next;
        next.addEventListener("release", () => {
          if (sentinel === next) sentinel = null;
        }, { once: true });
      } catch {
        // Wake lock may be unavailable in an older browser or while the device is in low-power mode.
      } finally {
        requesting = false;
        if (acquireWhenReady && !disposed) {
          acquireWhenReady = false;
          void acquire();
        }
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void acquire();
      else release();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    void acquire();

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      release();
    };
  }, [active]);
}
