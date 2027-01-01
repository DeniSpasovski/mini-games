/* Offline support: caches what a visitor loads (pages, js, models, icons) and serves it when the network is gone.
 * Nothing is precached, so a game works offline after it was opened once online (incl. its car models, which are
 * cached when first requested). Paths are relative to this file, so it works from the site root or a sub-folder. */
const CACHE = 'mini-games-v2';
// One rally stage is 550 to 650 files, the whole portal about 1,000; old hashed files from earlier deploys pile up
// beyond that.
const MAX_ENTRIES = 2000;
// How long after the last new file the cache is tidied (ms).
const QUIET = 5000;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// The files asked for since this worker started: the page that runs needs them.
const used = new Set();

// cache.keys() is in insertion order and put() re-appends an updated URL: pages and unhashed files move to the end
// each time they load. Hashed ones stay where they came in, and one that builds have in common is among the oldest: what
// was just used stays whatever its age.
async function prune() {
  const cache = await caches.open(CACHE);
  const keys = await cache.keys();
  const over = Math.max(0, keys.length - MAX_ENTRIES);
  await Promise.all(
    keys
      .filter((k) => !used.has(k.url))
      .slice(0, over)
      .map((k) => cache.delete(k)),
  );
}

// (once a load is through: listing the cache after each of its hundreds of files is slow)
let tidy = 0;
async function store(cache, request, res) {
  await cache.put(request, res);
  clearTimeout(tidy);
  tidy = setTimeout(() => void prune().catch(() => {}), QUIET);
}

// A file with its content's hash in its name never changes: the copy kept is the file.
const HASHED = /\/static\/.*\.[0-9a-f]{8,}\.[a-z0-9]+$/;

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  // (a page in its place is a host's answer to a file it no longer has)
  const page = res.headers.get('content-type')?.startsWith('text/html');
  if (res.ok && !page) store(cache, request, res.clone()).catch(() => {});
  return res;
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res.ok) store(cache, request, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    // ?mute=1, ?seed= ... must not break the offline lookup.
    const hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  const update = fetch(request)
    .then((res) => {
      if (res.ok) store(cache, request, res.clone()).catch(() => {});
      return res;
    })
    .catch(() => undefined);
  return hit ?? (await update) ?? Response.error();
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.headers.has('range')) return;
  used.add(request.url);
  const isPage = request.mode === 'navigate' || url.pathname.endsWith('.html');
  event.respondWith(
    isPage
      ? networkFirst(request)
      : HASHED.test(url.pathname)
        ? cacheFirst(request)
        : staleWhileRevalidate(request),
  );
});
