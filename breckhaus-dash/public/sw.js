// Shell-only cache. Data is never cached offline, so numbers are always live from the API.
const V = 'bh-shell-v5', SHELL = ['/manifest.webmanifest', '/icons/icon-192.png'];
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL))); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => { const u = new URL(e.request.url); if (e.request.method === 'GET' && SHELL.includes(u.pathname)) e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request))); });
