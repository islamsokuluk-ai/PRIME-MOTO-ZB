/* ============================================================
   PRIME MOTO CRM — Service Worker
   Кэширует оболочку приложения для полной офлайн-работы.
   ============================================================ */

const VERSION = 'prime-moto-v1.4.1';   // менять вместе с version.js
const CACHE_STATIC = `${VERSION}-static`;

// Список файлов оболочки (App Shell)
const SHELL = [
  './',
  './index.html',
  './manifest.json',
  './favicon.png',
  './style.css',
  './mobile.css',
  './animations.css',
  './app.js',
  './version.js',
  './db.js',
  './finance.js',
  './ai.js',
  './cloud.js',
  './cloud-config.js',
  './products.js',
  './sales.js',
  './stats.js',
  './backup.js',
  './ui.js',
  './search.js',
  './settings.js',
  './icon-192.png',
  './icon-512.png'
];

// ---- Установка: кэшируем оболочку ----
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_STATIC).then((cache) => {
      // addAll упадёт целиком, если один файл отсутствует — кэшируем по одному
      return Promise.allSettled(SHELL.map((url) => cache.add(url)));
    }).then(() => self.skipWaiting())
  );
});

// ---- Активация: удаляем старые кэши ----
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// ---- Запросы: cache-first с обновлением в фоне ----
self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Обрабатываем только GET того же происхождения
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Навигационные запросы -> отдаём index.html (SPA)
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html').then((cached) =>
        cached || fetch(request).catch(() => caches.match('./index.html'))
      )
    );
    return;
  }

  // Облако (Supabase) и любые чужие API — НИКОГДА не кэшируем
  if (url.origin !== self.location.origin && !/(^|\.)(googleapis|gstatic)\.com$/.test(url.hostname)) return;

  // Внешние шрифты — network-first, fallback в кэш
  if (url.origin !== self.location.origin) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_STATIC).then((c) => c.put(request, copy));
          return res;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Локальные ресурсы — cache-first
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) {
        // Фоновое обновление
        fetch(request).then((res) => {
          if (res && res.status === 200) {
            caches.open(CACHE_STATIC).then((c) => c.put(request, res));
          }
        }).catch(() => {});
        return cached;
      }
      return fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_STATIC).then((c) => c.put(request, copy));
          return res;
        })
        .catch(() => caches.match('./index.html'));
    })
  );
});

// ---- Сообщения (например, форсированное обновление) ----
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});
