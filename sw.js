// Service worker (GDD 15.4 / 15.13): the game keeps working without a connection.
//
// Every request for the game's own files goes to the network first, so a connected player always
// gets the current version (the server answers unchanged files with 304, so nothing is sent
// twice). A file that arrives is kept in the cache; when the network cannot be reached, the
// cached copy is used instead. Settings → General → Storage and downloads can fetch everything
// in advance, check the kept files against the server's manifest and clear them
// (client/js/offline.js). Nothing else is cached: no game server traffic, no other sites.
const CACHE = 'atitt-files-v1';
const OWN = /^\/(?:$|index\.html$|favicon\.svg$|docs\/RULES\.md$|client\/|shared\/)/;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('atitt-files-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !OWN.test(url.pathname)) return;
  e.respondWith(networkFirst(req, url));
});

async function networkFirst(req, url) {
  const cache = await caches.open(CACHE);
  const key = url.pathname === '/' ? '/index.html' : url.pathname;
  try {
    const res = await fetch(req);
    if (res.status === 200 && res.type === 'basic') {
      // Written only when the file changed, so an ordinary start writes nothing.
      const old = await cache.match(key);
      const tag = res.headers.get('etag');
      if (!old || !tag || old.headers.get('etag') !== tag) cache.put(key, res.clone()).catch(() => { /* storage full: the game still runs online */ });
    }
    return res;
  } catch (err) {
    const hit = await cache.match(key);
    if (hit) return hit;
    throw err;
  }
}
