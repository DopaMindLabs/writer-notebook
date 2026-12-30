// VERSION and FILES are injected by scripts/offline.mjs.
self.addEventListener('install', (event) => {
  // Keep the open sheet intact and serve the update on the next launch or reload.
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('notebook-') && key !== VERSION) await caches.delete(key)
      }
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return
  const path = url.pathname === '/' ? '/index.html' : url.pathname
  if (FILES.includes(path)) {
    event.respondWith(
      caches.open(VERSION).then(async (cache) => (await cache.match(path)) || fetch(event.request)),
    )
  }
})
