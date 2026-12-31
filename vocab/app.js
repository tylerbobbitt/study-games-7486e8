/* Vocab Trainer: words highlighted on a Kindle, turned into multiple-choice games.
   library.v1   { books: { id: {title, author, added, words: [key]} }, words: { key: {w, on, defs: [[pos, text, source]], pick, own, note, from, seen, look} } }
                pick = which definition is used; own = your own wording (used instead when set); look = 'ok' | 'none' (no definition found) | 'retry' (offline)
   progress.v1  { key: { ln, lr, tn, tr, learned, h, lw } }   learn / review counts, learned = finished in a Learn session, h = recent answers '1'/'0'
   settings.v1  { game, count, set: [keys of the current ten] } */
(function () {
	'use strict';
	const $ = s => document.querySelector(s);
	const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
	const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
	const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
	const P = 'vocabTrainer.';
	const read = (k, d) => { try { return Object.assign(d, JSON.parse(localStorage.getItem(P + k)) || {}); } catch (e) { return d; } };
	const lib = read('library.v1', { books: {}, words: {} });
	const prog = read('progress.v1', {});
	const set = read('settings.v1', { game: 'mixed', count: 20, set: [] });
	const saveLib = () => localStorage.setItem(P + 'library.v1', JSON.stringify(lib));
	const saveProg = () => localStorage.setItem(P + 'progress.v1', JSON.stringify(prog));
	const saveSet = () => localStorage.setItem(P + 'settings.v1', JSON.stringify(set));
	const SET_SIZE = 10, POS = { n: 'noun', v: 'verb', a: 'adjective', r: 'adverb' };

	// ---------- words ----------
	const W = k => lib.words[k];
	const defOf = k => { const x = W(k); return x.own || (x.defs[x.pick] || [])[1] || ''; };
	const posOf = k => { const x = W(k); return (x.defs[x.pick] || x.defs[0] || [])[0] || ''; };
	const active = () => Object.keys(lib.words).filter(k => W(k).on && defOf(k));
	const stat = k => prog[k] || {};
	const missRate = k => {   // all time and lately; never asked = 1/3
		const p = stat(k), n = (p.ln || 0) + (p.tn || 0), r = (p.lr || 0) + (p.tr || 0), err = (n - r + 1) / (n + 3), h = p.h || '';
		let num = 0, den = 0;
		for (let i = 0; i < h.length; i++) { const w = Math.pow(0.6, h.length - 1 - i); den += w; if (h[i] === '0') num += w; }
		return 0.4 * err + 0.6 * (den ? num / den : err);
	};
	function record(k, mode, ok) {
		const p = prog[k] || (prog[k] = {});
		if (mode === 'learn') { p.ln = (p.ln || 0) + 1; if (ok) p.lr = (p.lr || 0) + 1; }
		else { p.tn = (p.tn || 0) + 1; if (ok) p.tr = (p.tr || 0) + 1; }
		p.h = ((p.h || '') + (ok ? '1' : '0')).slice(-12);
		saveProg();
	}
	// does the definition contain the word itself, or a close relative of it?
	const stemOf = w => w.toLowerCase().slice(0, Math.max(4, w.length - 4));
	const leaks = (w, d) => w.toLowerCase().split(' ').some(t => t.length > 3 && d.toLowerCase().split(/[^\p{L}']+/u).some(x => x.startsWith(stemOf(t))));
	const mask = (w, d) => w.split(' ').filter(t => t.length > 3).reduce((s, t) => s.replace(/[\p{L}']+/gu, x => x.toLowerCase().startsWith(stemOf(t)) ? '____' : x), d);
	const bestPick = (w, defs) => Math.max(0, defs.findIndex(d => !leaks(w, d[1])));

	// ---------- dictionary ----------
	const files = {};
	const shardOf = w => w.replace(/[^a-z]/g, '').slice(0, 2);
	async function shard(k) {
		if (!files[k]) files[k] = fetch('dict/' + k + '.json').then(r => { if (r.status === 404) return {}; if (!r.ok) throw new Error('dictionary'); return r.json(); });
		try { return await files[k]; } catch (e) { delete files[k]; throw e; }
	}
	const inDict = async w => { const k = shardOf(w); if (!k) return null; const s = await shard(k); return Object.prototype.hasOwnProperty.call(s, w) ? s[w] : null; };
	// dictionary forms to try for "belies", "cadres", "bifurcated"…
	const RULES = [['ies', 'y', 'nv'], ['ches', 'ch', 'nv'], ['shes', 'sh', 'nv'], ['sses', 'ss', 'nv'], ['xes', 'x', 'nv'], ['ves', 'f', 'n'], ['es', 'e', 'nv'], ['es', '', 'nv'], ['s', '', 'nv'], ['men', 'man', 'n'],
		['ied', 'y', 'v'], ['ed', 'e', 'v'], ['ed', '', 'v'], ['ing', 'e', 'v'], ['ing', '', 'v'], ['iest', 'y', 'a'], ['ier', 'y', 'a'], ['est', '', 'a'], ['est', 'e', 'a'], ['er', '', 'a'], ['er', 'e', 'a']];
	async function lemmas(w) {
		const out = [];
		for (const [end, to, pos] of RULES) {
			if (!w.endsWith(end) || w.length - end.length < 2 || (end === 's' && w.endsWith('ss'))) continue;
			const base = w.slice(0, -end.length) + to, tries = [base];
			if (/^(ed|ing|er|est)$/.test(end) && !to && /([b-df-hj-np-tv-z])\1$/.test(base)) tries.push(base.slice(0, -1));
			for (const b of tries) { const e = await inDict(b), ok = e && e.filter(d => pos.includes(d[0])); if (ok && ok.length && !out.some(o => o.w === b)) out.push({ w: b, defs: ok }); }
		}
		return out;
	}
	// Wiktionary: only the word or phrase is sent. One at a time, spaced out, and slower when it asks for that
	const pause = ms => new Promise(f => setTimeout(f, ms));
	let lastAsk = 0;
	async function askWiktionary(word) {
		for (const wait of [0, 5000, 15000, 30000]) {
			if (wait) await pause(wait);
			await pause(Math.max(0, lastAsk + 1200 - Date.now())); lastAsk = Date.now();
			const r = await fetch('https://en.wiktionary.org/api/rest_v1/page/definition/' + encodeURIComponent(word.replace(/ /g, '_')), { credentials: 'omit', referrerPolicy: 'no-referrer' });
			if (r.status !== 429) return r;
		}
		throw new Error('wiktionary is busy');
	}
	async function wiktionary(word, hops = 0) {
		const r = await askWiktionary(word);
		if (r.status === 404) return null;
		if (!r.ok) throw new Error('wiktionary');
		const defs = [], POSW = { Noun: 'n', 'Proper noun': 'n', Verb: 'v', Adjective: 'a', Adverb: 'r' };
		let base = null;
		((await r.json()).en || []).forEach(sec => (sec.definitions || []).forEach(d => {
			const el = new DOMParser().parseFromString(d.definition || '', 'text/html').body;
			el.querySelectorAll('style, script, ol, ul').forEach(x => x.remove());
			const t = el.textContent.replace(/\s+/g, ' ').trim().replace(/\.$/, '');
			if (!t) return;
			const form = t.match(/^[^.;]*\b(?:plural|participle|singular|past|tense|form|spelling|comparative|superlative) of ([^.;:(]+)/i);
			if (form) { base = base || form[1].trim(); return; }
			if (defs.length < 6) defs.push([POSW[sec.partOfSpeech] || '', t.slice(0, 400), 'wikt']);
		}));
		if (!defs.length && base && hops < 2 && base !== word) return wiktionary(base, hops + 1);
		return defs.length ? { w: word, defs } : null;
	}
	// "…; an adherent of irredentism" → drop the part that gives the word away, when something useful is left
	const trimLeak = (w, d) => { const parts = d[1].split('; '), keep = parts.filter(x => !leaks(w, x)); return keep.length && keep.length < parts.length ? [d[0], keep.join('; '), ...d.slice(2)] : d; };
	const uniq = defs => defs.filter((d, i) => defs.findIndex(x => x[1] === d[1]) === i);
	// → { w, defs, look }
	async function lookup(text) {
		const low = text.toLowerCase();
		let hit = null;
		try {
			const own = await inDict(low), lem = low.includes(' ') ? [] : await lemmas(low);
			if (own) hit = { w: own.every(d => d[2]) ? own[0][2] : low, defs: uniq(own.concat(...lem.map(l => l.defs))).slice(0, 7).map(d => d.slice(0, 2)) };
			else if (lem.length) hit = { w: lem[0].w, defs: lem[0].defs.map(d => d.slice(0, 2)) };
		} catch (e) { return { w: text, defs: [], look: 'retry' }; }
		if (hit && hit.defs.some(d => !leaks(hit.w, d[1]))) return Object.assign(hit, { defs: hit.defs.map(d => trimLeak(hit.w, d)), look: 'ok' });
		// nothing, or only "an advocate of irredentism": see what Wiktionary says
		try {
			const tries = hit ? [hit.w] : [...new Set(/^\p{Lu}/u.test(text) ? [text, low] : [low, text])];
			for (const t of tries) { const x = await wiktionary(t); if (x) return { w: x.w, defs: uniq((hit ? hit.defs : []).concat(x.defs)).map(d => trimLeak(x.w, d)), look: 'ok' }; }
		} catch (e) { return hit ? Object.assign(hit, { look: 'ok' }) : { w: text, defs: [], look: 'retry' }; }
		return hit ? Object.assign(hit, { look: 'ok' }) : { w: text, defs: [], look: 'none' };
	}

	// ---------- reading a notebook export ----------
	const squash = s => String(s || '').replace(/\s+/g, ' ').trim();
	const clean = s => squash(s).replace(/[’‘]/g, "'").replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
	function parseHTML(text) {
		const d = new DOMParser().parseFromString(text, 'text/html'), get = c => squash((d.querySelector(c) || {}).textContent);
		const items = [];
		let head = null;
		// some exports close these blocks with the wrong tag, which nests them: read only each block's own text
		const ownText = el => { const c = el.cloneNode(true); c.querySelectorAll('.noteHeading, .noteText, .sectionHeading').forEach(x => x.remove()); return squash(c.textContent); };
		d.querySelectorAll('.noteHeading, .noteText').forEach(el => {
			if (el.classList.contains('noteHeading')) { head = ownText(el); return; }
			if (!head) return;
			items.push({ note: /^note/i.test(head), where: squash(head.replace(/^.*?\s-\s/, '')), text: ownText(el) }); head = null;
		});
		return { title: get('.bookTitle'), author: get('.authors'), items };
	}
	function parseCSV(text) {
		const rows = []; let row = [], cell = '', q = false;
		text = text.replace(/^\uFEFF/, '');
		for (let i = 0; i < text.length; i++) {
			const c = text[i];
			if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
			else if (c === '"') q = true;
			else if (c === ',') { row.push(cell); cell = ''; }
			else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
			else if (c !== '\r') cell += c;
		}
		row.push(cell); rows.push(row);
		const h = rows.findIndex(r => /annotation type/i.test(r[0] || ''));
		if (h < 0) return { items: [] };
		const top = rows.slice(0, h).map(r => squash(r[0])).filter(Boolean), at = top.findIndex(t => /notes for/i.test(t));
		return { title: top[at + 1], author: squash(top[at + 2]).replace(/^by /i, ''),
			items: rows.slice(h + 1).filter(r => r.length > 3).map(r => ({ note: /^note/i.test(r[0]), where: squash(r[1]), text: squash(r[3]) })) };
	}
	const place = s => (s.match(/location\s*[\d,]+/i) || s.match(/page\s*[\d,]+/i) || [s])[0];
	function sift(items) {
		const words = [], out = { words, passages: 0, notes: 0 };
		items.forEach((it, i) => {
			if (it.note) { out.notes++; return; }
			const t = clean(it.text), n = t ? t.split(' ').length : 0;
			if (!n || n > 4) { out.passages++; return; }
			const next = items[i + 1];
			words.push({ t, where: it.where, note: next && next.note && place(next.where) === place(it.where) ? next.text : '' });
		});
		return out;
	}
	const bookId = t => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 80);
	async function addWord(book, t, where, note, forceOn) {
		const low = t.toLowerCase();
		// already here under the form that was highlighted?
		let key = Object.keys(lib.words).find(k => k === low || (W(k).seen || []).includes(low));
		if (!key || W(key).look === 'retry') {
			const r = await lookup(t), was = key;
			key = r.w.toLowerCase();
			if (was && was !== key) moveKey(was, key);
			const old = W(key);
			if (!old || !old.defs.length) lib.words[key] = Object.assign({ on: true, own: '', note: '', seen: [] }, old, { w: r.w, defs: r.defs, pick: bestPick(r.w, r.defs), look: r.look });
			if (!old) W(key).on = !!forceOn || r.defs.length > 0 || !t.includes(' ');   // undefined phrases start switched off
		}
		const x = W(key);
		if (low !== key && !x.seen.includes(low)) x.seen.push(low);
		if (note && !x.note) x.note = note.slice(0, 300);
		if (where && !x.from) x.from = where;
		const isNew = !book.words.includes(key);
		if (isNew) book.words.push(key);
		return { key, isNew };
	}
	function moveKey(a, b) {
		if (!lib.words[b]) lib.words[b] = lib.words[a];
		delete lib.words[a];
		if (prog[a] && !prog[b]) prog[b] = prog[a];
		delete prog[a];
		Object.values(lib.books).forEach(bk => { bk.words = [...new Set(bk.words.map(k => k === a ? b : k))]; });
		set.set = set.set.map(k => k === a ? b : k);
	}
	let busy = false, message = '', bad = false;
	const say = (t, isBad) => { message = t; bad = !!isBad; const m = $('.msg'); if (m) { m.textContent = t; m.className = 'msg' + (bad ? ' bad' : ''); } };
	async function importFiles(list) {
		if (busy || !list.length) return;
		busy = true; show('words');
		const done = []; let fail = '';
		try {
			for (const f of list) {
				if (/\.pdf$/i.test(f.name)) { fail += `${f.name} is a PDF. Use the HTML (.html) or spreadsheet (.csv) export instead. `; continue; }
				const text = await f.text(), b = /\.csv$/i.test(f.name) ? parseCSV(text) : parseHTML(text);
				if (!b.items.length) { fail += `No Kindle highlights found in ${f.name}. `; continue; }
				const title = b.title || f.name.replace(/( - Notebook)?\.\w+$/i, ''), id = bookId(title), s = sift(b.items);
				const book = lib.books[id] || (lib.books[id] = { title, author: b.author || '', added: Date.now(), words: [] });
				let fresh = 0; const keys = new Set();
				for (let i = 0; i < s.words.length; i++) {
					say(`Looking up ${s.words[i].t} (${i + 1} of ${s.words.length})…`);
					const r = await addWord(book, s.words[i].t, s.words[i].where, s.words[i].note);
					keys.add(r.key); if (r.isNew) fresh++;
				}
				saveLib(); saveProg(); saveSet();
				open.add(id);
				const off = [...keys].filter(k => !W(k).on).length, many = [...keys].filter(k => W(k).on && W(k).defs.length > 1).length;
				done.push(`${title}: ${plural(keys.size, 'word')} found${fresh < keys.size ? ` (${fresh} new)` : ''}${off ? `, ${off} switched off` : ''}. Left out ${plural(s.passages, 'longer passage')} and ${plural(s.notes, 'note')}.${many ? ` ${plural(many, 'word')} ${many === 1 ? 'has' : 'have'} more than one meaning: tap ${many === 1 ? 'it' : 'them'} below to pick the one you met.` : ''}`);
			}
		} catch (e) { fail += "Something went wrong reading that file: " + e.message; }
		busy = false;
		say([...done, fail].filter(Boolean).join(' '), !done.length);
		renderWords();
	}
	async function retryLookups(keys) {
		if (busy) return; busy = true;
		for (const k of keys) {
			say(`Looking up ${W(k).w}…`);
			const bk = Object.values(lib.books).find(b => b.words.includes(k)); if (bk) await addWord(bk, W(k).w);
		}
		busy = false; saveLib(); saveProg(); saveSet();
		const left = Object.values(lib.words).filter(x => x.look === 'retry').length;
		say(left ? `Still couldn't look up ${plural(left, 'word')}. Check your connection.` : 'Done.', !!left); renderWords();
	}

	// ---------- the questions ----------
	const norm = s => s.toLowerCase().replace(/[^a-z]/g, '');
	const RW = window.RANDOM_WORDS || [];
	// 6 choices: the answer, 3 from your list and 2 random words (more random ones while your list is short)
	function options(k) {
		const d = defOf(k), pos = posOf(k), mine = new Set(Object.keys(lib.words)), senses = new Set(W(k).defs.map(x => x[1]));
		const words = new Set([norm(W(k).w)]), defs = new Set([norm(d)]), out = [{ k, w: W(k).w, d, ok: true }];
		const add = (o, max) => {
			if (out.length >= max || words.has(norm(o.w)) || defs.has(norm(o.d)) || senses.has(o.d)) return;
			if (leaks(W(k).w, o.d) || leaks(o.w, d)) return;   // names the other one: too close to being right as well
			words.add(norm(o.w)); defs.add(norm(o.d)); out.push(o);
		};
		// the same kind of word first, so the part of speech doesn't give it away
		const others = shuffle(active().filter(x => x !== k)), same = others.filter(x => posOf(x) === pos);
		[...same, ...others.filter(x => posOf(x) !== pos)].forEach(x => add({ k: x, w: W(x).w, d: defOf(x) }, 4));
		const r = shuffle(RW.filter(x => !mine.has(x[0])));
		[...r.filter(x => x[1] === pos), ...r].some(x => { add({ w: x[0], d: x[2] }, 6); return out.length >= 6; });
		return shuffle(out);
	}

	let X = null;   // the session: { mode: 'learn' | 'review' | 'practice', … }
	const askLimit = (want, n) => Math.max(1, Math.round(want * 0.1), Math.ceil(want / Math.max(n, 1)));
	const newSession = o => Object.assign({ n: 0, right: 0, results: [], missed: new Set(), asked: {}, last: null, cur: null, answered: false }, o);
	function startReview() {
		const pool = active(); if (!pool.length) return;
		const n = set.count, dirs = set.game === 'mixed' ? shuffle(Array.from({ length: n }, (_, i) => i % 2 ? 'word' : 'def')) : Array(n).fill(set.game);
		X = newSession({ mode: 'review', pool, total: n, limit: askLimit(n, pool.length), dirs });
		show('play'); next();
	}
	// same rules as the other games: at most ~10% of the questions each, words you miss a little more likely,
	// and less likely again once asked (much less if you got it right)
	function draw() {
		let ids = X.pool.filter(k => (X.asked[k] || 0) < X.limit);
		if (ids.length > 1) ids = ids.filter(k => k !== X.last);
		const ws = ids.map(k => (0.6 + 1.2 * missRate(k)) * Math.pow(X.missed.has(k) ? 0.8 : 0.5, X.asked[k] || 0));
		let r = Math.random() * ws.reduce((a, b) => a + b, 0);
		for (let i = 0; i < ids.length; i++) { r -= ws[i]; if (r <= 0) return ids[i]; }
		return ids[ids.length - 1];
	}
	function startPractice(keys) {
		const q = shuffle(keys).map((k, i) => ({ k, dir: i % 2 ? 'word' : 'def' }));
		X = newSession({ mode: 'practice', queue: q, total: q.length });
		show('play'); next();
	}
	function startLearn() {
		const ks = currentSet(); if (!ks.length) return;
		X = newSession({ mode: 'learn', set: ks, queue: [...ks.map(k => ({ k, dir: 'study' })), ...shuffle(ks).map(k => ({ k, dir: 'def' })), ...shuffle(ks).map(k => ({ k, dir: 'word' }))], total: ks.length * 3 });
		show('play'); next();
	}
	function next() {
		X.answered = false;
		if (X.mode === 'review') {
			if (X.n >= X.total) return finish();
			const k = draw(); X.asked[k] = (X.asked[k] || 0) + 1; X.last = k;
			X.cur = { k, dir: X.dirs[X.n] };
		} else { if (!X.queue.length) return finish(); X.cur = X.queue.shift(); }
		renderPlay();
	}
	const senseNote = k => {
		const x = W(k), more = x.own ? [] : x.defs.filter((d, i) => i !== x.pick).slice(0, 2);
		return (x.note ? `Your note: ${esc(x.note)}<br>` : '') + (more.length ? 'Also: ' + more.map(d => esc(d[1])).join(' · ') : '');
	};
	function renderPlay() {
		const { k, dir } = X.cur, x = W(k), study = dir === 'study';
		const label = X.mode === 'review' ? 'Review' : X.mode === 'practice' ? 'Practice (not counted)' : study ? 'Learn · study' : dir === 'def' ? 'Learn · pick the meaning' : 'Learn · pick the word';
		const pos = POS[posOf(k)] || '';
		const head = `<div class="play-header"><h2>${label}</h2><button class="btn-secondary" id="exit">Exit</button></div>
			<div class="score-row"><span>${Math.min(X.n + 1, X.total)} / ${X.total}</span><span id="score">${study ? '' : `${X.right} correct`}</span></div><div class="qbar"><div id="qbar-fill" style="width:${100 * X.n / X.total}%"></div></div>`;
		if (study) {
			$('#view-play').innerHTML = `<div class="panel">${head}<div class="card"><div class="word">${esc(x.w)}</div><div class="pos">${pos}</div><div class="def">${esc(defOf(k))}</div>${senseNote(k) ? `<div class="extra">${senseNote(k)}</div>` : ''}</div>
				<button class="btn-primary start" id="next">Next &rarr;</button></div>`;
			X.answered = true;
		} else {
			X.opts = options(k);
			$('#view-play').innerHTML = `<div class="panel">${head}<div class="card">${dir === 'def' ? `<div class="word">${esc(x.w)}</div><div class="pos">${pos}</div>` : `<div class="def">${esc(mask(x.w, defOf(k)))}</div><div class="pos">${pos}</div>`}</div>
				<div class="mc-options ${dir === 'def' ? 'defs' : 'words'}">${X.opts.map((o, i) => `<button class="mc-option" data-i="${i}"><span class="num">${i + 1}</span>${esc(dir === 'def' ? mask(x.w, o.d) : o.w)}</button>`).join('')}</div>
				<div class="feedback" aria-live="polite"></div><button class="btn-primary start" id="next" hidden>Next &rarr;</button></div>`;
			$('.mc-options').addEventListener('click', e => { const b = e.target.closest('.mc-option'); if (b) answer(+b.dataset.i); });
		}
		$('#next').addEventListener('click', advance);
		$('#exit').addEventListener('click', async () => { if (X.n && !(await window.askUser('Leave this session? Answers so far are already saved.'))) return; const m = X.mode; X = null; show(m === 'learn' ? 'learn' : 'review'); });
		$('#page').scrollTop = 0;
	}
	function answer(i) {
		if (X.answered) return;
		X.answered = true;
		const { k, dir } = X.cur, o = X.opts[i], ok = !!o.ok, x = W(k);
		if (X.mode !== 'practice') record(k, X.mode, ok);
		if (ok) X.right++; else X.missed.add(k);
		X.results.push({ k, ok });
		// show what every choice was, so a wrong pick teaches something too
		document.querySelectorAll('.mc-option').forEach((b, j) => {
			b.disabled = true; const c = X.opts[j];
			if (c.ok) b.classList.add('correct'); else if (j === i) b.classList.add('wrong');
			if (!c.ok) b.insertAdjacentHTML('beforeend', `<span class="tag">${esc(dir === 'def' ? c.w : c.d)}</span>`);
		});
		if (!ok && X.mode !== 'review') { X.queue.splice(rnd(Math.min(2, X.queue.length), Math.min(5, X.queue.length)), 0, X.cur); X.total++; }
		const fb = $('.feedback'); fb.className = 'feedback ' + (ok ? 'good' : 'bad');
		fb.innerHTML = `${ok ? '✓ Correct:' : "✗ It's"} <span class="answer">${esc(x.w)}</span>, ${esc(defOf(k))}${senseNote(k) ? `<span class="note">${senseNote(k)}</span>` : ''}${!ok && X.mode !== 'review' ? '<span class="note">It will come up again.</span>' : ''}`;
		$('#score').textContent = `${X.right} correct`;
		const nb = $('#next'); nb.hidden = false; nb.focus({ preventScroll: true }); nb.scrollIntoView({ block: 'nearest' });
	}
	function advance() { if (!X || !X.answered) return; X.n++; next(); }
	document.addEventListener('keydown', e => {
		if (!X || $('#view-play').hidden || document.querySelector('.web-dialog, .xfer-back')) return;
		if (/^[1-6]$/.test(e.key) && !X.answered) answer(+e.key - 1);
		else if (e.key === 'Enter' && X.answered && !e.repeat && document.activeElement !== $('#exit')) { e.preventDefault(); advance(); }
	});
	function finish() {
		const s = X; X = null;
		if (s.mode === 'learn') { s.set.forEach(k => { (prog[k] || (prog[k] = {})).learned = true; }); saveProg(); }
		const keys = s.mode === 'learn' ? s.set : [...new Set(s.results.map(r => r.k))], missed = [...s.missed].filter(k => W(k));
		const row = k => `<li class="${s.missed.has(k) ? 'wrong' : 'right'}"><span>${esc(W(k).w)}<span class="yours">${esc(defOf(k))}</span></span><span class="res">${s.missed.has(k) ? '✗' : '✓'}</span></li>`;
		const good = keys.filter(k => !s.missed.has(k));
		show('done');
		$('#view-done').innerHTML = `<div class="panel"><h2>${s.mode === 'learn' ? 'Set learned' : s.mode === 'practice' ? 'Practice done' : 'Review done'}</h2>
			<div class="big-score">${s.mode === 'learn' ? `${good.length} / ${keys.length}<small>never missed</small>` : `${s.right} / ${s.results.length}<small>${s.mode === 'practice' ? 'practice, not counted' : missed.length ? `${plural(missed.length, 'word')} missed` : 'perfect! 🎉'}</small>`}</div>
			<div class="mode-actions summary-actions">${missed.length && s.mode !== 'practice' ? `<button class="btn-primary" id="mist">Practice just the ${missed.length} I missed</button>` : ''}
				${s.mode === 'learn' ? '<button class="btn-secondary" id="again">Same set again</button><button class="btn-secondary" id="ten">Next set</button>' : s.mode === 'review' ? '<button class="btn-secondary" id="again">Another review</button>' : ''}<button class="btn-secondary" id="home">Done</button></div>
			<ul class="result-list">${missed.length ? '<li class="section">Missed</li>' + missed.map(row).join('') : ''}${good.length ? '<li class="section">Got right</li>' + good.map(row).join('') : ''}</ul></div>`;
		const on = (id, f) => { const b = $(id); if (b) b.addEventListener('click', f); };
		on('#mist', () => startPractice(missed)); on('#again', s.mode === 'learn' ? startLearn : startReview);
		on('#ten', () => { newSet(); show('learn'); }); on('#home', () => show(s.mode === 'learn' ? 'learn' : 'review'));
	}

	// ---------- Learn: a set of ten ----------
	function newSet() {
		const old = new Set(set.set), all = active();
		// words you haven't learned yet, then the ones you miss most
		const rank = shuffle(all.filter(k => !old.has(k))).sort((a, b) => !!stat(a).learned - !!stat(b).learned || missRate(b) - missRate(a));
		set.set = rank.concat(shuffle(all.filter(k => old.has(k)))).slice(0, SET_SIZE); saveSet();
	}
	function currentSet() {
		const ok = new Set(active()); let ks = set.set.filter(k => ok.has(k));
		if (!ks.length && ok.size) { set.set = []; newSet(); ks = set.set; }
		return ks;
	}
	const upload = '<button class="btn-primary start" data-upload>Upload a Kindle notebook</button>';
	const HOW = 'On your iPad: open the book in the Kindle app, open its notebook, tap share, then Export Notebook. Save or send yourself the .html file and upload it here.';
	const empty = () => Object.keys(lib.words).length ? '<div class="panel"><h2>No words switched on</h2><p class="hint">Tick some words, or add definitions, under Words &amp; Progress.</p></div>'
		: `<div class="panel"><h2>Start with a book</h2><p class="hint">${HOW}</p>${upload}</div>`;
	function renderLearn() {
		const ks = currentSet(), all = active();
		$('#view-learn').innerHTML = !ks.length ? empty() : `<div class="panel"><h2>Learn a set of ${ks.length}</h2>
			<p class="hint">See each word with its meaning, then pick the right meaning for each, then the right word. Misses come back until you get them. ${all.filter(k => stat(k).learned).length} of ${all.length} words learned so far.</p>
			<div class="row"><button class="btn-primary" id="go" style="flex:1;min-height:44px">Start &rarr;</button>${all.length > ks.length ? '<button class="btn-secondary" id="swap" style="min-height:44px">Different set</button>' : ''}</div>
			<ul class="set-list">${ks.map(k => `<li><b>${esc(W(k).w)}</b> ${stat(k).learned ? '<span class="tick">✓</span>' : ''} <span class="muted">${esc(defOf(k))}</span></li>`).join('')}</ul></div>`;
		if (ks.length) { $('#go').addEventListener('click', startLearn); if ($('#swap')) $('#swap').addEventListener('click', () => { newSet(); renderLearn(); }); }
	}

	// ---------- Review ----------
	const GAMES = [['def', 'Word → meaning'], ['word', 'Meaning → word'], ['mixed', 'Both']];
	function renderReview() {
		const n = active().length, k = askLimit(set.count, n);
		const seg = (name, list, cur) => `<div class="seg" data-seg="${name}">${list.map(([v, t]) => `<button class="seg-btn${String(v) === String(cur) ? ' active' : ''}" data-val="${v}">${t}</button>`).join('')}</div>`;
		$('#view-review').innerHTML = !n ? empty() : `<div class="panel"><h2>Review</h2><div class="sub-label">Game</div>${seg('game', GAMES, set.game)}
			<div class="sub-label">Questions</div>${seg('count', [5, 10, 20, 30, 50].map(c => [c, c]), set.count)}
			<p class="hint" style="margin:0.9rem 0 0">Drawn from the ${plural(n, 'word')} you have switched on, ${k === 1 ? 'no repeats' : `each at most ${k === 2 ? 'twice' : k + ' times'}`}. Words you miss come up a bit more.</p>
			<button class="btn-primary start" id="go">Start &rarr;</button></div>`;
		if (n) $('#go').addEventListener('click', startReview);
	}
	$('#view-review').addEventListener('click', e => {
		const b = e.target.closest('.seg-btn'); if (!b) return;
		const s = b.parentElement.dataset.seg; set[s] = s === 'count' ? +b.dataset.val : b.dataset.val; saveSet(); renderReview();
	});

	// ---------- Words & Progress ----------
	const open = new Set(); let editing = null;
	const pct = (r, n) => n ? Math.round(100 * r / n) + '%' : '–';
	function bars(ks) {
		const on = ks.filter(k => W(k).on), sum = f => on.reduce((a, k) => a + (stat(k)[f] || 0), 0), learned = on.filter(k => stat(k).learned).length;
		const tn = sum('tn'), tr = sum('tr');
		return `<div class="bars"><span>Learned</span><span class="bar l"><i style="width:${on.length ? 100 * learned / on.length : 0}%"></i></span><span>${learned} / ${on.length}</span>
			<span>Review</span><span class="bar t"><i style="width:${tn ? 100 * tr / tn : 0}%"></i></span><span>${tn ? `${pct(tr, tn)} of ${tn}` : 'none yet'}</span></div>`;
	}
	function wordRow(k, id) {
		const x = W(k), p = stat(k), d = defOf(k), key = id + '|' + k;
		const c = (t, r, n) => `${t} ${n ? `${r || 0}/${n}` : '–'}`;
		return `<div class="word-row${x.on ? '' : ' off'}"><input type="checkbox" data-on="${esc(k)}" ${x.on ? 'checked' : ''} aria-label="Include ${esc(x.w)}">
			<button class="word-main" data-edit="${esc(key)}"><b>${esc(x.w)}</b> ${p.learned ? '<span class="badge">learned</span>' : ''}
				<span class="d ${d ? '' : 'need'}">${d ? esc(d) : x.look === 'retry' ? 'Not looked up yet (no connection)' : 'No definition found: tap to write one'}</span>
				<span class="m">${c('Learn', p.lr, p.ln)} · ${c('Review', p.tr, p.tn)}${!x.own && x.defs.length > 1 ? ` · ${x.defs.length} meanings, tap to choose` : ''}</span></button></div>
			${editing === key ? `<div class="edit">${x.seen.length ? `<div class="muted">Highlighted as ${x.seen.map(s => `“${esc(s)}”`).join(', ')}${x.from ? ' · ' + esc(x.from) : ''}</div>` : x.from ? `<div class="muted">${esc(x.from)}</div>` : ''}
				${x.note ? `<div class="muted">Your note: ${esc(x.note)} <button class="btn-link" data-usenote="${esc(k)}">use as the definition</button></div>` : ''}
				${x.defs.map((f, i) => `<label><input type="radio" name="pick" data-pick="${i}" data-k="${esc(k)}" ${!x.own && x.pick === i ? 'checked' : ''}><span>${POS[f[0]] ? `<i class="muted">${POS[f[0]]}</i> ` : ''}${esc(f[1])}${f[2] ? ' <span class="muted">(Wiktionary)</span>' : ''}</span></label>`).join('')}
				<textarea data-own="${esc(k)}" placeholder="Or write your own definition">${esc(x.own)}</textarea>
				<div class="row"><button class="btn-secondary" data-close>Done</button><button class="btn-link" data-del="${esc(key)}">Remove from this book</button></div></div>` : ''}`;
	}
	function renderWords() {
		const v = $('#view-words'), ks = Object.keys(lib.words), books = Object.entries(lib.books).sort((a, b) => b[1].added - a[1].added);
		const retry = ks.filter(k => W(k).look === 'retry');
		v.innerHTML = `<div class="panel" id="up"><h2>${ks.length ? 'All words' : 'Start with a book'}</h2>${ks.length ? `<p class="stats-overall">${plural(books.length, 'book')} · ${plural(ks.length, 'word')} · ${active().length} in play</p>${bars(ks)}` : ''}
			${upload}<p class="hint" style="margin:0.7rem 0 0">${HOW} Uploading a book again only adds what's new.</p><p class="msg${bad ? ' bad' : ''}" aria-live="polite">${esc(message)}</p>
			${retry.length && !busy ? `<button class="btn-secondary" id="retry" style="margin-top:0.6rem">Look up the ${retry.length} missing</button>` : ''}</div>`
			+ books.map(([id, b]) => `<details class="panel book" data-book="${esc(id)}" ${open.has(id) ? 'open' : ''}><summary><div class="book-top"><span class="book-title">${esc(b.title)}${b.author ? ` <span class="muted">· ${esc(b.author)}</span>` : ''}</span><span class="book-on">${b.words.filter(k => W(k).on).length} of ${b.words.length} on</span></div>${bars(b.words)}</summary>
				${open.has(id) ? `<div class="book-tools row"><button class="btn-secondary" data-all="1">All on</button><button class="btn-secondary" data-all="0">All off</button><form class="add"><input type="search" placeholder="Add a word" aria-label="Add a word" autocapitalize="off" autocomplete="off"><button class="btn-secondary">Add</button></form><button class="btn-link" data-delbook>Delete book</button></div>
				${b.words.slice().sort((a, c) => a.localeCompare(c)).map(k => wordRow(k, id)).join('')}` : ''}</details>`).join('');
		if ($('#retry')) $('#retry').addEventListener('click', () => retryLookups(retry));
	}
	const vw = $('#view-words');
	const refresh = () => { const t = $('#page').scrollTop; renderWords(); $('#page').scrollTop = t; };
	const dropOrphans = () => { const used = new Set(Object.values(lib.books).flatMap(b => b.words)); Object.keys(lib.words).forEach(k => { if (!used.has(k)) { delete lib.words[k]; delete prog[k]; } }); saveLib(); saveProg(); };
	vw.addEventListener('toggle', e => { const d = e.target.closest('[data-book]'); if (!d || !d.isConnected) return; const id = d.dataset.book; if (d.open === open.has(id)) return; if (d.open) open.add(id); else open.delete(id); refresh(); }, true);
	vw.addEventListener('change', e => {
		const t = e.target.dataset;
		if (t.on != null) W(t.on).on = e.target.checked;
		else if (t.pick != null) { W(t.k).pick = +t.pick; W(t.k).own = ''; }
		else if (t.own != null) W(t.own).own = e.target.value.trim();
		else return;
		saveLib();
		if (t.own == null) refresh();
	});
	vw.addEventListener('click', async e => {
		const b = e.target.closest('button'); if (!b) return;
		const bd = b.closest('[data-book]'), id = bd && bd.dataset.book, t = b.dataset;
		if (t.edit) editing = editing === t.edit ? null : t.edit;
		else if (t.close != null) editing = null;
		else if (t.usenote) W(t.usenote).own = W(t.usenote).note;
		else if (t.all != null) lib.books[id].words.forEach(k => { W(k).on = t.all === '1'; });
		else if (t.del) { const k = t.del.slice(t.del.indexOf('|') + 1); if (!(await window.askUser(`Remove “${W(k).w}” from this book? Its stats go too, unless another book has it.`))) return; lib.books[id].words = lib.books[id].words.filter(x => x !== k); editing = null; dropOrphans(); }
		else if (t.delbook != null) { if (!(await window.askUser(`Delete “${lib.books[id].title}” with its words and their stats? This can't be undone.`))) return; delete lib.books[id]; dropOrphans(); message = ''; }
		else return;
		saveLib(); refresh();
	});
	vw.addEventListener('submit', async e => {
		e.preventDefault(); if (busy) return;
		const id = e.target.closest('[data-book]').dataset.book, t = clean(e.target.querySelector('input').value); if (!t) return;
		busy = true; say(`Looking up ${t}…`);
		const r = await addWord(lib.books[id], t, '', '', true); busy = false;
		saveLib(); editing = id + '|' + r.key; say(r.isNew ? `Added ${W(r.key).w}.` : `${W(r.key).w} is already in this book.`); refresh();
	});

	// ---------- screens ----------
	function show(v) {
		['learn', 'review', 'words', 'play', 'done'].forEach(x => { $('#view-' + x).hidden = x !== v; });
		document.body.classList.toggle('playing', v === 'play');
		document.querySelectorAll('#main-tabs .tab').forEach(b => b.classList.toggle('active', b.dataset.view === v));
		if (v === 'learn') renderLearn(); else if (v === 'review') renderReview(); else if (v === 'words') renderWords();
		$('#page').scrollTop = 0;
	}
	$('#main-tabs').addEventListener('click', e => { const b = e.target.closest('.tab'); if (b) show(b.dataset.view); });
	document.addEventListener('click', e => { if (e.target.closest('[data-upload]') && !busy) $('#file').click(); });
	$('#file').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; importFiles(f); });
	const page = $('#page');
	page.addEventListener('dragover', e => { if (!X && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); page.classList.add('drop'); } });
	page.addEventListener('dragleave', () => page.classList.remove('drop'));
	page.addEventListener('drop', e => { page.classList.remove('drop'); if (X) return; e.preventDefault(); importFiles([...e.dataTransfer.files]); });
	show(Object.keys(lib.words).length ? 'learn' : 'words');
	window.__vocab = { lib, prog, set, options, active, lookup, parseHTML, parseCSV, sift, importFiles, askLimit, leaks, mask, get X() { return X; } };
})();
