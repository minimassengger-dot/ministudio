/* MiniStudio — service worker: simpan tampilan supaya cepat dibuka dan bisa dipasang di layar utama.
   Naikkan VERSI_CACHE setiap kali file tampilan diperbarui. */
const VERSI_CACHE = 'ministudio-v4.0.0';
const FILE_TAMPILAN = [
  './', 'index.html', 'style.css', 'app.js', 'config.js', 'manifest.webmanifest',
  'icon-192.png', 'icon-512.png', 'maskable-512.png', 'apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSI_CACHE).then((c) => c.addAll(FILE_TAMPILAN)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.indexOf('ministudio-v') === 0 && k !== VERSI_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Ambil dari jaringan dulu (supaya update langsung terlihat), cache hanya cadangan saat offline.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin || req.url.indexOf('/__file/') > -1) return;
  // cache: 'no-cache' = selalu tanya GitHub dulu, jadi versi baru langsung terpakai.
  const segar = req.mode === 'navigate' ? new Request(req.url, { cache: 'no-cache' }) : new Request(req, { cache: 'no-cache' });
  e.respondWith(
    fetch(segar)
      .then((res) => {
        const salinan = res.clone();
        caches.open(VERSI_CACHE).then((c) => c.put(req, salinan));
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || caches.match('index.html')))
  );
});
