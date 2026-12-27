const CACHE_NAME = "boardkit-shell-v2";
const SCOPE_URL = self.registration.scope;
const APP_SHELL = [
  "./",
  "manifest.webmanifest",
  "icons/boardkit.svg",
  "icons/boardkit-192.png",
  "icons/boardkit-512.png",
  "letterheads/interact-devbhumi.png",
].map((asset) => new URL(asset, SCOPE_URL).toString());

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("boardkit-shell-") && key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then((response) => {
      const copy = response.clone();
      void caches.open(CACHE_NAME).then((cache) => cache.put(SCOPE_URL, copy));
      return response;
    }).catch(async () => (await caches.match(request)) ?? (await caches.match(SCOPE_URL))));
    return;
  }

  event.respondWith(caches.match(request).then((cached) => {
    if (cached) return cached;
    return fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
      }
      return response;
    });
  }));
});
