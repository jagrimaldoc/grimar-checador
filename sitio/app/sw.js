const CACHE_NAME = 'grimar-app-a36';
const ASSETS = ['./', './index.html', './manifest.json', './icono2-192.png', './icono2-512.png', './icono2-maskable-192.png', './icono2-maskable-512.png', './icono2-180.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((c) => Promise.all(ASSETS.map((a) => c.add(a).catch(() => {})))));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('grimar-app-') && k !== CACHE_NAME).map((k) => caches.delete(k)))));
  self.clients.claim();
});
// Primero internet (siempre la versión más nueva); sin internet, la copia guardada. Supabase no se guarda.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req).then((r) => { const copy = r.clone(); caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {}); return r; })
      .catch(() => caches.match(req))
  );
});
