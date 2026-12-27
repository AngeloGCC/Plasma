'use strict';

const CACHE_NAME = 'plasma-pwa-v22';
const STATIC_ASSETS = ['./', './index.html', './styles.css', './cloudAdapter.js', './app.js', './vendor/hls.light.min.js', './manifest.json', './icon.svg', './icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || event.request.url.includes('/api/') || /\.apk(\?.*)?$/i.test(event.request.url)) return;
  const req = event.request;
  // Network-first com cache: 'no-cache' para HTML/JS/CSS garantir atualizações automáticas instantâneas
  const isCode = /\.(html|js|css)(\?.*)?$/i.test(new URL(req.url).pathname) || req.mode === 'navigate';
  event.respondWith(
    fetch(isCode ? new Request(req, { cache: 'no-cache' }) : req)
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
