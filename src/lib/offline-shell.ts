export function registerOfflineShell() {
  if (!import.meta.env.PROD || !window.isSecureContext || !("serviceWorker" in navigator)) return;
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}convoy-sw.js`).catch(() => {
    // The route can still be used while the current tab remains open.
  });
}

export async function isOfflineShellReady() {
  if (!("serviceWorker" in navigator) || !navigator.serviceWorker.controller || !("caches" in window)) return false;
  try {
    const keys = await caches.keys();
    for (const key of keys.filter((name) => name.startsWith("convoy-shell-"))) {
      if (await (await caches.open(key)).match("/index.html")) return true;
    }
    return false;
  } catch { return false; }
}
