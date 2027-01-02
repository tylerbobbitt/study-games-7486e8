/* Study Games offline helper. Everything comes from the network when there is one (so an update
   never mixes old and new files) and from the copy saved on this device when there isn't. */
const CACHE = 'study-games-v2-a9e1985ea9';
self.addEventListener('install', e => {
	e.waitUntil(caches.open(CACHE).then(c => c.addAll(['./', 'index.html', 'manifest.webmanifest', 'icons/icon-180.png'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
	e.waitUntil((async () => {
		const ks = await caches.keys(), early = ks.some(k => /^study-games-(?!v2-)/.test(k));
		await Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)));
		await self.clients.claim();
		// once only: the first helper could open a page from an old saved copy, so reload it with the current one
		if (early) (await self.clients.matchAll({ type: 'window' })).forEach(c => { if (c.navigate) c.navigate(c.url).catch(() => {}); });
	})());
});
self.addEventListener('fetch', e => {
	const req = e.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	if (url.origin !== self.location.origin && url.hostname !== 'cdnjs.cloudflare.com') return;   // GitHub sync etc. go straight through
	// pages are always checked with the server (scripts and styles carry their version in the address)
	const get = req.mode === 'navigate' ? fetch(req.url, { cache: 'no-cache', credentials: 'same-origin', redirect: 'manual' }) : fetch(req);
	e.respondWith(get.then(res => {
		if (res && (res.ok || res.type === 'opaque')) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
		return res;
	}).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || (req.mode === 'navigate' ? caches.match('./') : Response.error()))));
});
