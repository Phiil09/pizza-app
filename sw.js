// Offline-Cache. Antwortet sofort aus dem Cache und lädt im Hintergrund die neueste Version nach.
// Bei jedem Update die CACHE-Version erhöhen, damit installierte Apps aktualisieren.
const CACHE = 'impasto-v10';
const ASSETS = ['./', 'index.html', 'style.css', 'fonts.css', 'rechtliches.html', 'DMSans-latin.woff2', 'DMSans-latin-ext.woff2', 'Fraunces-latin.woff2', 'Fraunces-latin-ext.woff2', 'data.js', 'calc.js', 'app.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (e) => {
  // cache: 'reload' umgeht den HTTP-Cache des Browsers (GitHub Pages liefert Dateien mit max-age 10 min), damit nie Dateien
  // verschiedener Versionen zusammen im neuen Cache landen.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const sameOrigin = url.origin === location.origin;
  const isFont = FONT_HOSTS.includes(url.hostname);
  if (!sameOrigin && !isFont) return;
  e.respondWith(
    caches.open(CACHE).then((cache) =>
      cache.match(e.request, { ignoreSearch: true }).then((cached) => {
        const net = fetch(e.request)
          .then((res) => { if (res.ok || res.type === 'opaque') cache.put(e.request, res.clone()); return res; })
          .catch(() => cached);
        return cached || net;
      })
    )
  );
});
