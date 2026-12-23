import { useEffect, useState } from "react";
import { isOfflineShellReady } from "@/lib/offline-shell";

export function useOfflineShellReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let mounted = true;
    const check = () => { void isOfflineShellReady().then((value) => { if (mounted) setReady(value); }); };
    check();
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.addEventListener("controllerchange", check);
    void navigator.serviceWorker.ready.then(check);
    return () => {
      mounted = false;
      navigator.serviceWorker.removeEventListener("controllerchange", check);
    };
  }, []);
  return ready;
}
