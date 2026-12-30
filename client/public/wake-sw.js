// Lets returning visitors play while CodeStream itself is still asleep: it answers for /app/… when
// the server is slow or somebody else answers in its place. Everything else goes through untouched.
const KEPT = 'codestream-wake';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => {
  if (!Array.isArray(e.data?.keep)) return;
  e.waitUntil((async () => {
    const page = await fetch('/play', { cache: 'no-store' });
    if (!page.ok || !page.headers.get('X-CodeStream')) return;
    const wanted = new Set(['/play', ...e.data.keep.map((u) => new URL(u, self.location.origin)).filter((u) => u.origin === self.location.origin && u.pathname.startsWith('/assets/')).map((u) => u.pathname)]);
    const box = await caches.open(KEPT);
    await box.put('/play', page);
    await Promise.all([...wanted].filter((p) => p !== '/play').map(async (p) => (await box.match(p)) || box.add(p)));
    for (const old of await box.keys()) if (!wanted.has(new URL(old.url).pathname)) await box.delete(old);
  })().catch(() => {}));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin || e.request.method !== 'GET') return;
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(url.pathname).then((kept) => kept || fetch(e.request)));
    return;
  }
  if (e.request.mode !== 'navigate') return;
  e.respondWith((async () => {
    // A request made here no longer looks like a visit, so it says that it is one
    const real = fetch(e.request.url, { headers: { Accept: 'text/html', 'X-Visit': '1' }, credentials: 'include', redirect: 'manual' });
    const kept = await caches.match('/play');
    if (!kept) return real;
    const late = new Promise((r) => setTimeout(r, 3500));
    const answer = await Promise.race([real.catch(() => null), late]);
    return answer && (answer.headers.get('X-CodeStream') || answer.type === 'opaqueredirect') ? answer : kept;
  })());
});
