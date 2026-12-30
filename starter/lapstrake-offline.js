/* Lapstrake offline: lets pages with planks open without a connection.
   Put this file in the top folder of your site and add data-offline="/lapstrake-offline.js" to the lapstrake.js script tag.
   It keeps only pages a reader has opened that use Lapstrake, and the files on your site those pages need.
   To turn it off, remove data-offline. Each reader's browser clears it on their next visit. */
const KEEP = 'lapstrake-1';
const WAIT = 5000;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

async function put(cache, url, res) {
  if (
    !res.ok ||
    res.type !== 'basic' ||
    /no-store|private/i.test(res.headers.get('cache-control') || '')
  ) {
    return;
  }
  // A stored redirect can't be used to open a page, so keep the plain result.
  await cache.put(
    url,
    res.redirected
      ? new Response(await res.blob(), { status: res.status, headers: res.headers })
      : res,
  );
}

self.addEventListener('message', e => {
  if (!e.data || e.data.lapstrake !== 'keep' || !Array.isArray(e.data.urls)) return;
  e.waitUntil(
    caches.open(KEEP).then(cache =>
      Promise.all(
        e.data.urls
          .filter(u => new URL(u).origin === self.location.origin)
          .map(u =>
            fetch(u)
              .then(r => put(cache, u, r))
              .catch(() => {}),
          ),
      ),
    ),
  );
});
/* Newest first. The kept copy is used only when the site can't be reached, or is very slow. */
self.addEventListener('fetch', e => {
  const q = e.request;
  if (
    q.method !== 'GET' ||
    new URL(q.url).origin !== self.location.origin ||
    q.headers.has('range')
  ) {
    return;
  }
  e.respondWith(
    (async () => {
      const cache = await caches.open(KEEP);
      const url = q.url.split('#')[0];
      const kept = await cache.match(url);
      if (!kept) return fetch(q);
      const live = fetch(q).then(r => {
        e.waitUntil(put(cache, url, r.clone()));
        return r;
      });
      try {
        return await Promise.race([live, new Promise((_, no) => setTimeout(no, WAIT))]);
      } catch (x) {
        live.catch(() => {});
        return kept;
      }
    })(),
  );
});
