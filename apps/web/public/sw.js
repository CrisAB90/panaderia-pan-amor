/* FamilyHub — service worker mínimo para arrancar sin conexión.
 * - Recursos estáticos de Next (/_next/static): caché primero (son inmutables).
 * - Páginas /tv y /app: red primero; si no hay red, la última copia guardada.
 * Los DATOS no se guardan aquí: los guarda la app (copia local de la familia).
 * Nunca se cachean /api ni llamadas a Supabase u otros orígenes. */
const CACHE = 'familyhub-shell-v1';
const PAGES = ['/tv', '/app'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PAGES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/_next/static/')) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    })));
    return;
  }
  if (e.request.mode === 'navigate' && PAGES.includes(url.pathname)) {
    e.respondWith(fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(url.pathname, copy)); }
      return res;
    }).catch(() => caches.match(url.pathname).then((hit) => hit || Response.error())));
  }
});
