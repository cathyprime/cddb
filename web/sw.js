// Bump on every frontend change so clients drop the old cache.
const VERSION = "v1";
const CACHE = `cddb-${VERSION}`;
const ASSETS = ["/", "/style.css", "/app.js", "/manifest.json"];

self.addEventListener("install", (event) => {
    event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
    self.skipWaiting();
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
        )
    );
    self.clients.claim();
});

self.addEventListener("fetch", (event) => {
    const url = new URL(event.request.url);
    // Never serve API responses from cache.
    if (event.request.method !== "GET" || url.pathname.startsWith("/api/")) return;

    event.respondWith(
        caches.match(event.request).then((hit) => hit ?? fetch(event.request))
    );
});
