// Orbitly Service Worker
// Satisfies Chrome's PWA installability requirement.
// Uses a network-first strategy so the live SSE data is never stale.

var CACHE = 'orbitly-v68';
var PRECACHE = [
  '/',
  '/index.html',
  '/style.css',
  '/app.js',
  '/feeds.js',
  '/solar-activity.js',
  '/launches.js',
  '/small-bodies.js',
  '/encounter-math.js',
  '/encounter.js',
  '/encounter.css',
  '/tides.js',
  '/tides.css',
  '/location.js',
  '/tonight-sky.js',
  '/tonight.js',
  '/sky-views.css',
  '/meteors.js',
  '/meteor-showers.js',
  '/meteor-showers.css',
  '/passes.js',
  '/alerts.js',
  '/near-earth-math.js',
  '/near-earth.js',
  '/near-earth.css',
  '/sky-map.js',
  '/sky-dome.js',
  '/vendor/astronomy.browser.min.js',
  '/vendor/satellite.min.js',
  '/vendor/world-110m.json',
  '/flight.js',
  '/spaceart.js',
  '/i18n.js',
  '/orrery-math.js',
  '/orrery.js',
  '/orrery.css',
  '/cards.js',
  '/layout.js',
  '/tour.js',
  '/tour.css',
  '/micro-card.js',
  '/compact-cards.js',
  '/devices.css',
  '/devices.html',
  '/devices.js',
  '/device.html',
  '/device-slots.js',
  '/device.js',
  '/owner.js',
  '/vendor/qrcode.js',
  '/manifest.json',
  '/robots.txt',
  '/sitemap.xml',
  '/favicon.ico',
  '/favicon.svg',
  '/icon-16.png',
  '/icon-32.png',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-192.png',
  '/icon-maskable-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(PRECACHE);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (k) { return k !== CACHE; })
            .map(function (k) { return caches.delete(k); })
      );
    })
  );
  self.clients.claim();
});

// Network-first: always try the network; fall back to cache for static assets.
// API endpoints (/api/*) are never served from cache.
self.addEventListener('fetch', function (e) {
  var url = e.request.url;

  // Never cache SSE stream or JSON API
  if (url.includes('/api/')) {
    e.respondWith(fetch(e.request));
    return;
  }

  e.respondWith(
    fetch(e.request)
      .then(function (response) {
        var copy = response.clone();
        caches.open(CACHE).then(function (cache) { cache.put(e.request, copy); });
        return response;
      })
      .catch(function () {
        return caches.match(e.request);
      })
  );
});
