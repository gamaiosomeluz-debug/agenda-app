/* Service worker: guarda o app para abrir sem internet e envia a fila quando a conexão volta. */
importScripts('store.js');
const CACHE = 'agenda-v3';
const SHELL = ['./', 'index.html', 'app.js', 'store.js', 'config.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) {
    // arquivos do app: rede primeiro (pega atualização), cache se estiver sem internet
    e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
  } else if (u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(n => { const c = n.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return n; })));
  }
});
async function syncAndTell() {
  const r = await flushOutbox();
  const cs = await self.clients.matchAll();
  cs.forEach(c => c.postMessage({ type: 'synced', ...r }));
  if (r.status !== 'ok') throw new Error(r.status); // pede nova tentativa ao sistema
}
self.addEventListener('sync', e => { if (e.tag === 'outbox') e.waitUntil(syncAndTell().catch(() => {})); });
self.addEventListener('message', e => { if (e.data === 'flush') e.waitUntil(syncAndTell().catch(() => {})); });
