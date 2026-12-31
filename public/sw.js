// Keeps the app opening without a connection. Your data is handled by the app
// itself, so requests to /api are never cached here.
const CACHE = 'on-pace-1';
const PAGE = '/';
const EXTRAS = ['/manifest.webmanifest', '/icon.svg', '/icon-192.png'];

/** Saves a page together with the scripts and styles it links to. */
async function savePage(response) {
  const cache = await caches.open(CACHE);
  const html = await response.clone().text();
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]);
  // Assets first: a saved page must never point at files that aren't saved.
  await Promise.all(
    assets.map(async (url) => (await cache.match(url)) || cache.add(url)),
  );
  await cache.put(PAGE, response);
  for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/assets/') && !assets.includes(pathname)) await cache.delete(request);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      await savePage(await fetch(PAGE, { cache: 'reload' }));
      await (await caches.open(CACHE)).addAll(EXTRAS);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(openPage(event));
  } else if (url.pathname.startsWith('/assets/') || EXTRAS.includes(url.pathname)) {
    event.respondWith(caches.match(request).then((hit) => hit || fetch(request)));
  }
});

/** The newest version when the connection is good, the saved one otherwise. */
async function openPage(event) {
  const saved = await caches.match(PAGE);
  const fresh = fetch(event.request).then((response) => {
    if (response.ok && response.headers.get('content-type')?.includes('text/html')) {
      event.waitUntil(savePage(response.clone()).catch(() => {}));
    }
    return response;
  });
  if (!saved) return fresh;
  fresh.catch(() => {});
  const slow = new Promise((resolve) => setTimeout(() => resolve(saved), 2500));
  return Promise.race([fresh.catch(() => saved), slow]);
}

// Reminders -------------------------------------------------------------------

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data.json();
  } catch {
    // iPhones turn reminders off for apps that receive one and show nothing.
  }
  event.waitUntil(
    self.registration.showNotification(message.title || 'Time to check in', {
      body: message.body || 'Open On Pace to log today.',
      tag: message.tag || 'reminder',
      icon: '/icon-192.png',
      data: { url: message.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { url } = event.notification.data;
  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (!open) return self.clients.openWindow(url);
      open.postMessage({ open: url });
      return open.focus();
    })(),
  );
});
