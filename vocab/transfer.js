/* Move your progress between devices (Mac app <-> phone) with a code or a small file.
   - On an app page: <script src="transfer.js" data-prefix="capitalsTrainer."> adds a "Transfer progress"
     button to the header; the code holds that app's saved progress.
   - On the phone hub: data-prefix="capitalsTrainer. oscarsTrainer. chicagoTrainer." covers all three, and
     data-button="#some-button" uses that button instead of adding one to the header.
   Loading a code replaces only the progress it contains; everything else is kept. */
(function () {
	'use strict';
	const me = document.currentScript;
	const PREFIXES = ((me && me.dataset.prefix) || '').split(/\s+/).filter(Boolean);
	const TAG = 'STUDYTRAINERS';

	const ask = msg => (window.askUser ? window.askUser(msg) : Promise.resolve(window.confirm(msg)));
	const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
	const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
	async function pipe(bytes, Stream) {
		const out = new Response(new Blob([bytes]).stream().pipeThrough(new Stream('gzip')));
		return new Uint8Array(await out.arrayBuffer());
	}
	const ours = k => PREFIXES.some(p => k.startsWith(p));
	const appsIn = keys => [...new Set(keys.map(k => k.split('.')[0].replace('Trainer', '')))];
	const nameOf = a => ({ capitals: 'World Capitals', oscars: 'Oscars', chicago: 'Chicago Streets', presidents: 'Presidents', sports: 'Sports Champions',
		states: 'US States', parks: 'National Parks', landmarks: 'World Landmarks', cities: 'World Cities', elements: 'Periodic Table', vocab: 'Vocab' }[a] || a);

	async function makeCode() {
		const data = {};
		Object.keys(localStorage).filter(ours).sort().forEach(k => { data[k] = localStorage.getItem(k); });
		const json = new TextEncoder().encode(JSON.stringify({ v: 1, at: Date.now(), data }));
		if (window.CompressionStream) return { code: `${TAG}:z:${b64(await pipe(json, CompressionStream))}`, n: Object.keys(data).length, keys: Object.keys(data) };
		return { code: `${TAG}:j:${b64(json)}`, n: Object.keys(data).length, keys: Object.keys(data) };
	}
	async function readCode(text) {
		const m = String(text).trim().replace(/\s+/g, '').match(new RegExp(`^${TAG}:([zj]):(.+)$`));
		if (!m) throw new Error("That doesn't look like a progress code.");
		let bytes = unb64(m[2]);
		if (m[1] === 'z') {
			if (!window.DecompressionStream) throw new Error('This browser is too old to read that code.');
			bytes = await pipe(bytes, DecompressionStream);
		}
		const obj = JSON.parse(new TextDecoder().decode(bytes));
		if (!obj || typeof obj.data !== 'object') throw new Error("That code is damaged.");
		return obj;
	}
	async function load(text, status) {
		let obj;
		try { obj = await readCode(text); } catch (e) { status(e.message || "Couldn't read that code.", true); return; }
		const keys = Object.keys(obj.data).filter(ours);
		if (!keys.length) { status("That code has no progress for this game.", true); return; }
		const when = obj.at ? new Date(obj.at).toLocaleString() : 'an unknown time';
		const apps = appsIn(keys).map(nameOf).join(', ');
		if (!(await ask(`Replace your progress here for ${apps} with the copy saved ${when}? This replaces what's saved on this device for ${appsIn(keys).length > 1 ? 'those games' : 'that game'}.`))) return;
		keys.forEach(k => { const v = obj.data[k]; if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); });
		status('Loaded. Restarting…');
		setTimeout(() => location.reload(), 600);
	}

	const css = `
.xfer-open { background: none; border: 0; padding: 0.2rem 0; margin: 0.1rem 0 0.6rem; color: var(--muted, #c6b3d6); font: inherit; font-size: 0.85rem; text-decoration: underline; cursor: pointer; }
.xfer-back { position: fixed; inset: 0; z-index: 9990; display: grid; place-items: center; padding: 1rem; background: rgba(0,0,0,.6); }
.xfer-card { width: 100%; max-width: 460px; max-height: calc(100dvh - 2rem); overflow: auto; background: var(--panel, #2a0b3d); color: var(--text, #fff); border: 1px solid var(--border, rgba(255,255,255,.15)); border-radius: 12px; padding: 1.1rem 1.2rem; box-shadow: 0 12px 40px rgba(0,0,0,.5); font-size: 0.95rem; }
.xfer-card h2 { margin: 0 0 0.4rem; font-size: 1.15rem; }
.xfer-card h3 { margin: 1rem 0 0.35rem; font-size: 0.95rem; }
.xfer-card p { margin: 0.2rem 0 0.5rem; color: var(--muted, #c6b3d6); line-height: 1.4; }
.xfer-card textarea { width: 100%; height: 4.2rem; resize: vertical; background: var(--panel-2, #33124a); color: var(--text, #fff); border: 1px solid var(--border, rgba(255,255,255,.15)); border-radius: 8px; padding: 0.45rem; font: 12px/1.3 ui-monospace, Menlo, monospace; word-break: break-all; }
.xfer-row { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.45rem; }
.xfer-row button, .xfer-row label { flex: 1 1 auto; min-height: 38px; padding: 0.45rem 0.7rem; border-radius: 8px; border: 1px solid var(--border, rgba(255,255,255,.2)); background: var(--panel-2, #33124a); color: var(--text, #fff); font: inherit; cursor: pointer; text-align: center; }
.xfer-row .xfer-main { background: var(--accent, #8fd6ff); color: #10021a; border-color: transparent; font-weight: 600; }
.xfer-status { min-height: 1.2em; margin-top: 0.5rem; font-size: 0.88rem; color: var(--good, #3ddc84); }
.xfer-status.bad { color: var(--bad, #ff6b6b); }
.xfer-close { float: right; background: none; border: 0; color: var(--muted, #c6b3d6); font-size: 1.4rem; line-height: 1; cursor: pointer; }`;

	async function open() {
		const back = document.createElement('div');
		back.className = 'xfer-back';
		back.innerHTML = `<div class="xfer-card" role="dialog" aria-modal="true" aria-label="Transfer progress">
			<button class="xfer-close" aria-label="Close">×</button>
			<h2>Transfer progress</h2>
			<p>Move your levels, streaks and stats between your Mac and your phone.</p>
			<h3>1 · Copy from this device</h3>
			<textarea class="xfer-out" readonly>Making your code…</textarea>
			<div class="xfer-row"><button class="xfer-copy xfer-main">Copy code</button><button class="xfer-save">Save as file</button></div>
			<h3>2 · Load on the other device</h3>
			<textarea class="xfer-in" placeholder="Paste a progress code here"></textarea>
			<div class="xfer-row"><button class="xfer-load xfer-main">Load code</button><label>Load a file<input class="xfer-file" type="file" accept=".txt,text/plain" hidden></label></div>
			<div class="xfer-status" aria-live="polite"></div></div>`;
		const $ = s => back.querySelector(s);
		const status = (msg, bad) => { const s = $('.xfer-status'); s.textContent = msg; s.classList.toggle('bad', !!bad); };
		const close = () => { back.remove(); document.removeEventListener('keydown', esc, true); };
		const esc = e => { if (e.key === 'Escape' && !document.querySelector('.web-dialog')) { e.stopPropagation(); close(); } };
		document.addEventListener('keydown', esc, true);
		back.addEventListener('click', e => { if (e.target === back) close(); });
		$('.xfer-close').addEventListener('click', close);
		document.body.appendChild(back);

		let made = null;
		try { made = await makeCode(); $('.xfer-out').value = made.n ? made.code : 'No progress saved on this device yet.'; }
		catch (e) { $('.xfer-out').value = "Couldn't make a code: " + e.message; }
		$('.xfer-copy').addEventListener('click', async () => {
			if (!made || !made.n) return status('Nothing to copy yet.', true);
			try { await navigator.clipboard.writeText(made.code); status('Copied. Paste it into the other device (Notes, Messages, AirDrop…).'); }
			catch (e) { $('.xfer-out').select(); status('Select the code above and copy it.', true); }
		});
		$('.xfer-save').addEventListener('click', () => {
			if (!made || !made.n) return status('Nothing to save yet.', true);
			const a = document.createElement('a');
			a.href = URL.createObjectURL(new Blob([made.code], { type: 'text/plain' }));
			a.download = `study-progress-${appsIn(made.keys).join('-')}-${new Date().toISOString().slice(0, 10)}.txt`;
			document.body.appendChild(a); a.click(); a.remove();
			setTimeout(() => URL.revokeObjectURL(a.href), 5000);
			status('Saved.');
		});
		$('.xfer-load').addEventListener('click', () => {
			const t = $('.xfer-in').value;
			if (!t.trim()) return status('Paste a code first.', true);
			load(t, status);
		});
		$('.xfer-file').addEventListener('change', async e => {
			const f = e.target.files[0]; e.target.value = '';
			if (f) load(await f.text(), status);
		});
	}

	function init() {
		const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
		let btn = me && me.dataset.button ? document.querySelector(me.dataset.button) : null;
		if (!btn) {
			const header = document.querySelector('header');
			if (!header) return;
			btn = document.createElement('button');
			btn.type = 'button'; btn.className = 'xfer-open'; btn.textContent = 'Transfer progress';
			const tabs = header.querySelector('.main-tabs');
			header.insertBefore(btn, tabs || null);
		}
		btn.addEventListener('click', open);
	}
	window.ProgressTransfer = { open, makeCode, readCode };
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
