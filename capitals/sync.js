/* Automatic progress sync between your devices, through a secret GitHub Gist in your own account.
   <script src="sync.js" data-prefix="capitalsTrainer."> (the phone home page lists all three prefixes).

   - Each saved key (e.g. capitalsTrainer.quicklearn.v1) is one file in the gist: {"at": <ms>, "value": "<the saved text>"}.
   - Opening a page fetches the gist; anything changed on another device since this one last synced is
     loaded (behind a short "Syncing…" cover, then the page restarts with it).
   - Changes here are sent a few seconds after they happen, when you leave the page, and when you come back online.
   - If both devices changed the same game since they last synced, the most recent change wins.
   - The access token (gist permission only) is kept in this browser; on the Mac apps it lives in a private file
     (~/Library/Application Support/StudyGames/sync.json) that the app's local server reads, so all three apps share it. */
(function () {
	'use strict';
	const me = document.currentScript;
	const PREFIXES = ((me && me.dataset.prefix) || '').split(/\s+/).filter(Boolean);
	if (!PREFIXES.length || !window.localStorage) return;
	const API = 'https://api.github.com';
	const DESC = 'Study Games progress (synced automatically, do not edit)';
	const CFG = 'studySync.config', META = 'studySync.meta';
	const PUSH_DELAY = 6000;
	const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
	const ls = window.localStorage;
	const rawSet = Storage.prototype.setItem.bind(ls), rawRemove = Storage.prototype.removeItem.bind(ls);
	const ours = k => PREFIXES.some(p => String(k).startsWith(p));
	const fileOf = k => k + '.json';
	const keyOf = f => f.replace(/\.json$/, '');

	let cfg = null;            // {token, gistId, login}
	let meta = {};             // key -> {base: remote 'at' last in step with, at: last change here, dirty: bool}
	let pushTimer = null, pushing = false, lastPull = 0, booting = true, touched = false;
	let state = { ok: null, msg: 'Sync is off', when: 0 };
	try { meta = JSON.parse(ls.getItem(META)) || {}; } catch (e) { meta = {}; }
	const saveMeta = () => rawSet(META, JSON.stringify(meta));
	const m = k => (meta[k] = meta[k] || { base: 0, at: 0, dirty: false });

	// ---------- notice every change this page makes to its saved progress ----------
	const proto = Storage.prototype, origSet = proto.setItem, origRemove = proto.removeItem;
	proto.setItem = function (k, v) {
		const before = this === ls && ours(k) ? ls.getItem(k) : undefined;
		origSet.call(this, k, v);
		if (this === ls && ours(k) && before !== String(v)) changed(String(k));
	};
	proto.removeItem = function (k) {
		const had = this === ls && ours(k) && ls.getItem(k) !== null;
		origRemove.call(this, k);
		if (had) changed(String(k));
	};
	function changed(k) {
		const x = m(k); x.at = Date.now(); x.dirty = true; saveMeta();
		schedulePush();
	}
	function schedulePush(ms) {
		if (!cfg) return;
		clearTimeout(pushTimer);
		pushTimer = setTimeout(push, ms == null ? PUSH_DELAY : ms);
	}

	// ---------- talking to GitHub ----------
	async function gh(path, opts) {
		opts = opts || {};
		const r = await fetch(API + path, {
			method: opts.method || 'GET', cache: 'no-store', keepalive: !!opts.keepalive,
			headers: Object.assign({ Authorization: 'Bearer ' + (opts.token || cfg.token), Accept: 'application/vnd.github+json' },
				opts.body ? { 'Content-Type': 'application/json' } : {}),
			body: opts.body ? JSON.stringify(opts.body) : undefined,
		});
		if (r.status === 401) throw Object.assign(new Error('GitHub turned down the access code (it may have expired or been deleted).'), { auth: true });
		if (r.status === 404) throw Object.assign(new Error("The sync file wasn't found on GitHub."), { missing: true });
		if (!r.ok) throw new Error('GitHub answered ' + r.status + '.');
		return r.status === 204 ? null : r.json();
	}
	async function remoteFiles() {
		const g = await gh('/gists/' + cfg.gistId);
		const out = {};
		await Promise.all(Object.keys(g.files || {}).map(async f => {
			const k = keyOf(f); if (!f.endsWith('.json') || !ours(k)) return;
			let text = g.files[f].content;
			if (g.files[f].truncated) text = await (await fetch(g.files[f].raw_url, { cache: 'no-store' })).text();
			try { const x = JSON.parse(text); if (x && typeof x.at === 'number') out[k] = x; } catch (e) {}
		}));
		return out;
	}

	// ---------- pull: take what another device changed ----------
	async function pull() {
		if (!cfg) return false;
		lastPull = Date.now();
		const remote = await remoteFiles();
		const take = [];
		Object.keys(remote).forEach(k => {
			const r = remote[k], x = m(k);
			if (r.at <= x.base) return;                         // nothing new over there
			if (x.dirty && x.at >= r.at) return;                // changed here more recently: ours goes up
			take.push(k);
		});
		// anything here that the gist doesn't have yet goes up too
		Object.keys(ls).filter(ours).forEach(k => { if (!remote[k] && !m(k).dirty) { const x = m(k); x.dirty = true; x.at = x.at || Date.now(); } });
		saveMeta();
		schedulePush(500);
		if (!take.length) { setState(true, 'Synced'); return false; }
		const apply = () => {
			take.forEach(k => {
				const r = remote[k];
				if (r.value == null) rawRemove(k); else rawSet(k, r.value);
				const x = m(k); x.base = r.at; x.at = r.at; x.dirty = false;
			});
			saveMeta();
		};
		if (booting && !touched) { apply(); sessionStorage.setItem('studySync.reloaded', '1'); location.reload(); return true; }
		banner(() => { apply(); location.reload(); });
		setState(true, 'Newer progress on another device');
		return true;
	}

	// ---------- push: send what changed here ----------
	async function push(opts) {
		clearTimeout(pushTimer); pushTimer = null;
		if (!cfg || pushing) return;
		const keys = Object.keys(meta).filter(k => ours(k) && meta[k].dirty);
		if (!keys.length) return;
		pushing = true;
		const files = {}, sent = {};
		keys.forEach(k => { const v = ls.getItem(k); sent[k] = meta[k].at; files[fileOf(k)] = { content: JSON.stringify({ at: meta[k].at, value: v }) }; });
		try {
			await gh('/gists/' + cfg.gistId, { method: 'PATCH', body: { files }, keepalive: !!(opts && opts.keepalive) && JSON.stringify(files).length < 60000 });
			keys.forEach(k => { const x = m(k); x.base = Math.max(x.base, sent[k]); if (x.at === sent[k]) x.dirty = false; });
			saveMeta();
			setState(true, 'Synced');
		} catch (e) {
			setState(false, e.message);
		} finally {
			pushing = false;
			// a change that came in while sending goes on the next round (not while offline: 'online' restarts it)
			if (!pushTimer && navigator.onLine !== false && Object.keys(meta).some(k => ours(k) && meta[k].dirty)) schedulePush();
		}
	}

	// ---------- settings: where the access code lives ----------
	async function loadConfig() {
		if (LOCAL) {
			try { const r = await fetch('/__sync', { cache: 'no-store' }); if (r.ok) { const j = await r.json(); return j && j.token ? j : null; } } catch (e) {}
		}
		try { return JSON.parse(ls.getItem(CFG)); } catch (e) { return null; }
	}
	async function storeConfig(c) {
		if (LOCAL) {
			try {
				const r = await fetch('/__sync', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Study-Sync': '1' }, body: JSON.stringify(c || {}) });
				if (r.ok) { rawRemove(CFG); return; }
			} catch (e) {}
		}
		if (c) rawSet(CFG, JSON.stringify(c)); else rawRemove(CFG);
	}
	async function connect(token) {
		token = token.trim();
		const user = await gh('/user', { token });
		let gist = null;
		for (let page = 1; page <= 5 && !gist; page++) {
			const list = await gh('/gists?per_page=100&page=' + page, { token });
			gist = list.find(g => g.description === DESC);
			if (list.length < 100) break;
		}
		if (!gist) gist = await gh('/gists', { token, method: 'POST', body: { description: DESC, public: false,
			files: { 'README.md': { content: 'Progress for the Study Games (World Capitals, Oscars, Chicago Streets).\nWritten automatically by the games: please leave it alone.\n' } } } });
		cfg = { token, gistId: gist.id, login: user.login };
		await storeConfig(cfg);
		// start fresh against this gist: whatever it already has wins, the rest of this device's progress goes up
		Object.keys(meta).forEach(k => { if (ours(k)) delete meta[k]; });
		saveMeta();
		booting = true; touched = false;
		const reloading = await pull();
		booting = false;
		if (!reloading) await push();
	}
	async function disconnect() {
		cfg = null; await storeConfig(null);
		Object.keys(meta).forEach(k => { if (ours(k)) delete meta[k]; }); saveMeta();
		setState(null, 'Sync is off');
	}

	// ---------- on-screen bits ----------
	const css = `
.sync-pill { display: inline-flex; align-items: center; gap: 0.35rem; background: none; border: 0; padding: 0.2rem 0; margin: 0.1rem 1rem 0.6rem 0; color: var(--muted, #c6b3d6); font: inherit; font-size: 0.85rem; cursor: pointer; }
.sync-pill::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: #8a7a99; }
.sync-pill.ok::before { background: var(--good, #3ddc84); }
.sync-pill.bad::before { background: var(--bad, #ff6b6b); }
.sync-pill span { text-decoration: underline; }
.sync-cover { position: fixed; inset: 0; z-index: 9995; display: grid; place-items: center; background: var(--bg, #20052e); color: var(--muted, #c6b3d6); font: 0.95rem -apple-system, BlinkMacSystemFont, sans-serif; }
.sync-banner { position: fixed; left: 50%; bottom: max(14px, env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 9994; display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; width: max-content; max-width: calc(100vw - 24px); padding: 0.6rem 0.8rem; background: var(--panel, #2a0b3d); color: var(--text, #fff); border: 1px solid var(--border, rgba(255,255,255,.2)); border-radius: 10px; box-shadow: 0 8px 30px rgba(0,0,0,.5); font-size: 0.9rem; }
.sync-banner button { min-height: 34px; padding: 0.3rem 0.8rem; border-radius: 8px; border: 1px solid var(--border, rgba(255,255,255,.2)); background: var(--panel-2, #33124a); color: var(--text, #fff); font: inherit; cursor: pointer; }
.sync-banner .main { background: var(--accent, #8fd6ff); color: #10021a; border-color: transparent; font-weight: 600; }
.sync-card ol { margin: 0.3rem 0 0.6rem 1.1rem; padding: 0; color: var(--muted, #c6b3d6); line-height: 1.45; }
.sync-card a { color: var(--accent, #8fd6ff); }
.sync-card input { width: 100%; min-height: 40px; padding: 0.45rem 0.6rem; border-radius: 8px; border: 1px solid var(--border, rgba(255,255,255,.2)); background: var(--panel-2, #33124a); color: var(--text, #fff); font: 16px ui-monospace, Menlo, monospace; }`;
	let pill = null;
	function setState(ok, msg) {
		state = { ok, msg, when: Date.now() };
		if (!pill) return;
		pill.classList.toggle('ok', ok === true); pill.classList.toggle('bad', ok === false);
		pill.querySelector('span').textContent = ok === null ? 'Set up sync' : ok ? 'Synced' : 'Sync problem';
		pill.title = msg;
	}
	function banner(onLoad) {
		if (document.querySelector('.sync-banner')) return;
		const b = document.createElement('div');
		b.className = 'sync-banner';
		b.innerHTML = '<span>Newer progress from your other device.</span><button class="main">Load it</button><button>Not now</button>';
		b.querySelector('.main').addEventListener('click', onLoad);
		b.querySelector('button:last-child').addEventListener('click', () => b.remove());
		document.body.appendChild(b);
	}
	const ago = t => { const s = Math.round((Date.now() - t) / 1000); return s < 10 ? 'just now' : s < 90 ? s + ' seconds ago' : Math.round(s / 60) + ' minutes ago'; };
	function dialog() {
		const back = document.createElement('div');
		back.className = 'xfer-back';
		const card = document.createElement('div');
		card.className = 'xfer-card sync-card'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true');
		back.appendChild(card);
		const close = () => back.remove();
		back.addEventListener('click', e => { if (e.target === back) close(); });
		const render = () => {
			if (cfg) {
				card.innerHTML = `<button class="xfer-close" aria-label="Close">×</button><h2>Sync</h2>
					<p>On, through a secret gist in <b></b>'s GitHub account. Your progress is sent a few seconds after each change and loaded whenever you open a game.</p>
					<p class="sync-last"></p>
					<div class="xfer-row"><button class="sync-now xfer-main">Sync now</button><button class="sync-off">Turn off on this device</button></div>
					<div class="xfer-status" aria-live="polite"></div>`;
				card.querySelector('b').textContent = cfg.login || 'your';
				card.querySelector('.sync-last').textContent = (state.ok === false ? 'Last try failed: ' + state.msg : state.ok ? 'Last synced ' + ago(state.when) + '.' : '');
				card.querySelector('.sync-now').addEventListener('click', async () => {
					const st = card.querySelector('.xfer-status'); st.classList.remove('bad'); st.textContent = 'Syncing…';
					try { touched = false; booting = true; const re = await pull(); booting = false; if (!re) { await push(); st.textContent = 'Done.'; } }
					catch (e) { st.classList.add('bad'); st.textContent = e.message; }
				});
				card.querySelector('.sync-off').addEventListener('click', async () => { await disconnect(); render(); });
			} else {
				card.innerHTML = `<button class="xfer-close" aria-label="Close">×</button><h2>Set up sync</h2>
					<p>Keeps your progress the same on your Mac and your phone, through a secret gist (a private note) in your GitHub account.</p>
					<ol><li>Open <a href="https://github.com/settings/tokens/new?scopes=gist&description=Study%20Games%20sync" target="_blank" rel="noopener">this GitHub page</a> (it's already filled in: only “gist” is ticked).</li>
					<li>Pick an expiration (“No expiration” is fine), then press <b>Generate token</b> at the bottom.</li>
					<li>Copy the code that starts with <code>ghp_</code> and paste it below. Do this once on your Mac and once on your phone.</li></ol>
					<p>Connect the device with the most progress first: a device you connect later takes the progress already saved.</p>
					<input class="sync-token" type="password" autocomplete="off" spellcheck="false" placeholder="ghp_…">
					<div class="xfer-row"><button class="sync-go xfer-main">Connect</button></div>
					<div class="xfer-status" aria-live="polite"></div>`;
				const go = card.querySelector('.sync-go'), st = card.querySelector('.xfer-status');
				go.addEventListener('click', async () => {
					const t = card.querySelector('.sync-token').value;
					if (!t.trim()) { st.classList.add('bad'); st.textContent = 'Paste the code first.'; return; }
					go.disabled = true; st.classList.remove('bad'); st.textContent = 'Connecting…';
					try { await connect(t); st.textContent = 'Connected.'; render(); }
					catch (e) { st.classList.add('bad'); st.textContent = e.message || "Couldn't connect."; go.disabled = false; }
				});
			}
			card.querySelector('.xfer-close').addEventListener('click', close);
		};
		render();
		document.body.appendChild(back);
	}

	function addPill() {
		const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
		const host = me.dataset.button ? document.querySelector(me.dataset.button) : null;
		pill = document.createElement('button');
		pill.type = 'button'; pill.className = 'sync-pill'; pill.innerHTML = '<span>Set up sync</span>';
		pill.addEventListener('click', dialog);
		if (host) host.replaceWith(pill);
		else {
			const header = document.querySelector('header'); if (!header) return;
			header.insertBefore(pill, header.querySelector('.xfer-open') || header.querySelector('.main-tabs') || null);
		}
		setState(state.ok, state.msg);
	}

	// ---------- start ----------
	['pointerdown', 'keydown'].forEach(t => window.addEventListener(t, () => { touched = true; }, { capture: true, passive: true }));
	document.addEventListener('visibilitychange', () => {
		if (!cfg) return;
		if (document.visibilityState === 'hidden') push({ keepalive: true });
		else if (Date.now() - lastPull > 15000) { booting = false; pull().catch(e => setState(false, e.message)); }
	});
	window.addEventListener('online', () => { if (cfg) schedulePush(500); });
	window.addEventListener('pagehide', () => { if (cfg) push({ keepalive: true }); });

	let cover = null, settled = false;
	const justReloaded = sessionStorage.getItem('studySync.reloaded'); sessionStorage.removeItem('studySync.reloaded');
	document.addEventListener('DOMContentLoaded', () => {
		addPill();
		if (settled || (!LOCAL && !ls.getItem(CFG))) return;     // already done, or never set up here
		if (!justReloaded) { cover = document.createElement('div'); cover.className = 'sync-cover'; cover.textContent = 'Syncing…'; document.body.appendChild(cover); }
		setTimeout(() => { if (cover) { cover.remove(); cover = null; } booting = false; }, 3000);
	});
	(async () => {
		cfg = await loadConfig();
		const uncover = () => { settled = true; if (cover) { cover.remove(); cover = null; } };
		if (!cfg) { uncover(); setState(null, 'Sync is off'); booting = false; return; }
		try { const reloading = await pull(); if (!reloading) uncover(); }
		catch (e) {
			uncover(); setState(false, navigator.onLine === false ? 'Offline: will sync when you are back online' : e.message);
			if (e.missing) { await disconnect(); setState(null, 'The sync gist was deleted: set it up again'); }
		}
		booting = false;
	})();
	window.StudySync = { pull, push, get config() { return cfg; }, get meta() { return meta; }, dialog };
})();
