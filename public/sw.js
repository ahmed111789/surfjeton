// Service worker : le site reste utilisable sur la plage, même sans réseau.
// Réseau d'abord pour les pages, les scripts et les styles (toujours la dernière version),
// le cache ne sert qu'en l'absence de réseau. Polices et images : cache d'abord.
// L'API n'est jamais mise en cache.

const CACHE = 'surfjeton-v19';
const CORE = [
  '/', '/log', '/sessions', '/404',
  '/css/style.css', '/css/theme.css', '/js/theme.js', '/js/conditions.js',
  '/js/app.js', '/js/data.js', '/js/log.js', '/js/sessions.js', '/js/spots.js', '/spots',
  '/fonts/fredoka.woff2',
  '/img/chip.svg',
  '/icons/icon-192.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate' || /\.(js|css|webmanifest)$/.test(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) caches.open(CACHE).then((c) => c.put(request, res.clone()));
          return res;
        })
        .catch(() => caches.match(request).then((hit) => hit || caches.match('/log')))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((hit) => {
      const network = fetch(request).then((res) => {
        if (res.ok) caches.open(CACHE).then((c) => c.put(request, res.clone()));
        return res;
      }).catch(() => hit);
      return hit || network;
    })
  );
});
