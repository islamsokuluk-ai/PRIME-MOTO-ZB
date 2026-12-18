/* PRIME MOTO CRM — Service Worker */
importScripts('./app-version.js');
const VERSION = `prime-moto-v${PRIME_MOTO_VERSION}`;
const CACHE_STATIC = `${VERSION}-static`;

const SHELL = ['./','./index.html','./manifest.json','./favicon.png','./style.css','./mobile.css','./animations.css','./stats-pro.css','./app.js','./app-version.js','./version.js','./db.js','./finance.js','./cloud.js','./cloud-config.js','./products.js','./sales.js','./inventory.js','./suppliers.js','./customers.js','./assistant.js','./stats-engine.js','./stats.js','./stats-pro.js','./backup.js','./ui.js','./search.js','./settings.js','./icon-192.png','./icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_STATIC).then((cache) => Promise.allSettled(SHELL.map((url) => cache.add(url)))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_STATIC).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.pathname.endsWith('/shop.html')) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then((response) => {
      if (response && response.ok) { const copy = response.clone(); caches.open(CACHE_STATIC).then((cache) => cache.put('./index.html', copy)); }
      return response;
    }).catch(async () => await caches.match('./index.html') || Response.error()));
    return;
  }

  if (url.origin !== self.location.origin) {
    if (!/(^|\.)(googleapis|gstatic)\.com$/.test(url.hostname)) return;
    event.respondWith(fetch(request).catch(() => caches.match(request)));
    return;
  }

  event.respondWith(fetch(request).then((response) => {
    if (response && response.status === 200) { const copy = response.clone(); caches.open(CACHE_STATIC).then((cache) => cache.put(request, copy)); }
    return response;
  }).catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html')).catch(() => Response.error())));
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
  if (event.data === 'CLEAR_APP_CACHE') event.waitUntil(caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))).then(() => self.clients.claim())));
});
