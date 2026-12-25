/* Study Games offline helper. Everything comes from the network when there is one (so an update
   never mixes old and new files) and from the copy saved on this device when there isn't. */
const CACHE = 'study-games-21f003d1ee';
self.addEventListener('install', e => {
	e.waitUntil(caches.open(CACHE).then(c => c.addAll(['./', 'index.html', 'manifest.webmanifest', 'icons/icon-180.png'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
	e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
	const req = e.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	if (url.origin !== self.location.origin && url.hostname !== 'cdnjs.cloudflare.com') return;   // GitHub sync etc. go straight through
	e.respondWith(fetch(req).then(res => {
		if (res && (res.ok || res.type === 'opaque')) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
		return res;
	}).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || (req.mode === 'navigate' ? caches.match('./') : Response.error()))));
});
