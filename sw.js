const CACHE_NAME = 'cyberdeck-hub-v1';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './core.js',
  './manifest.json',
  './mod_net.js',
  './mod_gps.js',
  './mod_jobs.js',
  './mod_ncpd.js',
  './mod_hack.js',
  './mod_pc.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => {})
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.url.includes('firebasedatabase.app')) return;
  e.respondWith(
    caches.match(e.request).then((res) => res || fetch(e.request))
  );
});
