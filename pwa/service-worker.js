const scope = new URL(self.registration.scope)
const cachePrefix = `suneung-timer:${scope.pathname}:`
const cacheName = cachePrefix + APP.version
const shellUrl = scope.href
const assets = new Map(APP.files.map((file) => [new URL(file.path, scope).href, file]))
let preparing

async function verifiedResponse(url, file) {
  const response = await fetch(url, { cache: 'reload', credentials: 'same-origin', redirect: 'error' })
  if (!response.ok || !response.headers.get('content-type')?.toLowerCase().includes(file.contentType)) {
    throw new Error(`Could not load ${file.path}`)
  }

  const digest = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer())
  const integrity = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  if (integrity !== file.integrity) throw new Error(`Build mismatch for ${file.path}`)
  return [url, response]
}

function prepareCache() {
  if (preparing) return preparing
  preparing = (async () => {
    const entries = await Promise.all(Array.from(assets, ([url, file]) => verifiedResponse(url, file)))
    const cache = await caches.open(cacheName)
    try {
      await Promise.all(entries.map(([url, response]) => cache.put(url, response)))
    } catch (error) {
      await caches.delete(cacheName)
      throw error
    }
  })().finally(() => { preparing = undefined })
  return preparing
}

async function cacheReady() {
  if (!(await caches.has(cacheName))) return false
  const cache = await caches.open(cacheName)
  const entries = await Promise.all(Array.from(assets.keys(), (url) => cache.match(url)))
  return entries.every(Boolean)
}

self.addEventListener('install', (event) => {
  event.waitUntil(prepareCache())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names
      .filter((name) => name.startsWith(cachePrefix) && name !== cacheName)
      .map((name) => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener('message', (event) => {
  if (event.data === 'APPLY_TIMER_UPDATE') {
    event.waitUntil(self.skipWaiting())
  } else if (event.data === 'TIMER_OFFLINE_STATUS' && event.ports[0]) {
    event.waitUntil((async () => {
      let ready = await cacheReady().catch(() => false)
      if (!ready) {
        await prepareCache().catch(() => {})
        ready = await cacheReady().catch(() => false)
      }
      event.ports[0].postMessage({ ready })
    })())
  }
})

async function cacheEntry(url) {
  return caches.match(url, { cacheName })
}

async function appNavigation(request) {
  let response
  try {
    response = await fetch(request, { cache: 'no-store' })
  } catch {
    return (await cacheEntry(shellUrl)) ?? Response.error()
  }

  // Respect the host's live access decision before serving the installed shell.
  if (!response.ok || response.redirected || !response.headers.get('content-type')?.includes('text/html')) return response
  const html = await response.clone().text()
  if (!html.includes('<meta name="suneung-timer-shell" content="1"')) return response
  return (await cacheEntry(shellUrl)) ?? response
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  if (request.mode === 'navigate') {
    if (request.url === shellUrl || request.url === new URL('index.html', scope).href) {
      event.respondWith(appNavigation(request))
    }
    return
  }

  if (request.url !== shellUrl && assets.has(request.url)) {
    event.respondWith((async () => (await cacheEntry(request.url)) ?? fetch(request))())
  }
})
