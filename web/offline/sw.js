// Lets the app start without a network. The build fills in the two constants
// (see offlinePlugin in vite.config.mjs).
const CACHE = 'chematic-draw-__VERSION__';
const FILES = __FILES__;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    // Other sites share this origin, so only this app's caches are removed.
    .then((keys) => Promise.all(keys.filter((key) => key.startsWith('chematic-draw-') && key !== CACHE).map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  const keep = (response) => {
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)));
    }
    return response;
  };
  if (request.mode === 'navigate') {
    // Pages come from the network when there is one, so updates show at once.
    event.respondWith(fetch(request).then(keep).catch(async () => (await caches.match(request, { cacheName: CACHE, ignoreSearch: true })) ?? Response.error()));
    return;
  }
  // Built assets have their content hash in the name.
  event.respondWith(caches.match(request, { cacheName: CACHE }).then((hit) => hit ?? fetch(request).then(keep)));
});
