const files=["NOTICE.txt","icon-180.png","icon-192.png","icon-512.png","icon.svg","index.html","manifest.webmanifest","assets/index-CVxvuDpy.css","assets/index-Df2u6wjq.js"], revision="76c07f772777ef24";
// Cache only files in the build, never API, auth callbacks or other projects.
const base = self.registration.scope
const prefix = 'futari-v1-' + base + '-'
const name = prefix + revision
const shell = files.map((file) => new URL(file, base).href)
self.addEventListener('install', (e) =>
  e.waitUntil(
    caches.open(name).then((c) => c.addAll(shell.map((url) => new Request(url, { cache: 'reload' })))),
  ),
)
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith(prefix) && k !== name) await caches.delete(k)
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (e) => {
  const url = e.request.url === base ? base + 'index.html' : e.request.url
  if (e.request.method === 'GET' && shell.includes(url))
    e.respondWith(caches.open(name).then(async (c) => (await c.match(url)) || fetch(e.request)))
})
