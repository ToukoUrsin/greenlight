/**
 * Service worker for repeat visits: Vite-hashed /assets/ are cache-first, unhashed models/characters/textures are
 * stale-while-revalidate, navigations and the rest are network-first with a cache fallback (offline play).
 * Media (.mp4/.webm, Range/206) is never touched. Bump V to drop every cached response.
 */
const V = "gl-v1";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== V).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** Whole 200 responses only; the dev/preview SPA fallback answers missing files with index.html. */
function storable(res) {
  return res.ok && res.status === 200 && !(res.headers.get("content-type") || "").startsWith("text/html");
}

async function cacheFirst(req) {
  const cache = await caches.open(V);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (storable(res)) cache.put(req, res.clone()).catch(() => {});
  return res;
}

async function staleWhileRevalidate(event, req) {
  const cache = await caches.open(V);
  const hit = await cache.match(req);
  const store = (res) => {
    if (storable(res)) cache.put(req, res.clone()).catch(() => {});
    return res;
  };
  // miss: a normal fetch (HTTP cache allowed); hit: answer at once, revalidate in the background
  if (!hit) return fetch(req).then(store);
  event.waitUntil(
    fetch(req, { cache: "no-cache" })
      .then((res) => (storable(res) ? cache.put(req, res) : undefined))
      .catch(() => {}),
  );
  return hit;
}

async function networkFirst(req) {
  const cache = await caches.open(V);
  try {
    const res = await fetch(req);
    if (res.ok && res.status === 200) cache.put(req, res.clone());
    return res;
  } catch (e) {
    const hit = await cache.match(req);
    if (hit) return hit;
    throw e;
  }
}

/** The page sends the URLs its first (uncontrolled) visit fetched; cache the ones not cached yet. */
self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "warm" || !Array.isArray(data.urls)) return;
  event.waitUntil(
    caches.open(V).then((cache) =>
      Promise.all(
        [...new Set(data.urls)].map(async (u) => {
          try {
            const url = new URL(u);
            if (url.origin !== self.location.origin || /\.(mp4|webm)$/i.test(url.pathname)) return;
            if (await cache.match(u)) return;
            const res = await fetch(u);
            if (url.pathname === new URL(self.registration.scope).pathname || url.pathname.endsWith("/index.html")) {
              if (res.ok && res.status === 200) await cache.put(u, res);
            } else if (storable(res)) await cache.put(u, res);
          } catch {
            /* best effort */
          }
        }),
      ),
    ),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.headers.has("range")) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (/\.(mp4|webm)$/i.test(path)) return;
  if (path.includes("/assets/")) event.respondWith(cacheFirst(req));
  else if (/\/(models|characters|textures)\//.test(path)) event.respondWith(staleWhileRevalidate(event, req));
  else event.respondWith(networkFirst(req));
});
