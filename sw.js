const CACHE = "shana-v19";
const FILES = ["./", "index.html", "cloud.js", "style.css", "extra.js", "logo-data.js", "finance.js", "poulet.jpg", "saute.jpg", "poisson-braise.jpg", "poisson-soupe.jpg", "chef.png", "merci.mp4", "cuisine.html", "bar.html", "livreur.html", "gerant.html", "manifest.json", "icon-192.png", "icon-512.png", "icon-maskable.png", "logo.jpg", "banniere.jpg"];
const CDN = ["cdn.tailwindcss.com", "cdnjs.cloudflare.com", "cdn.jsdelivr.net", "unpkg.com", "www.gstatic.com", "fonts.googleapis.com", "fonts.gstatic.com"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || (url.origin !== location.origin && !CDN.includes(url.hostname))) return;
  // Réseau d'abord, copie locale si hors ligne
  e.respondWith(
    fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: url.origin === location.origin }))
  );
});
