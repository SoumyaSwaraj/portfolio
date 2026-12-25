// Offline play and instant reloads. Code and pages come from the network when
// it answers, so updates arrive at once; heavy media comes from the cache.
// Raise VERSION whenever a file under assets/ or vendor/ changes in place.
const VERSION = 1;
const MEDIA = `swaraj-media-${VERSION}`;
const CODE = "swaraj-code";
const DAY = 864e5;
const HEAVY = /\/(assets|vendor)\//;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil((async () => {
  for (const name of await caches.keys()) {
    if (name.startsWith("swaraj-") && name !== MEDIA && name !== CODE) await caches.delete(name);
  }
  await self.clients.claim();
})()));

async function store(cacheName, request, response) {
  if (response.status !== 200 || response.type === "opaque") return;
  const headers = new Headers(response.headers);
  headers.set("x-cached-at", Date.now());
  const cache = await caches.open(cacheName);
  // A full disk must never break the page.
  await cache.put(request, new Response(response.body, { status: 200, headers })).catch(() => {});
}

async function media(event) {
  const cache = await caches.open(MEDIA);
  const hit = await cache.match(event.request);
  if (hit) {
    if (Date.now() - Number(hit.headers.get("x-cached-at")) > DAY) {
      event.waitUntil(fetch(event.request, { cache: "no-cache" }).then(r => store(MEDIA, event.request, r)).catch(() => {}));
    }
    return hit;
  }
  const response = await fetch(event.request);
  event.waitUntil(store(MEDIA, event.request, response.clone()));
  return response;
}

async function code(event) {
  try {
    const response = await fetch(event.request);
    event.waitUntil(store(CODE, event.request, response.clone()));
    return response;
  } catch (err) {
    const hit = await caches.match(event.request, { ignoreSearch: event.request.mode === "navigate" });
    if (hit) return hit;
    throw err;
  }
}

// The first visit loads before this worker exists; the page sends the list so one visit is enough.
self.addEventListener("message", event => {
  if (!Array.isArray(event.data?.keep)) return;
  event.waitUntil((async () => {
    for (const address of event.data.keep.slice(0, 600)) {
      const url = new URL(address, location.href), name = HEAVY.test(url.pathname) ? MEDIA : CODE;
      if (url.origin !== location.origin || await (await caches.open(name)).match(url.href)) continue;
      await fetch(url.href).then(r => store(name, url.href, r)).catch(() => {});
    }
  })());
});

self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin || request.headers.has("range")) return;
  event.respondWith(HEAVY.test(url.pathname) ? media(event) : code(event));
});
