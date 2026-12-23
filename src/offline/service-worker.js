/* The build inserts the current app shell and version below. */
const CACHE = "convoy-shell-__BUILD_ID__";
const SHELL = __SHELL_ASSETS__;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("convoy-shell-") && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2500);
      try {
        const response = await fetch(request, { signal: controller.signal });
        if (response.ok) return response;
      } catch { /* Use the installed app shell when connectivity drops. */ }
      finally { clearTimeout(timeout); }
      return (await caches.open(CACHE)).match("/index.html");
    })());
    return;
  }

  // Only build assets are stored. API responses and third-party map tiles stay on the network.
  if (SHELL.includes(url.pathname) && !url.search) {
    event.respondWith((async () => {
      const cached = await (await caches.open(CACHE)).match(url.pathname);
      return cached || fetch(request);
    })());
  }
});
