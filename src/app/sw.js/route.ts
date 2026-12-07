// The service worker for the installable app, served at /sw.js (root scope).
//
// It is generated per build: APP_BUILD_ID (set in next.config.ts at build time) is baked into the
// script, so every deploy changes its bytes and the browser installs the new worker. The new worker
// activates at once (skipWaiting + clients.claim); the page then reloads itself or asks the user
// (src/components/pwa.tsx).
//
// Caching rules (privacy first: this is a staff app with customer data and several users per phone):
//  - Pages (navigations) always come from the network and are NEVER stored. If the network is down
//    the user sees the offline page instead, never an old or another user's inbox.
//  - Only build-hashed static files (/_next/static/*) and the app icons are cached (cache-first).
//  - Everything else (API, Server Actions, RSC data, media, the live SSE stream) is not touched.

const BUILD_ID = process.env.APP_BUILD_ID ?? "dev";

const SCRIPT = `/* Saimum CRM service worker, build ${BUILD_ID} */
const BUILD = ${JSON.stringify(BUILD_ID)};
const STATIC_CACHE = "static-" + BUILD;
const SHELL_CACHE = "shell-" + BUILD;
const OFFLINE_URL = "/offline.html";
const PRECACHE = [OFFLINE_URL, "/icons/icon-192.png", "/icons/icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== STATIC_CACHE && k !== SHELL_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting") self.skipWaiting();
});

function isStatic(url) {
  return url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/");
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    // Network only; the offline page if the network fails. HTML is never cached.
    event.respondWith(
      fetch(req).catch(() => caches.match(OFFLINE_URL, { cacheName: SHELL_CACHE }).then((r) => r || Response.error())),
    );
    return;
  }

  if (isStatic(url)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok && res.type === "basic") cache.put(req, res.clone());
        return res;
      }),
    );
  }
  // Anything else: not intercepted, goes straight to the network.
});
`;

export function GET() {
  return new Response(SCRIPT, {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      // Always revalidate, so a deploy is seen on the next check.
      "Cache-Control": "no-cache, no-store, must-revalidate",
      "Service-Worker-Allowed": "/",
    },
  });
}
