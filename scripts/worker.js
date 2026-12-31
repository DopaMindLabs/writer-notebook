// VERSION and FILES are injected by scripts/offline.mjs.
self.addEventListener('install', (event) => {
  // Keep the open sheet intact and serve the update on the next launch or reload.
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(FILES.map((path) => new Request(path, { cache: 'no-store' }))))
      .then(() => self.skipWaiting()),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('notebook-') && key !== VERSION) await caches.delete(key)
      }
      await self.clients.claim()
      for (const page of await self.clients.matchAll({ type: 'window' })) {
        page.postMessage({ type: 'release', version: VERSION.slice('notebook-'.length) })
      }
    })(),
  )
})
async function openNotebook(request) {
  // An old worker may handle the first navigation after a deployment. Never
  // return its cached HTML while the current release is reachable online.
  try {
    const response = await fetch(request, { cache: 'no-store' })
    if (response.ok) return response
    return (await caches.match('/index.html', { cacheName: VERSION })) || response
  } catch (error) {
    const saved = await caches.match('/index.html', { cacheName: VERSION })
    if (saved) return saved
    throw error
  }
}
self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  const path = url.pathname
  if (path === '/' || path === '/index.html' || path === '/latest') {
    event.respondWith(openNotebook(request))
  } else if (FILES.includes(path)) {
    event.respondWith(
      caches.match(path, { cacheName: VERSION }).then((saved) => saved || fetch(request)),
    )
  }
})
