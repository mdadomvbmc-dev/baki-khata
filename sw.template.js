/* বাকি খাতা — PWA service worker (generated into dist/sw.js at build time).
   - App files are cached so the app opens offline.
   - Page (index.html): network first, cache when offline.
   - Firebase / Google requests are never touched (Firestore keeps its own offline data). */
const BUILD = '__BUILD__';
const CACHE = 'bk-' + BUILD;
const FILES = __FILES__;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all(FILES.map(async (u) => {
      try { const r = await fetch(new Request(u, { cache: 'reload' })); if (r.ok) await c.put(new Request(u), r); } catch (_) { /* skip file */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // keep the current and the previous build (a tab that is still open may lazy-load old chunks)
    const keys = (await caches.keys()).filter((k) => k.startsWith('bk-')).sort().reverse();
    await Promise.all(keys.slice(2).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const res = await Promise.race([fetch(req), timeout(4000)]);
        if (res && res.ok) { const c = await caches.open(CACHE); c.put(new Request('./index.html'), res.clone()); }
        return res;
      } catch (_) {
        return (await caches.match('./index.html', { ignoreSearch: true })) || (await caches.match('./')) || Response.error();
      }
    })());
    return;
  }

  e.respondWith((async () => {
    const hit = await caches.match(req);
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res && res.ok) { const c = await caches.open(CACHE); c.put(req, res.clone()); }
      return res;
    } catch (_) { return Response.error(); }
  })());
});
