const CACHE_NAME = 'grimar-personal-p51';
self.addEventListener('install', (e) => { self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('grimar-personal-') && k !== CACHE_NAME).map((k) => caches.delete(k)))));
  self.clients.claim();
});
// Siempre la versión más nueva; sin internet, la última copia. La app de trabajadores (/app/) y Supabase no pasan por aquí.
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/app/')) return;
  e.respondWith(fetch(req).then((r) => { const c = r.clone(); caches.open(CACHE_NAME).then((ca) => ca.put(req, c)).catch(() => {}); return r; }).catch(() => caches.match(req)));
});
