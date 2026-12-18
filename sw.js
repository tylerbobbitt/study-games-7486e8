/* Study Games offline helper. Pages come from the network when there is one (so updates show up
   right away) and from the copy saved on the phone when there isn't. Everything else (scripts, data,
   photos, the map library) is served from the saved copy and refreshed in the background. */
const CACHE = 'study-games-80790814b6';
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
	const same = url.origin === self.location.origin;
	if (!same && url.hostname !== 'cdnjs.cloudflare.com') return;
	const keep = res => { if (res && (res.ok || res.type === 'opaque')) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return res; };
	if (req.mode === 'navigate') {
		e.respondWith(fetch(req).then(keep).catch(() => caches.match(req).then(r => r || caches.match('./'))));
		return;
	}
	e.respondWith(caches.match(req).then(hit => {
		const net = fetch(req).then(keep).catch(() => hit);
		return hit || net;
	}));
});
