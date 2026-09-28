const VERSION = "v1";
const CACHE = `cddb-${VERSION}`;
const SHELL = [
    "/",
    "/style.css",
    "/app.js",
    "/manifest.json",
    "/favicon.ico",
    "/icon-192.png",
    "/icon-512.png",
    "/apple-touch-icon.png",
];
const NETWORK_TIMEOUT_MS = 3000;

// Never cache redirects (Authelia login) or errors, or the login page ends up served as /app.js.
const cacheable = (res) => res.ok && !res.redirected && res.type === "basic";

async function precache() {
    const cache = await caches.open(CACHE);
    // Not cache.addAll: it follows redirects and would store the login page. Best-effort per file;
    // anything missed is filled in by the first successful network fetch.
    await Promise.all(SHELL.map(async (url) => {
        try {
            const res = await fetch(url, { redirect: "manual", cache: "no-cache" });
            if (cacheable(res)) await cache.put(url, res);
        } catch {
            // offline during install
        }
    }));
}

self.addEventListener("install", (event) => {
    event.waitUntil(precache());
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

// Network first so an online, logged-out user is sent to the login page (the navigation's
// 302 is passed through untouched). Offline or slow: fall back to the cached shell.
self.addEventListener("fetch", (event) => {
    const req = event.request;
    const url = new URL(req.url);
    if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

    const network = fetch(req);
    // Clone synchronously on arrival, before the page starts consuming the body.
    event.waitUntil(network.then((res) => {
        if (!cacheable(res)) return;
        const copy = res.clone();
        return caches.open(CACHE).then((cache) => cache.put(req, copy));
    }).catch(() => {}));

    event.respondWith((async () => {
        const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS, null));
        try {
            const res = await Promise.race([network, timeout]);
            if (res) return res;
        } catch {
            // network error: fall through to cache
        }
        const hit = await caches.match(req, { ignoreSearch: true });
        // No cached copy: keep waiting on the network (or surface its error).
        return hit ?? network;
    })());
});
