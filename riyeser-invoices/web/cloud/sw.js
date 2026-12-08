// Riyeser Invoices online: keeps the app's own files so it opens without signal. Data is not cached here (it lives in
// the page's own copy and Riyeser online); requests to Riyeser online always go to the network.
const VERSION = '__VERSION__';
const CACHE = `riyeser-invoices-${VERSION}`;
const FILES = ['./', './index.html', './app.js', './styles.css', './manifest.webmanifest', './assets/riyeser-wordmark.svg', './assets/invoices-icon.svg', './assets/icon-192.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('riyeser-invoices-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // The app's files: network first (so updates arrive), the saved copy when offline.
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return r; })
    .catch(() => caches.match(e.request).then((r) => r || caches.match('./index.html'))));
});
