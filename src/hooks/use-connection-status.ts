import { useEffect, useState } from "react";

export type ConnectionStatus = "checking" | "online" | "limited" | "offline";

export function useConnectionStatus(): ConnectionStatus {
  const [status, setStatus] = useState<ConnectionStatus>(() => navigator.onLine ? "checking" : "offline");
  useEffect(() => {
    let disposed = false;
    let active: AbortController | null = null;
    const check = async () => {
      if (!navigator.onLine) {
        active?.abort();
        setStatus("offline");
        return;
      }
      if (active) return;
      const controller = new AbortController();
      active = controller;
      const timeout = window.setTimeout(() => controller.abort(), 4000);
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}connection.txt`, {
          cache: "no-store", signal: controller.signal,
        });
        const body = await response.text();
        if (!disposed && active === controller) setStatus(response.ok && body.trim() === "convoy-connection" ? "online" : "limited");
      } catch {
        if (!disposed && active === controller) setStatus(navigator.onLine ? "limited" : "offline");
      } finally {
        window.clearTimeout(timeout);
        if (active === controller) active = null;
      }
    };
    const offline = () => { active?.abort(); active = null; setStatus("offline"); };
    const online = () => { active?.abort(); active = null; setStatus("checking"); void check(); };
    const visible = () => { if (!document.hidden) void check(); };
    void check();
    const interval = window.setInterval(visible, 30_000);
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    window.addEventListener("focus", visible);
    document.addEventListener("visibilitychange", visible);
    return () => {
      disposed = true;
      active?.abort();
      window.clearInterval(interval);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      window.removeEventListener("focus", visible);
      document.removeEventListener("visibilitychange", visible);
    };
  }, []);
  return status;
}
