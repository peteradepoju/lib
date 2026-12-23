// lib's service worker: the app opens offline. The catalogue and the books live in IndexedDB,
// so only the app's own files are kept here.
const VERSION = "__VERSION__";
const CACHE = `lib-${VERSION}`;
const BASE = new URL(self.registration.scope).pathname;
const CORE = __FILES__;

// One file at a time, not addAll: addAll is all-or-nothing, so a single file that fails to fetch
// would leave the app with no saved copy at all and no sign that anything had gone wrong.
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(
    CORE.map(f => c.add(new Request(BASE + f, { cache: "reload" })).catch(() => {})),
  )));
});

// The previous build's files are kept, not swept away.
//
// A build names each piece of the app after its contents, and most pieces are only fetched when
// first needed. A tab that was opened before this build therefore still expects the *old* names,
// and the server no longer has them — so clearing the old cache the moment a new worker takes over
// is what breaks a page someone left open, at the exact moment they ask it to do something.
// Keeping one generation back costs a few hundred kilobytes and keeps that page working.
const GENERATIONS = 2;
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => {
    const mine = keys.filter(k => k.startsWith("lib-")).sort();
    const keep = new Set([CACHE, ...mine.slice(-GENERATIONS)]);
    return Promise.all(mine.filter(k => !keep.has(k)).map(k => caches.delete(k)));
  }).then(() => self.clients.claim()));
});
// Servers vary their answers by Accept-Encoding and by Origin (GitHub Pages sends
// "Vary: Accept-Encoding"), and a cache lookup honours Vary by default — so a file that is plainly
// in the cache is not matched, and the app fails to open with no connection. These are our own
// built files, the same bytes for everyone, so the lookup ignores Vary.
const look = req => caches.match(req, { ignoreVary: true });

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || !url.pathname.startsWith(BASE)) return;
  // Pages: the app shell, network first so updates arrive, the saved copy offline.
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).then(r => (r.ok || r.status === 404 ? r : Promise.reject())).catch(() => look(BASE + "index.html")));
    return;
  }
  // Built files have their content in their name, so the saved copy is always right. pdf.js's
  // character maps and fonts are not precached (there are hundreds); they are kept the first time
  // a book actually needs one, which is what makes that book open offline afterwards.
  const keepable = url.pathname.includes("/assets/") || url.pathname.includes("/pdfjs/");
  // `caches.match` looks through every cache we hold, this build's and the one before it, which is
  // what lets a page opened before the last publish still find the pieces it was built with.
  e.respondWith(look(e.request).then(hit => hit || fetch(e.request).then(r => {
    if (r.ok && keepable) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  })));
});
// The page asks for a waiting update to take over, rather than it happening under a reader.
self.addEventListener("message", e => {
  if (e.data?.type === "skip-waiting") self.skipWaiting();
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = e.notification.data?.url || BASE;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    const open = list.find(c => c.url.startsWith(self.registration.scope));
    if (open) { open.postMessage({ type: "open", url }); return open.focus(); }
    return self.clients.openWindow(url);
  }));
});
