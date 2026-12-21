/* MiniStudio — service worker: simpan tampilan supaya cepat dibuka dan bisa dipasang di layar utama.
   Naikkan VERSI_CACHE setiap kali file tampilan diperbarui. */
const VERSI_CACHE = 'ministudio-v1.0.0';
const FILE_TAMPILAN = [
  './', 'index.html', 'style.css', 'app.js', 'config.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSI_CACHE).then((c) => c.addAll(FILE_TAMPILAN)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSI_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Ambil dari jaringan dulu (supaya update langsung terlihat), cache hanya cadangan saat offline.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        const salinan = res.clone();
        caches.open(VERSI_CACHE).then((c) => c.put(req, salinan));
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || caches.match('index.html')))
  );
});
