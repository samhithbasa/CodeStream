// Keeps the game in the browser. It is shown when there is no internet, on any page, and for /app/…
// also while CodeStream itself is still asleep. Everything else goes through untouched.
const KEPT = 'codestream-wake';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => {
  if (e.data?.keep) e.waitUntil(keep().catch(() => {}));
});

async function keep() {
  const list = await fetch('/offline.json', { cache: 'no-store' });
  const page = await fetch('/play', { cache: 'no-store' });
  if (!list.ok || !page.ok || !page.headers.get('X-CodeStream')) return;
  const wanted = (await list.json()).filter((p) => typeof p === 'string' && p.startsWith('/assets/'));
  const box = await caches.open(KEPT);
  // One after the other: the page somebody is reading comes first. The game page itself is
  // changed last, so what is kept always belongs together.
  for (const p of wanted) if (!(await box.match(p))) await box.add(p);
  await box.put('/play', page);
  for (const old of await box.keys()) {
    const { pathname } = new URL(old.url);
    if (pathname !== '/play' && !wanted.includes(pathname)) await box.delete(old);
  }
}

/** The kept page. It is told that nothing else can be reached, so it opens the game at once */
async function game(offline) {
  const kept = await caches.match('/play');
  if (!kept || !offline) return kept;
  const headers = new Headers(kept.headers);
  headers.delete('Content-Encoding');
  headers.delete('Content-Length');
  return new Response((await kept.text()).replace('<html', '<html data-offline="1"'), { headers });
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin || e.request.method !== 'GET') return;
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(url.pathname).then((kept) => kept || fetch(e.request)));
    return;
  }
  if (e.request.mode !== 'navigate') return;
  if (!url.pathname.startsWith('/app/')) {
    if (e.request.destination !== 'document') return;
    e.respondWith(fetch(e.request).catch(async (error) => {
      const kept = await game(true);
      if (kept) return kept;
      throw error;
    }));
    return;
  }
  e.respondWith((async () => {
    // A request made here no longer looks like a visit, so it says that it is one
    const real = fetch(e.request.url, { headers: { Accept: 'text/html', 'X-Visit': '1' }, credentials: 'include', redirect: 'manual' });
    const kept = await game(false);
    if (!kept) return real;
    const late = new Promise((r) => setTimeout(r, 3500));
    const answer = await Promise.race([real.catch(() => null), late]);
    return answer && (answer.headers.get('X-CodeStream') || answer.type === 'opaqueredirect') ? answer : kept;
  })());
});
