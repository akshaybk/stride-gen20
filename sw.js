// Only cache Stride's static files. API calls, credentials and health records never enter this cache.
const version = "stride-shell-v6";
const base = self.registration.scope;
const files = [
  "./",
  "stride.png",
  "manifest.webmanifest",
  ...[
    "app.js",
    "monitor.js",
    "protocol.js",
    "insights.js",
    "vault.js",
    "workout.js",
    "style.css",
  ].map((x) => x + "?v=6"),
].map((x) => new URL(x, base).href);
self.addEventListener("install", (e) =>
  e.waitUntil(
    (async () => {
      const cache = await caches.open(version);
      await cache.addAll(files.map((x) => new Request(x, { cache: "reload" })));
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith("stride-shell-") && name !== version)
          await caches.delete(name);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || !u.href.startsWith(base)) return;
  const index =
    e.request.mode === "navigate" &&
    [base, base + "index.html"].includes(u.origin + u.pathname);
  if (!index && !files.includes(u.href)) return;
  e.respondWith(
    (async () => {
      const cache = await caches.open(version);
      try {
        const response = await fetch(e.request);
        if (response.ok) return response;
        return (await cache.match(index ? base : e.request)) || response;
      } catch {
        return (
          (await cache.match(index ? base : e.request)) || Response.error()
        );
      }
    })(),
  );
});
