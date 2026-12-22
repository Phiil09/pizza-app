// Offline-Cache. Seite, Skripte und Styles kommen zuerst aus dem Netz (damit Updates sofort da sind), offline aus dem Speicher.
// Bei jedem Update die CACHE-Version erhöhen, damit installierte Apps aktualisieren.
const CACHE = 'impasto-v21';
const ASSETS = ['./', 'index.html', 'style.css', 'fonts.css', 'rechtliches.html', 'DMSans-latin.woff2', 'DMSans-latin-ext.woff2', 'Fraunces-latin.woff2', 'Fraunces-latin-ext.woff2', 'theme.js', 'art.js', 'data.js', 'calc.js', 'app.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];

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
  if (url.origin !== location.origin) return;
  const heavy = /\.(woff2|png|svg)$/.test(url.pathname); // ändern sich selten: erst Speicher, im Hintergrund erneuern
  e.respondWith(
    caches.open(CACHE).then((cache) =>
      cache.match(e.request, { ignoreSearch: true }).then((cached) => {
        // Seite, Skripte und Styles: immer zuerst die neueste Version aus dem Netz (am HTTP-Cache vorbei),
        // nur offline oder bei Fehler kommt die gespeicherte Fassung.
        const net = fetch(heavy ? e.request : new Request(e.request, { cache: 'no-cache' }))
          .then((res) => { if (res.ok) cache.put(e.request, res.clone()); else if (cached) return cached; return res; });
        if (heavy && cached) return cached;
        // Bei schlechtem Netz nach 4 Sekunden die gespeicherte Fassung nehmen (der Abruf läuft im Hintergrund weiter).
        const timeout = new Promise((resolve) => setTimeout(() => resolve(cached), 4000));
        return (cached ? Promise.race([net, timeout]) : net).catch(() => cached);
      })
    )
  );
});
