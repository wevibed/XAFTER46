// Harare Discovery service worker (customer site only). No build tool or library needed.
//
// What it does:
//  - Keeps the app itself (page, scripts, styles) so the site opens with no signal.
//  - Keeps product photos (they never change at a given address).
//  - Keeps the last answers the API gave, and uses them ONLY when the network fails or is very slow.
//    Whenever it does, it tells the page, which then warns that stock and prices may have changed.
//  - Never touches the admin app, anything with a sign-in key, or anything that is not a GET.
const VERSION = 'v2';
const SHELL = `hd-shell-${VERSION}`;
const API = `hd-api-${VERSION}`;
const IMAGES = `hd-img-${VERSION}`;
const API_MAX = 80;
const IMAGES_MAX = 120;
const SLOW_MS = 6000; // a saved answer is used after this long if the network has not replied

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(['/', '/manifest.webmanifest', '/icons/icon-192.png']))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith('hd-') && ![SHELL, API, IMAGES].includes(n)).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

// The page lists the files it loaded; save them so the very first offline visit works too.
self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'cache-urls' || !Array.isArray(data.urls)) return;
  event.waitUntil(
    caches.open(SHELL).then((cache) =>
      Promise.all(
        data.urls
          .filter((u) => typeof u === 'string')
          .map((u) => new URL(u, self.location.origin))
          .filter((u) => u.origin === self.location.origin && !u.pathname.startsWith('/v1/') && u.pathname !== '/admin.html' && u.pathname !== '/shop.html' && u.pathname !== '/config.js')
          .slice(0, 60)
          .map((u) => cache.add(u.href).catch(() => {})),
      ),
    ),
  );
});

async function tell(message) {
  const all = await self.clients.matchAll({ includeUncontrolled: true });
  for (const c of all) c.postMessage(message);
}

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

async function stamp(response) {
  const headers = new Headers(response.headers);
  headers.set('x-hd-saved-at', new Date().toISOString());
  return new Response(await response.clone().arrayBuffer(), { status: response.status, statusText: response.statusText, headers });
}

async function fromCache(request) {
  const hit = await caches.open(API).then((c) => c.match(request));
  if (hit) tell({ type: 'cached', savedAt: hit.headers.get('x-hd-saved-at') });
  return hit;
}

// API answers: network first. Saved answers are the fallback, never the first choice.
async function apiRequest(request) {
  const cache = await caches.open(API);
  const network = fetch(request).then(async (res) => {
    if (res.ok) {
      await cache.put(request, await stamp(res));
      trim(API, API_MAX);
      tell({ type: 'live' });
    }
    return res;
  });
  const saved = await cache.match(request);
  if (!saved) return network; // nothing saved: wait for the network and let errors show
  const slow = new Promise((resolve) => setTimeout(() => resolve(null), SLOW_MS));
  try {
    const first = await Promise.race([network, slow]);
    if (first) return first;
    return (await fromCache(request)) || network;
  } catch {
    return (await fromCache(request)) || Response.error();
  }
}

async function cacheFirst(request, cacheName, max) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) {
    cache.put(request, res.clone());
    if (max) trim(cacheName, max);
  }
  return res;
}

async function staticRequest(request, store) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (store && res.ok) cache.put(request, res.clone());
  return res;
}

async function pageRequest(request) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put('/', res.clone());
    return res;
  } catch {
    return (await cache.match('/')) || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('authorization')) return;
  const url = new URL(request.url);
  if (url.pathname.startsWith('/v1/admin') || url.pathname === '/admin.html' || url.pathname === '/shop.html' || url.pathname === '/config.js') return;

  if (url.pathname.startsWith('/v1/images/')) {
    event.respondWith(cacheFirst(request, IMAGES, IMAGES_MAX));
  } else if (url.pathname.startsWith('/v1/')) {
    event.respondWith(apiRequest(request));
  } else if (url.origin === self.location.origin) {
    if (request.mode === 'navigate') {
      if (url.pathname === '/' || url.pathname === '/index.html') event.respondWith(pageRequest(request));
    } else if (url.pathname !== '/sw.js') {
      // Scripts, styles, icons: saved files are used first. Built file names change whenever the
      // content changes, so a saved file is never out of date.
      event.respondWith(staticRequest(request, url.pathname.startsWith('/assets/')));
    }
  }
});
