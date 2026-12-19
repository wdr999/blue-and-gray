// Offline support. Network first, so an updated copy of the game is picked up
// as soon as there's a connection; the cache is the fallback when there isn't.
// Bump the version number if the list of files changes.
var CACHE_PREFIX = 'blue-gray-';
var CACHE = CACHE_PREFIX + 'v2';

var FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/data.js',
  './js/geometry.js',
  './js/rules.js',
  './js/state.js',
  './js/chance.js',
  './js/render.js',
  './js/save.js',
  './js/ui.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) {
        return cache.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); }));
      })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        // Only clear this game's old caches: other apps may share the origin
        // (e.g. several projects on one GitHub Pages account).
        return Promise.all(keys
          .filter(function (k) { return k.indexOf(CACHE_PREFIX) === 0 && k !== CACHE; })
          .map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  event.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then(function (res) {
        if (res.ok) {
          var copy = res.clone();
          event.waitUntil(caches.open(CACHE).then(function (c) { return c.put(req, copy); }));
        }
        return res;
      })
      .catch(function () {
        return caches.match(req, { ignoreSearch: true }).then(function (hit) {
          return hit || Response.error();
        });
      })
  );
});
