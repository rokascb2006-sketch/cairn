const V = 'cairn-v1';
const ASSETS = ['./', 'index.html', 'css/style.css', 'manifest.webmanifest', 'icon.svg',
  'js/main.js', 'js/world.js', 'js/ui.js', 'js/sheets.js', 'js/kit.js', 'js/store.js', 'js/seed.js', 'js/money.js', 'js/sync.js', 'js/util.js', 'js/cats.js', 'js/calc.js', 'js/parse.js', 'js/sound.js'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
// network-first so edits show up, cache as the offline fallback
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(V).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
