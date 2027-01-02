/* Vocab Trainer: words highlighted on a Kindle, turned into multiple-choice games.
   library.v1   { books: { id: {title, author, added, words: [key]} }, words: { key: {w, on, defs: [[pos, text, source, example]], picks, own, ownPos, ownEx, note, from, seen, look} } }
                picks = the meanings used in the games (positions in defs, or 'own' for your own wording); ex = 1 once example sentences were looked for; ipa = how it's said ('' = none found); look = 'ok' | 'none' (no definition found) | 'retry' (offline)
   progress.v1  { key: { ln, lr, tn, tr, learned, h, lw } }   learn / review counts, learned = finished in a Learn session, h = recent answers '1'/'0'
   settings.v1  { game, count, set: [keys of the current ten], dailyCount: 5-20,
                daily: { date, words: [twenty; the first dailyCount are in play], tests: [[right, asked]], learned: false or [keys] } } */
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
	const set = read('settings.v1', { game: 'mixed', count: 20, set: [], daily: null, dailyCount: 5 });
	// `pick` (the main meaning) is saved beside `picks` so that a device still running the first version can use the words too
	const mainPick = x => { const i = (x.picks || []).find(i => i !== 'own'); return i == null ? 0 : i; };
	const saveLib = () => { Object.values(lib.words).forEach(x => { x.pick = mainPick(x); }); localStorage.setItem(P + 'library.v1', JSON.stringify(lib)); };
	const saveProg = () => localStorage.setItem(P + 'progress.v1', JSON.stringify(prog));
	const saveSet = () => localStorage.setItem(P + 'settings.v1', JSON.stringify(set));
	const SET_SIZE = 10, POS = { n: 'noun', v: 'verb', a: 'adjective', r: 'adverb' };

	// ---------- words ----------
	const W = k => lib.words[k];
	// one meaning: { id, pos, d, ex }
	const sense = (k, id) => { const x = W(k); if (id === 'own') return x.own ? { id, pos: x.ownPos || '', d: x.own, ex: x.ownEx || '' } : null; const f = x.defs[id]; return f ? { id, pos: f[0], d: f[1], ex: f[3] || '' } : null; };
	const senses = k => W(k).picks.map(id => sense(k, id)).filter(Boolean);   // the meanings in play
	const defOf = k => (senses(k)[0] || { d: '' }).d;
	const POS_ORDER = ['n', 'v', 'a', 'r'];
	const posName = p => POS[p] || p || '';
	const pick1 = a => a[Math.floor(Math.random() * a.length)];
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

	// Every word with a definition always has a main meaning in play, whichever version saved it
	Object.values(lib.words).forEach(x => {
		x.defs = x.defs || []; x.seen = x.seen || [];
		if (!Array.isArray(x.picks)) { x.picks = x.own ? ['own'] : [x.pick]; if (x.own) x.ownPos = (x.defs[x.pick] || x.defs[0] || [''])[0]; }
		else if (x.pick != null && x.pick !== mainPick(x)) x.picks = [x.pick];   // changed on a device with the first version
		x.picks = x.picks.filter(i => i === 'own' ? x.own : x.defs[i]);
		if (!x.picks.length) x.picks = x.own ? ['own'] : [bestPick(x.w, x.defs)];
	});

	// ---------- dictionary ----------
	const pause = ms => new Promise(f => setTimeout(f, ms));
	const files = {};
	const shardOf = w => w.replace(/[^a-z]/g, '').slice(0, 2);
	async function shard(k) {
		const get = () => fetch('dict/' + k + '.json').then(r => { if (r.status === 404) return {}; if (!r.ok) throw new Error('dictionary'); return r.json(); });
		if (!files[k]) files[k] = get().catch(() => pause(700).then(get)).catch(() => pause(2000).then(get));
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
		const defs = [], POSW = { Noun: 'n', 'Proper noun': 'n', Verb: 'v', Adjective: 'a', Adverb: 'r', Participle: 'v' };
		let base = null;
		((await r.json()).en || []).forEach(sec => (sec.definitions || []).forEach(d => {
			const el = new DOMParser().parseFromString(d.definition || '', 'text/html').body;
			el.querySelectorAll('style, script, ol, ul').forEach(x => x.remove());
			const t = el.textContent.replace(/\s+/g, ' ').trim().replace(/\.$/, '');
			if (!t) return;
			const form = t.match(/^[^.;]*\b(?:plural|participle|singular|past|tense|form|spelling|comparative|superlative) of ([^.;:(]+)/i);
			if (form) { base = base || form[1].trim(); return; }
			if (defs.length < 6) defs.push([POSW[sec.partOfSpeech] || (sec.partOfSpeech || '').toLowerCase(), t.slice(0, 400), 'wikt', sentence(word, (d.parsedExamples || []).map(x => x.example))]);
		}));
		if (!defs.length && base && hops < 2 && base !== word) return wiktionary(base, hops + 1);
		return defs.length ? { w: word, defs } : null;
	}
	// "…; an adherent of irredentism" → drop the part that gives the word away, when something useful is left
	const trimLeak = (w, d) => { const parts = d[1].split('; '), keep = parts.filter(x => !leaks(w, x)); return keep.length && keep.length < parts.length ? [d[0], keep.join('; '), ...d.slice(2)] : d; };
	// the first example that is a real sentence and uses the word
	function sentence(w, list) {
		const ok = (list || []).map(h => { const b = new DOMParser().parseFromString(h || '', 'text/html').body; b.querySelectorAll('style, script').forEach(x => x.remove()); return squash(b.textContent); })
			.filter(t => t && t.length <= 200 && leaks(w, t));
		return ok.find(t => t.split(' ').length >= 5) || ok[0] || '';
	}
	const uniq = defs => defs.filter((d, i) => defs.findIndex(x => x[1] === d[1]) === i);
	const fromDict = d => [d[0], d[1], '', d[3] || ''];
	// → { w, defs, look }
	async function lookup(text) {
		const low = text.toLowerCase();
		let hit = null;
		try {
			const own = await inDict(low), lem = low.includes(' ') ? [] : await lemmas(low);
			if (own) hit = { w: own.every(d => d[2]) ? own[0][2] : low, defs: uniq(own.concat(...lem.map(l => l.defs))).slice(0, 14).map(fromDict) };
			else if (lem.length) hit = { w: lem[0].w, defs: lem[0].defs.map(fromDict) };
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
			if (!old || !old.defs.length) lib.words[key] = Object.assign({ on: true, own: '', note: '', seen: [] }, old, { w: r.w, defs: r.defs, picks: [bestPick(r.w, r.defs)], look: r.look });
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
		if (set.daily) ['words', 'learned'].forEach(f => { if (Array.isArray(set.daily[f])) set.daily[f] = [...new Set(set.daily[f].map(k => k === a ? b : k))]; });
	}
	// Example sentences for the meanings in play that have none yet: the dictionary first, then Wiktionary
	const STOP = new Set('a an the of to or and in on by for with from as is be being been that which who whom whose this these those it its at not no something someone somebody one person thing things state act quality having used especially any other into than more very often etc'.split(' '));
	const gist = t => new Set(t.toLowerCase().split(/[^a-z]+/).filter(x => x.length > 2 && !STOP.has(x)).map(x => x.slice(0, 6)));
	const alike = (a, b) => { const A = gist(a), B = gist(b); let n = 0; A.forEach(x => { if (B.has(x)) n++; }); return n / Math.max(1, Math.min(A.size, B.size)); };
	const wantsEx = k => { const x = W(k); return x && x.ex !== 1 && x.on && x.picks.some(i => i !== 'own' && x.defs[i] && !x.defs[i][3]); };
	let finding = false;
	async function findSentences() {
		if (finding) return; finding = true;
		try {
			for (const k of Object.keys(lib.words).filter(wantsEx)) {   // dictionary: quick, all at once
				const x = W(k), rows = await inDict(k);
				(rows || []).forEach(d => { const f = d[3] && x.defs.find(y => !y[3] && y[0] === d[0] && d[1].includes(y[1])); if (f) f[3] = d[3]; });
				x.defs.forEach((f, i) => { const same = (rows || []).filter(d => d[0] === f[0]); if (!f[3] && f[2] && x.picks.includes(i) && same.length === 1 && same[0][3] && leaks(x.w, same[0][1])) f[3] = same[0][3]; });
			}
			saveLib();
			for (const k of Object.keys(lib.words)) {
				if (!wantsEx(k)) continue;
				await pause(2500);   // no hurry: this runs behind the games
				const w = await wiktionary(W(k).w), x = W(k); if (!x) continue;
				x.picks.forEach(i => {
					const f = i !== 'own' && x.defs[i]; if (!f || f[3] || !w) return;
					// only a sentence for the same meaning will do
					const best = w.defs.filter(d => d[0] === f[0]).map(d => [alike(d[1], f[1]), d]).sort((a, b) => b[0] - a[0])[0];
					if (best && best[1][3] && best[0] >= 0.34) f[3] = best[1][3];
				});
				x.ex = 1; saveLib();
			}
		} catch (e) { /* offline or busy: tried again next time */ }
		finding = false;
	}
	// ---------- how words are said ----------
	// The spelling-out comes from Wiktionary, many words in one request; the voice is the device's own
	const single = w => !/\s/.test(w);
	function ipaOf(text) {
		const en = (text.split(/^==\s*English\s*==\s*$/m)[1] || '').split(/^==[^=]/m)[0];
		const found = [];
		en.split('\n').forEach(line => (line.match(/\{\{IPA\|en\|[^{}]*\}\}/g) || []).forEach(t => {
			const forms = t.slice(2, -2).split('|').slice(2).map(a => a.replace(/<[^>]*>/g, '').trim()).filter(a => /^[/[].+[/\]]$/.test(a));
			if (forms.length) found.push([/\b(US|GA|GenAm|General American|North America)\b/.test(line), forms.find(f => f[0] === '/') || forms[0]]);
		}));
		return (found.find(f => f[0]) || found[0] || [0, ''])[1];
	}
	// the dictionary's phonetic symbols as a spelling anyone can read: /kəˈpɹɪʃəs/ -> kuh-PRISH-us (capitals = stressed)
	const respell = (() => {
		const V2 = { 'eɪ': 'ay', 'aɪ': 'igh', 'aʊ': 'ow', 'ɔɪ': 'oy', 'oʊ': 'oh', 'əʊ': 'oh', 'eə': 'air', 'ɛə': 'air', 'ɪə': 'eer', 'ʊə': 'oor', 'ju': 0 };
		// [with nothing after it, with a consonant after it]
		const V1 = { i: ['ee', 'ee'], 'ɪ': ['ih', 'i'], 'ɨ': ['ih', 'i'], 'ᵻ': ['ih', 'i'], y: ['oo', 'oo'], e: ['eh', 'e'], 'ɛ': ['eh', 'e'], 'æ': ['a', 'a'], a: ['ah', 'a'], 'ɑ': ['ah', 'ah'], 'ɒ': ['ah', 'o'], 'ɔ': ['aw', 'aw'], o: ['oh', 'oh'], 'ʊ': ['oo', 'oo'], 'ɵ': ['oo', 'oo'], u: ['oo', 'oo'], 'ʉ': ['oo', 'oo'], 'ʌ': ['uh', 'u'], 'ɐ': ['uh', 'u'], 'ə': ['uh', 'u'], 'ɚ': ['ur', 'ur'], 'ɝ': ['ur', 'ur'], 'ɜ': ['ur', 'ur'] };
		const C2 = { 'tʃ': 'ch', 'dʒ': 'j' }, C1 = { 'ɹ': 'r', r: 'r', 'ɾ': 't', 'θ': 'th', 'ð': 'th', 'ʃ': 'sh', 'ʒ': 'zh', 'ŋ': 'ng', j: 'y', 'ɡ': 'g', g: 'g', x: 'kh', 'ɫ': 'l', 'ʍ': 'wh', 'ʧ': 'ch', 'ʤ': 'j' };
		'bdfhklmnpstvwz'.split('').forEach(c => { C1[c] = c; });
		const WITH_R = { i: 'eer', 'ɪ': 'eer', e: 'air', 'ɛ': 'air', 'æ': 'air', 'ɑ': 'ar', a: 'ar', 'ɒ': 'or', 'ɔ': 'or', o: 'or', 'oʊ': 'or', 'ʊ': 'oor', u: 'oor', 'ə': 'ur', 'ʌ': 'ur', 'ɚ': 'ur', 'ɝ': 'ur', 'ɜ': 'ur', 'aɪ': 'ire', 'eɪ': 'air', 'aʊ': 'our' };
		const SHORT = new Set(['ɪ', 'ɛ', 'e', 'æ', 'ʌ', 'ə', 'ʊ', 'ɑ', 'ɒ', 'a']);
		const starts = cs => { const c = cs.map(x => x.o).join(' '); return cs.length < 2 ? c !== 'ng' : /^(s [ptk]( [lry])?|s k w|s [lwmnf]|[pbkgf] [lr]|(t|d|th|sh) r|(t|d|k|g|th) w|[pbkgfvmnh] y|[td] y)$/.test(c); };
		return text => {
			let s = text.normalize('NFD').replace(/\([jɪ]\)/g, '').replace(/^[/[]|[/\]]$/g, '').replace(/[()͜͡ːˑʰʔ‿|]/g, '').replace(/\u0329/g, '=').replace(/[\u0300-\u036f\u02d0-\u02ff]/g, '').replace(/ɜɹ|ɝɹ/g, 'ɝ').trim();
			if (/[,~]/.test(s)) s = s.split(/[,~]/)[0].trim();
			const syl = []; let cur = null, on = [], stress = false, edge = false;
			// consonants met since the last vowel go to the end of that syllable or the start of the next
			const place = fixed => {
				if (cur && !fixed) { let n = 0; while (n < on.length && !starts(on.slice(n))) n++; cur.end.push(...on.splice(0, n)); }
				else if (cur && fixed != null) { cur.end.push(...on.splice(0, fixed)); }
			};
			for (let i = 0; i < s.length;) {
				const two = s.slice(i, i + 2), one = s[i];
				if ('ˈˌ. -'.includes(one)) { if (cur && !edge) { cur.end.push(...on); on = []; } edge = true; if (one === 'ˈ') stress = true; if (one !== '.') { if (cur) cur.hard = true; } i++; continue; }
				const vowel = V2[two] ? two : V1[one] ? one : null;
				if (vowel || s[i + 1] === '=') {
					let v = vowel, extra = [];
					if (!v) { v = 'ə'; extra = [{ o: C1[one] }]; if (!C1[one]) return ''; }
					if (!edge) place(0);
					cur = { on, v, end: extra, stress }; on = []; syl.push(cur); stress = false; edge = false;
					i += vowel ? vowel.length : 2; continue;
				}
				const c = C2[two] || C1[one]; if (!c) return '';
				on.push({ o: c }); i += C2[two] ? 2 : 1;
			}
			if (!cur) return '';
			cur.end.push(...on);
			syl.forEach((a, i) => {
				const b = syl[i + 1]; if (!b || a.end.length || !b.on.length) return;
				const r = b.on.length === 1 && b.on[0].o === 'r';
				if (r && /r$/.test(V2[a.v] || '')) b.on = [];   // the r is already in "air", "eer"
				// a stressed short vowel takes the next consonant (ZEL-us, not ZEH-lus), and any stressed vowel an r (WOR-ee-ur)
				else if (a.stress && !a.hard && (SHORT.has(a.v) || (r && WITH_R[a.v]))) a.end.push(b.on.shift());
			});
			const parts = syl.map(a => {
				let end = a.end.map(x => x.o), v;
				if (end[0] === 'r' && WITH_R[a.v]) { v = WITH_R[a.v]; end = end.slice(1); }
				else if (end[0] === 'l' && a.v === 'ʊ') v = 'u';
				else { v = V2[a.v] || V1[a.v][end.length ? 1 : 0]; if (end[0] === 'r' && /r$/.test(v)) end = end.slice(1); }
				if (v === 'igh' && !a.on.length) v = 'eye';
				const t = a.on.map(x => x.o).join('') + v + end.join('');
				return a.stress && syl.length > 1 ? t.toUpperCase() : t;
			});
			return parts.join('-');
		};
	})();
	let sounding = false;
	async function findSounds() {
		if (sounding) return; sounding = true;
		try {
			for (;;) {
				const ks = Object.keys(lib.words).filter(k => W(k).ipa == null && single(W(k).w) && (defOf(k) || W(k).look === 'ok')).slice(0, 20);
				if (!ks.length) break;
				const byTitle = {}; ks.forEach(k => { byTitle[W(k).w] = k; });
				const r = await fetch('https://en.wiktionary.org/w/api.php?action=query&prop=revisions&rvprop=content&rvslots=main&format=json&formatversion=2&origin=*&titles=' + encodeURIComponent(ks.map(k => W(k).w).join('|')), { credentials: 'omit', referrerPolicy: 'no-referrer' });
				if (!r.ok) throw new Error('wiktionary');
				const j = await r.json(); if (!j.query) throw new Error('wiktionary');
				const from = Object.fromEntries((j.query.normalized || []).map(n => [n.to, n.from]));
				let got = 0;
				(j.query.pages || []).forEach(pg => {
					const k = byTitle[from[pg.title] || pg.title]; if (!k || !W(k)) return;
					if (pg.missing) { W(k).ipa = ''; got++; return; }
					if (!pg.revisions) return;   // left out of a long answer: asked again in the next round
					W(k).ipa = ipaOf(pg.revisions[0].slots.main.content); got++;
				});
				if (!got) break;
				saveLib();
				await pause(1200);
			}
		} catch (e) { /* offline or busy: tried again next time */ }
		sounding = false;
		if (!$('#view-words').hidden && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '') && !busy) refresh();
	}
	const canSay = 'speechSynthesis' in window;
	function say1(w) {
		const u = new SpeechSynthesisUtterance(w), vs = speechSynthesis.getVoices().filter(v => /^en[-_]US/i.test(v.lang));
		u.lang = 'en-US'; u.rate = 0.85; const v = vs.find(x => /samantha/i.test(x.name)) || vs.find(x => x.default) || vs[0]; if (v) u.voice = v;
		speechSynthesis.cancel(); speechSynthesis.speak(u);
	}
	const ipa = k => { const t = W(k).ipa && single(W(k).w) ? respell(W(k).ipa) : ''; return t ? `<span class="ipa">${esc(t)}</span>` : ''; };
	const hear = k => canSay && single(W(k).w) ? `<button type="button" class="hear" data-say="${esc(W(k).w)}" aria-label="Hear ${esc(W(k).w)}" title="Hear it">🗣️</button>` : '';
	document.addEventListener('click', e => { const b = e.target.closest('[data-say]'); if (b) say1(b.dataset.say); });
	const lookMore = () => { findSentences(); findSounds(); };

	let busy = false, message = '', bad = false;
	const say = (t, isBad) => { message = t; bad = !!isBad; const m = $('section:not([hidden]) .panel > .msg'); if (m) { m.textContent = t; m.className = 'msg' + (bad ? ' bad' : ''); } };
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
				const off = [...keys].filter(k => !W(k).on).length, failed = [...keys].filter(k => W(k).look === 'retry' && !defOf(k)).length, many = [...keys].filter(k => W(k).on && W(k).defs.length > 1).length;
				done.push(`${title}: ${plural(keys.size, 'word')} found${fresh < keys.size ? ` (${fresh} new)` : ''}${off ? `, ${off} switched off` : ''}. Left out ${plural(s.passages, 'longer passage')} and ${plural(s.notes, 'note')}.${failed ? ` ${plural(failed, 'word')} couldn't be looked up (connection problem). The game tries again by itself when it's online.` : ''}${many ? ' Each word is ready to play with its main meaning. To add another meaning, tap the word (optional).' : ''}`);
			}
		} catch (e) { fail += "Something went wrong reading that file: " + e.message; }
		busy = false;
		say([...done, fail].filter(Boolean).join(' '), !done.length);
		renderWords(); lookMore();
	}
	const unread = () => Object.keys(lib.words).filter(k => W(k).look === 'retry');
	async function retryLookups() {
		const keys = unread();
		if (busy || !keys.length) return; busy = true;
		for (const k of keys) {
			say(`Looking up ${W(k).w}…`);
			const bk = Object.values(lib.books).find(b => b.words.includes(k)); if (bk) await addWord(bk, W(k).w);
		}
		busy = false; saveLib(); saveProg(); saveSet();
		const left = unread().length;
		say(left ? `Still couldn't look up ${plural(left, 'word')}. Check your connection.` : 'All words looked up.', !!left);
		// show the result, unless you're in the middle of typing something
		if (!/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '')) ['daily', 'learn', 'review', 'words'].forEach(v => { if (!$('#view-' + v).hidden) ({ daily: renderDaily, learn: renderLearn, review: renderReview, words: refresh })[v](); });
		lookMore();
	}
	window.addEventListener('online', () => { if (unread().length) retryLookups(); else lookMore(); });

	// ---------- the questions ----------
	const norm = s => s.toLowerCase().replace(/[^a-z]/g, '');
	const RW = window.RANDOM_WORDS || [];
	// 6 choices: the answer, 3 from your list and 2 random words. Every choice is labelled noun, verb…, so they are all
	// the same kind as the answer: when your list has too few of that kind, random words fill in
	function options(k, ans) {
		const d = ans.d, pos = ans.pos, mine = new Set(Object.keys(lib.words)), all = new Set(W(k).defs.map(x => x[1]).concat(W(k).own || []));
		const words = new Set([norm(W(k).w)]), defs = new Set([norm(d)]), out = [{ k, w: W(k).w, d, pos, ok: true }];
		const add = (o, max) => {
			if (out.length >= max || words.has(norm(o.w)) || defs.has(norm(o.d)) || all.has(o.d)) return;
			if (leaks(W(k).w, o.d) || leaks(o.w, d)) return;   // names the other one: too close to being right as well
			words.add(norm(o.w)); defs.add(norm(o.d)); out.push(o);
		};
		const known = POS_ORDER.includes(pos), others = shuffle(active().filter(x => x !== k));
		others.forEach(x => { const ok = senses(x).filter(y => !known || y.pos === pos); if (ok.length) { const y = pick1(ok); add({ k: x, w: W(x).w, d: y.d, pos: y.pos }, 4); } });
		shuffle(RW.filter(x => !mine.has(x[0]) && (!known || x[1] === pos))).some(x => { add({ w: x[0], d: x[2], pos: x[1] }, 6); return out.length >= 6; });
		return shuffle(out);
	}

	let X = null;   // the session: { mode: 'learn' | 'review' | 'practice', … }
	const askLimit = (want, n) => Math.max(1, Math.round(want * 0.1), Math.ceil(want / Math.max(n, 1)));
	const newSession = o => Object.assign({ n: 0, right: 0, results: [], missed: new Set(), missedSenses: [], asked: {}, turn: {}, skipped: new Set(), last: null, cur: null, answered: false }, o);
	function startReview() {
		const pool = active(); if (!pool.length) return;
		// "Both": every word drawn is asked both ways, the second a few questions after the first
		const both = set.game === 'mixed', draws = both ? Math.ceil(set.count / 2) : set.count;
		X = newSession({ mode: 'review', pool, both, later: [], draws, total: both ? draws * 2 : draws, limit: askLimit(draws, pool.length) });
		show('play'); next();
	}
	// same rules as the other games: at most ~10% of the questions each, words you miss a little more likely,
	// and less likely again once asked (much less if you got it right)
	function draw() {
		let ids = X.pool.filter(k => (X.asked[k] || 0) < X.limit && !X.skipped.has(k));
		if (!ids.length) return null;   // the rest were skipped
		if (ids.length > 1) ids = ids.filter(k => k !== X.last);
		const free = ids.filter(k => !X.later.some(c => c.k === k)); if (free.length) ids = free;   // not one still waiting for its second way
		const ws = ids.map(k => (0.6 + 1.2 * missRate(k)) * Math.pow(X.missed.has(k) ? 0.8 : 0.5, X.asked[k] || 0));
		let r = Math.random() * ws.reduce((a, b) => a + b, 0);
		for (let i = 0; i < ids.length; i++) { r -= ws[i]; if (r <= 0) return ids[i]; }
		return ids[ids.length - 1];
	}
	// a word with several meanings in play is asked about each in turn, starting anywhere
	function nextSense(k) {
		const ids = senses(k).map(s => s.id), at = X.turn[k] == null ? rnd(0, ids.length - 1) : X.turn[k] + 1;
		X.turn[k] = at; return ids[at % ids.length];
	}
	function startPractice(items, daily) {
		const q = shuffle(items).map(([k, id], i) => ({ k, id, dir: i % 2 ? 'word' : 'def' }));
		X = newSession({ mode: 'practice', daily, queue: q, total: q.length });
		show('play'); next();
	}
	// each group of ten: study all, then every chosen meaning both ways
	function learnSession(ks, daily) {
		if (!ks.length) return;
		const queue = [];
		for (let i = 0; i < ks.length; i += SET_SIZE) {
			const part = ks.slice(i, i + SET_SIZE), each = part.flatMap(k => senses(k).map(s => ({ k, id: s.id })));
			queue.push(...part.map(k => ({ k, dir: 'study' })), ...shuffle(each).map(c => ({ ...c, dir: 'def' })), ...shuffle(each).map(c => ({ ...c, dir: 'word' })));
		}
		X = newSession({ mode: 'learn', daily, set: ks, queue, total: queue.length });
		show('play'); next();
	}
	const startLearn = () => learnSession(currentSet());
	const startDailyLearn = () => learnSession(dailySet(), true);
	const other = dir => (dir === 'def' ? 'word' : 'def');
	// today's words, each asked once, or once each way for "Both"; same words however many times you take it
	function startDailyTest() {
		const ks = shuffle(dailySet()); if (!ks.length) return;
		X = newSession({ mode: 'test', daily: true, queue: [], total: ks.length * (set.game === 'mixed' ? 2 : 1) });
		X.queue = ks.map((k, i) => ({ k, id: nextSense(k), dir: set.game === 'mixed' ? (i % 2 ? 'word' : 'def') : set.game }));
		if (set.game === 'mixed') {   // the second time round, the other way; never starting with the word that was just asked
			const again = shuffle(X.queue.slice(0, -1)).map(c => ({ ...c, dir: other(c.dir) })), last = X.queue[ks.length - 1];
			again.splice(rnd(Math.min(1, again.length), again.length), 0, { ...last, dir: other(last.dir) });
			X.queue.push(...again);
		}
		show('play'); next();
	}
	// Skip: the question goes away as if it was never asked (a review draws another word instead)
	function skip() {
		if (!X || X.answered) return;
		const { k } = X.cur;
		if (X.mode === 'review' && !X.cur.second) { X.asked[k]--; X.skipped.add(k); X.draws++; X.later = X.later.filter(c => c.k !== k || c.id !== X.cur.id); } else X.total--;
		next();
	}
	function next() {
		X.answered = false;
		if (X.mode === 'review') {
			// a second way that's due goes first, as long as another one is waiting behind it (so the last word isn't asked twice in a row)
			const due = X.later[0] && X.later[0].at <= X.n && X.later.length > 1, k = !due && X.draws > 0 ? draw() : null;
			if (k) {
				X.draws--; X.asked[k] = (X.asked[k] || 0) + 1; X.last = k;
				X.cur = { k, dir: X.both ? (Math.random() < 0.5 ? 'def' : 'word') : set.game, id: nextSense(k) };
				if (X.both) X.later.push({ k, id: X.cur.id, dir: other(X.cur.dir), second: true, at: X.n + rnd(3, 6) });
			} else if (X.later.length) { X.cur = X.later.shift(); X.last = X.cur.k; }
			else return finish();
		} else { if (!X.queue.length) return finish(); X.cur = X.queue.shift(); }
		renderPlay();
	}
	const label = p => posName(p) ? `<i class="kind">${esc(posName(p))}</i>` : '';
	const quote = (w, t) => '“' + esc(t.replace(/^["“]|["”]$/g, '')).replace(/[\p{L}'-]+/gu, x => leaks(w, x) ? `<b>${x}</b>` : x) + '”';
	const senseNote = (k, id) => {
		const x = W(k), chosen = senses(k).filter(s => s.id !== id), more = (chosen.length || x.picks.includes('own') ? chosen : x.defs.map((f, i) => sense(k, i)).filter(s => s.id !== id)).slice(0, 3);
		return (x.note ? `Your note: ${esc(x.note)}<br>` : '') + (more.length ? 'Also: ' + more.map(s => `${label(s.pos)} ${esc(s.d)}`).join(' · ') : '');
	};
	const sound = k => ipa(k) || hear(k) ? `<div class="sound">${ipa(k)}${hear(k)}</div>` : '';
	function renderPlay() {
		const { k, dir } = X.cur, x = W(k), study = dir === 'study';
		const s = X.sense = study ? null : sense(k, X.cur.id) || senses(k)[0];
		const title = X.mode === 'review' ? 'Review' : X.mode === 'test' ? "Today's test" : X.mode === 'practice' ? 'Practice (not counted)' : study ? 'Learn · study' : dir === 'def' ? 'Learn · pick the meaning' : 'Learn · pick the word';
		const head = `<div class="play-header"><h2>${title}</h2><button class="btn-secondary" id="exit">Exit</button></div>
			<div class="score-row"><span>${Math.min(X.n + 1, X.total)} / ${X.total}</span><span id="score">${study ? '' : `${X.right} correct`}</span></div><div class="qbar"><div id="qbar-fill" style="width:${100 * X.n / X.total}%"></div></div>`;
		if (study) {
			const extra = senseNote(k, senses(k).length === 1 ? senses(k)[0].id : null), only = senses(k).length === 1;
			$('#view-play').innerHTML = `<div class="panel">${head}<div class="card"><div class="word">${esc(x.w)}</div>${sound(k)}
				${senses(k).map(m => `<div class="pos">${esc(posName(m.pos))}</div><div class="def">${esc(m.d)}</div>${m.ex ? `<div class="ex">${quote(x.w, m.ex)}</div>` : ''}`).join('')}
				${only && extra ? `<div class="extra">${extra}</div>` : x.note ? `<div class="extra">Your note: ${esc(x.note)}</div>` : ''}</div>
				<button class="btn-primary start" id="next">Next &rarr;</button></div>`;
			X.answered = true;
		} else {
			X.opts = options(k, s);
			$('#view-play').innerHTML = `<div class="panel">${head}<div class="card">${dir === 'def' ? `<div class="word">${esc(x.w)}</div>${sound(k)}` : `<div class="def">${esc(mask(x.w, s.d))}</div>`}<div class="pos">${esc(posName(s.pos))}</div>
				${dir === 'def' && s.ex ? '<button class="btn-secondary" id="hint">Hint: use it in a sentence</button><div class="ex" id="hint-text" hidden></div>' : ''}</div>
				<div class="mc-options ${dir === 'def' ? 'defs' : 'words'}">${X.opts.map((o, i) => `<button class="mc-option" data-i="${i}"><span class="num">${i + 1}</span>${dir === 'def' ? `${label(o.pos)} ${esc(mask(x.w, o.d))}` : `${esc(o.w)} ${label(o.pos)}`}</button>`).join('')}</div>
				<div class="feedback" aria-live="polite"></div><button class="btn-primary start" id="next" hidden>Next &rarr;</button><button class="btn-secondary start" id="skip" title="Drop this question. It doesn't count.">Skip</button></div>`;
			$('#skip').addEventListener('click', skip);
			$('.mc-options').addEventListener('click', e => { const b = e.target.closest('.mc-option'); if (b) answer(+b.dataset.i); });
			if ($('#hint')) $('#hint').addEventListener('click', hint);
		}
		$('#next').addEventListener('click', advance);
		$('#exit').addEventListener('click', async () => { if (X.n && !(await window.askUser('Leave this session? Answers so far are already saved.'))) return; const back = homeOf(X); X = null; show(back); });
		$('#page').scrollTop = 0;
	}
	function hint() {
		const b = $('#hint'); if (!b || b.hidden) return;
		b.hidden = true; const t = $('#hint-text'); t.innerHTML = quote(W(X.cur.k).w, X.sense.ex); t.hidden = false;
	}
	const homeOf = s => s.daily ? 'daily' : s.mode === 'learn' ? 'learn' : 'review';
	function answer(i) {
		if (X.answered) return;
		X.answered = true;
		const { k, dir } = X.cur, o = X.opts[i], ok = !!o.ok, x = W(k);
		if (X.mode !== 'practice') record(k, X.mode, ok);
		if (ok) X.right++; else { X.missed.add(k); if (!X.missedSenses.some(m => m[0] === k && m[1] === X.sense.id)) X.missedSenses.push([k, X.sense.id]); }
		X.results.push({ k, ok });
		// show what every choice was, so a wrong pick teaches something too
		document.querySelectorAll('.mc-option').forEach((b, j) => {
			b.disabled = true; const c = X.opts[j];
			if (c.ok) b.classList.add('correct'); else if (j === i) b.classList.add('wrong');
			if (!c.ok) b.insertAdjacentHTML('beforeend', `<span class="tag">${esc(dir === 'def' ? c.w : c.d)}</span>`);
		});
		const comesBack = !ok && (X.mode === 'learn' || X.mode === 'practice');
		if (comesBack) { X.queue.splice(rnd(Math.min(2, X.queue.length), Math.min(5, X.queue.length)), 0, X.cur); X.total++; }
		const shown = $('#hint-text') && !$('#hint-text').hidden;   // the hint is already on screen
		if ($('#hint')) $('#hint').hidden = true;
		const fb = $('.feedback'); fb.className = 'feedback ' + (ok ? 'good' : 'bad');
		fb.innerHTML = `${ok ? '✓ Correct:' : "✗ It's"} <span class="answer">${esc(x.w)}</span> ${dir === 'word' ? ipa(k) + hear(k) : ''} ${label(X.sense.pos)} ${esc(X.sense.d)}${X.sense.ex && !shown ? `<span class="ex">${quote(x.w, X.sense.ex)}</span>` : ''}${senseNote(k, X.sense.id) ? `<span class="note">${senseNote(k, X.sense.id)}</span>` : ''}${comesBack ? '<span class="note">It will come up again.</span>' : ''}`;
		$('#score').textContent = `${X.right} correct`;
		$('#skip').hidden = true; const nb = $('#next'); nb.hidden = false; nb.focus({ preventScroll: true }); nb.scrollIntoView({ block: 'nearest' });
	}
	function advance() { if (!X || !X.answered) return; X.n++; next(); }
	document.addEventListener('keydown', e => {
		if (!X || $('#view-play').hidden || document.querySelector('.web-dialog, .xfer-back')) return;
		if (/^[1-6]$/.test(e.key) && !X.answered) answer(+e.key - 1);
		else if (e.key.toLowerCase() === 's' && !X.answered && !e.metaKey && !e.ctrlKey) skip();
		else if (e.key.toLowerCase() === 'h' && !X.answered && !e.metaKey && !e.ctrlKey) hint();
		else if (e.key === 'Enter' && X.answered && !e.repeat && document.activeElement !== $('#exit')) { e.preventDefault(); advance(); }
	});
	function finish() {
		const s = X; X = null;
		if (!s.results.length) return show(homeOf(s));   // everything was skipped
		if (s.daily && set.daily && s.mode !== 'practice') { if (s.mode === 'test') set.daily.tests.push([s.right, s.results.length]); else if (set.daily.learned !== true) set.daily.learned = [...new Set([...(set.daily.learned || []), ...s.set.filter(k => s.results.some(r => r.k === k))])]; saveSet(); }
		if (s.mode === 'learn') { s.set.filter(k => s.results.some(r => r.k === k)).forEach(k => { (prog[k] || (prog[k] = {})).learned = true; }); saveProg(); }
		const keys = [...new Set(s.results.map(r => r.k))], missed = [...s.missed].filter(k => W(k));
		const row = k => `<li class="${s.missed.has(k) ? 'wrong' : 'right'}"><span>${esc(W(k).w)}<span class="yours">${senses(k).map(m => `${label(m.pos)} ${esc(m.d)}`).join('<br>')}</span></span><span class="res">${s.missed.has(k) ? '✗' : '✓'}</span></li>`;
		const good = keys.filter(k => !s.missed.has(k));
		show('done');
		$('#view-done').innerHTML = `<div class="panel"><h2>${s.mode === 'learn' ? 'Set learned' : s.mode === 'practice' ? 'Practice done' : s.daily ? "Today's test done" : 'Review done'}</h2>
			<div class="big-score">${s.mode === 'learn' ? `${good.length} / ${keys.length}<small>never missed</small>` : `${s.right} / ${s.results.length}<small>${s.mode === 'practice' ? 'practice, not counted' : missed.length ? `${plural(missed.length, 'word')} missed` : 'perfect! 🎉'}</small>`}</div>
			<div class="mode-actions summary-actions">${missed.length && s.mode !== 'practice' ? `<button class="btn-primary" id="mist">Practice just the ${missed.length} I missed</button>` : ''}
				${s.daily ? '<button class="btn-secondary" id="test">Test today\'s words</button><button class="btn-secondary" id="again">Learn today\'s words</button>' : s.mode === 'learn' ? '<button class="btn-secondary" id="again">Same set again</button><button class="btn-secondary" id="ten">Next set</button>' : s.mode === 'review' ? '<button class="btn-secondary" id="again">Another review</button>' : ''}<button class="btn-secondary" id="home">Done</button></div>
			<ul class="result-list">${missed.length ? '<li class="section">Missed</li>' + missed.map(row).join('') : ''}${good.length ? '<li class="section">Got right</li>' + good.map(row).join('') : ''}</ul></div>`;
		const on = (id, f) => { const b = $(id); if (b) b.addEventListener('click', f); };
		on('#mist', () => startPractice(s.missedSenses.filter(m => W(m[0])), s.daily)); on('#test', startDailyTest); on('#again', s.daily ? startDailyLearn : s.mode === 'learn' ? startLearn : startReview);
		on('#ten', () => { newSet(); show('learn'); }); on('#home', () => show(homeOf(s)));
	}

	// a list of words; tapping one shows how it's used
	const peek = new Set();
	const wordList = ks => `<p class="hint" style="margin:0.9rem 0 0">Tap a word to see it in a sentence. CAPITALS mark the part you stress.</p><ul class="set-list">${ks.map(k => {
		const on = peek.has(k), ss = senses(k), ex = ss.filter(m => m.ex);
		return `<li><div class="peek-row"><button type="button" class="peek" data-peek="${esc(k)}" aria-expanded="${on}"><b>${esc(W(k).w)}</b> ${ipa(k)} ${stat(k).learned ? '<span class="tick">✓</span>' : ''} <span class="muted">${ss.map(m => `${label(m.pos)} ${esc(m.d)}`).join(' · ')}</span></button>${hear(k)}</div>
			${on ? `<div class="peeked">${ex.length ? ex.map(m => `<span class="ex">${quote(W(k).w, m.ex)}</span>`).join('') : '<span class="muted">No example sentence for this one yet.</span>'}${W(k).note ? `<div class="muted">Your note: ${esc(W(k).note)}</div>` : ''}</div>` : ''}</li>`;
	}).join('')}</ul>`;
	document.addEventListener('click', e => {
		const b = e.target.closest('[data-peek]'); if (!b) return;
		const k = b.dataset.peek, ul = b.closest('ul'), wrap = document.createElement('div');
		if (peek.has(k)) peek.delete(k); else peek.add(k);
		wrap.innerHTML = wordList([...ul.querySelectorAll('[data-peek]')].map(x => x.dataset.peek).filter(W));
		ul.replaceWith(wrap.querySelector('ul'));
	});

	// ---------- Daily: 5 to 20 words that stay the same all day ----------
	// Twenty are lined up each day and the slider says how many of them are in play, so raising it only adds words
	const DAILY_SIZE = 20, DAILY_MIN = 5;
	const dailyCount = () => Math.min(DAILY_SIZE, Math.max(DAILY_MIN, Math.round(set.dailyCount) || DAILY_MIN));
	const dayKey = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
	// the day picks the words, with nothing from your scores: the same date and list give the same words on every device
	const dayRank = (day, k) => { let h = 2166136261; for (const c of day + '|' + k) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); return (h ^ h >>> 16) >>> 0; };
	function dailySet() {
		const day = dayKey(), ok = new Set(active());
		const d = set.daily && set.daily.date === day ? set.daily : { date: day, words: [], tests: [], learned: false };
		let ks = d.words.filter(k => ok.has(k));
		// a new day, or a word was switched off since: fill up to twenty
		if (ks.length < DAILY_SIZE) ks = ks.concat([...ok].filter(k => !ks.includes(k)).sort((a, b) => dayRank(day, a) - dayRank(day, b)).slice(0, DAILY_SIZE - ks.length));
		if (d !== set.daily || ks.join() !== d.words.join()) { d.words = ks; set.daily = d; if (ks.length) saveSet(); }
		return ks.slice(0, dailyCount());
	}
	function renderDaily() {
		const ks = dailySet(), v = $('#view-daily');
		if (!ks.length) { v.innerHTML = empty(); return; }
		const d = set.daily, t = d.tests, best = t.length ? t.reduce((a, b) => b[0] / b[1] > a[0] / a[1] ? b : a) : null, most = d.words.length;
		v.innerHTML = `<div class="panel"><h2 id="daily-title"></h2>
			<p class="hint">Learn them, then test yourself on the same words as often as you like. A new set is drawn from all your words tomorrow, whatever your scores.</p>
			${most > DAILY_MIN ? `<label class="sub-label" for="daily-count">Words today</label>
			<div class="daily-size"><span>${DAILY_MIN}</span><input type="range" id="daily-count" min="${DAILY_MIN}" max="${most}" step="1" value="${ks.length}"><span>${most}</span></div>` : ''}
			<div class="row"><button class="btn-primary" data-daily="learn" style="flex:1;min-height:44px"></button><button class="btn-primary" data-daily="test" style="flex:1;min-height:44px">Test</button></div>
			<p class="msg">${t.length ? `Tests today: ${t.length} · last ${t[t.length - 1].join(' / ')} · best ${best.join(' / ')}` : 'No tests yet today.'}</p>
			<div class="sub-label">Test type</div><div class="seg" data-seg="game">${GAMES.map(([g, l]) => `<button class="seg-btn${g === set.game ? ' active' : ''}" data-val="${g}">${l}</button>`).join('')}</div>
			${set.game === 'mixed' ? '<p class="hint" style="margin:0.5rem 0 0">Both: every word is asked both ways, so the test has twice as many questions as words.</p>' : ''}
			<div id="daily-words"></div></div>`;
		fillDaily(ks);
	}
	// the parts that follow the slider; the slider itself stays put, so a drag isn't cut off
	function fillDaily(ks) {
		const l = set.daily.learned, done = l === true || (l && ks.every(k => l.includes(k)));
		$('#daily-title').textContent = `Today's ${plural(ks.length, 'word')}`;
		$('#view-daily [data-daily=learn]').textContent = 'Learn' + (done ? ' ✓' : '');
		$('#daily-words').innerHTML = wordList(ks);
	}
	$('#view-daily').addEventListener('input', e => {
		if (e.target.id !== 'daily-count') return;
		set.dailyCount = +e.target.value; saveSet(); fillDaily(dailySet());
	});
	$('#view-daily').addEventListener('click', e => {
		const b = e.target.closest('[data-daily]'), g = e.target.closest('.seg-btn');
		if (b) (b.dataset.daily === 'learn' ? startDailyLearn : startDailyTest)();
		else if (g) { set.game = g.dataset.val; saveSet(); renderDaily(); }
	});
	// left open past midnight: show the new day's words
	document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#view-daily').hidden) renderDaily(); });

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
	const empty = () => Object.keys(lib.words).length ? (unread().some(k => W(k).on)
			? `<div class="panel"><h2>Getting definitions</h2><p class="hint">Your words are here, but their definitions haven't loaded on this device yet. This needs a connection.</p><p class="msg${bad ? ' bad' : ''}">${esc(message)}</p><button class="btn-primary start" data-reload>Try again</button></div>`
			: '<div class="panel"><h2>No words switched on</h2><p class="hint">Tick some words under Words &amp; Progress.</p></div>')
		: `<div class="panel"><h2>Start with a book</h2><p class="hint">${HOW}</p>${upload}<p class="hint" style="margin:0.7rem 0 0">Or add words yourself in the Custom book under Words &amp; Progress.</p></div>`;
	function renderLearn() {
		const ks = currentSet(), all = active();
		$('#view-learn').innerHTML = !ks.length ? empty() : `<div class="panel"><h2>Learn a set of ${ks.length}</h2>
			<p class="hint">See each word with its meaning, then pick the right meaning for each, then the right word. Misses come back until you get them. ${all.filter(k => stat(k).learned).length} of ${all.length} words learned so far.</p>
			<div class="row"><button class="btn-primary" id="go-learn" style="flex:1;min-height:44px">Start &rarr;</button>${all.length > ks.length ? '<button class="btn-secondary" id="swap" style="min-height:44px">Different set</button>' : ''}</div>
			${wordList(ks)}</div>`;
		if (ks.length) { $('#go-learn').addEventListener('click', startLearn); if ($('#swap')) $('#swap').addEventListener('click', () => { newSet(); renderLearn(); }); }
	}

	// ---------- Review ----------
	const GAMES = [['def', 'Word → meaning'], ['word', 'Meaning → word'], ['mixed', 'Both']];
	function renderReview() {
		const n = active().length, both = set.game === 'mixed', draws = both ? Math.ceil(set.count / 2) : set.count, k = askLimit(draws, n);
		const seg = (name, list, cur) => `<div class="seg" data-seg="${name}">${list.map(([v, t]) => `<button class="seg-btn${String(v) === String(cur) ? ' active' : ''}" data-val="${v}">${t}</button>`).join('')}</div>`;
		$('#view-review').innerHTML = !n ? empty() : `<div class="panel"><h2>Review</h2><div class="sub-label">Game</div>${seg('game', GAMES, set.game)}
			<div class="sub-label">Questions</div>${seg('count', [5, 10, 20, 30, 50].map(c => [c, c]), set.count)}
			<p class="hint" style="margin:0.9rem 0 0">${both ? `${k === 1 ? plural(draws, 'word') : draws + ' picks'}, each asked both ways (${draws * 2} questions), drawn` : 'Drawn'} from the ${plural(n, 'word')} you have switched on${k === 1 ? (both ? '' : ', no repeats') : `, each ${both ? 'drawn ' : ''}at most ${k === 2 ? 'twice' : k + ' times'}`}. Words you miss come up a bit more.</p>
			<button class="btn-primary start" id="go-review">Start &rarr;</button></div>`;
		if (n) $('#go-review').addEventListener('click', startReview);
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
		const x = W(k), p = stat(k), d = defOf(k), key = id + '|' + k, total = x.defs.length + (x.own ? 1 : 0);
		const also = Object.entries(lib.books).filter(b => b[0] !== id && b[1].words.includes(k)).map(b => b[1].title.split(/[:(]/)[0].trim());
		const c = (t, r, n) => `${t} ${n ? `${r || 0}/${n}` : '–'}`;
		return `<div class="word-row${x.on ? '' : ' off'}"><input type="checkbox" data-on="${esc(k)}" ${x.on ? 'checked' : ''} aria-label="Include ${esc(x.w)}">
			<button class="word-main" data-edit="${esc(key)}"><b>${esc(x.w)}</b> ${p.learned ? '<span class="badge">learned</span>' : ''}
				<span class="d ${d ? '' : 'need'}">${d ? senses(k).map(m => `${label(m.pos)} ${esc(m.d)}`).join('<br>') : x.look === 'retry' ? 'Not looked up yet (no connection)' : 'No definition found: tap to write one'}</span>
				<span class="m">${ipa(k) ? ipa(k) + ' · ' : ''}${c('Learn', p.lr, p.ln)} · ${c('Review', p.tr, p.tn)}${total > 1 ? (total > senses(k).length ? ` · ${total - senses(k).length} more meaning${total - senses(k).length === 1 ? '' : 's'} if you want` : '') : ''}${also.length ? ` · also in ${esc(also.join(', '))}` : ''}</span></button>${hear(k)}</div>
			${editing === key ? `<div class="edit">${x.seen.length ? `<div class="muted">Highlighted as ${x.seen.map(s => `“${esc(s)}”`).join(', ')}${x.from ? ' · ' + esc(x.from) : ''}</div>` : x.from ? `<div class="muted">${esc(x.from)}</div>` : ''}
				${x.note ? `<div class="muted">Your note: ${esc(x.note)} <button class="btn-link" data-usenote="${esc(k)}">use as the definition</button></div>` : ''}
				${total > 1 ? '<div class="muted">The main meaning is already picked. Tick others to add them:</div>' : ''}
				${[...x.defs.keys(), ...(x.own ? ['own'] : [])].map(i => { const m = sense(k, i); return `<label><input type="checkbox" data-pick="${i}" data-k="${esc(k)}" ${x.picks.includes(i) ? 'checked' : ''}><span>${label(m.pos)} ${esc(m.d)}${i === 'own' ? ' <span class="muted">(yours)</span>' : x.defs[i][2] ? ' <span class="muted">(Wiktionary)</span>' : ''}${m.ex ? `<span class="ex">${quote(x.w, m.ex)}</span>` : ''}</span></label>`; }).join('')}
				<textarea data-own="${esc(k)}" placeholder="Or write your own definition">${esc(x.own)}</textarea>
				${x.own ? `<div class="row">Yours is a <select data-ownpos="${esc(k)}">${[['', 'other'], ...POS_ORDER.map(p => [p, POS[p]])].map(([v, t]) => `<option value="${v}" ${(x.ownPos || '') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
				<textarea data-ownex="${esc(k)}" placeholder="Your own example sentence (optional)">${esc(x.ownEx || '')}</textarea>` : ''}
				<div class="row"><button class="btn-secondary" data-close>Done</button><button class="btn-link" data-del="${esc(key)}">Remove from this book</button></div></div>` : ''}`;
	}
	function renderWords() {
		const v = $('#view-words'), ks = Object.keys(lib.words), books = [[CUSTOM, lib.books[CUSTOM] || { title: 'Custom', author: '', words: [] }], ...Object.entries(lib.books).filter(b => b[0] !== CUSTOM).sort((a, b) => b[1].added - a[1].added)];
		const retry = ks.filter(k => W(k).look === 'retry');
		v.innerHTML = `<div class="panel" id="up"><h2>${ks.length ? 'All words' : 'Start with a book'}</h2>${ks.length ? `<p class="stats-overall">${plural(books.length - 1, 'book')} · ${plural(ks.length, 'word')} · ${active().length} in play</p>${bars(ks)}` : ''}
			${upload}<p class="hint" style="margin:0.7rem 0 0">${HOW} Uploading a book again only adds what's new. A word in several books counts once: its switch, meanings and stats are shared.</p><p class="msg${bad ? ' bad' : ''}" aria-live="polite">${esc(message)}</p>
			${retry.length && !busy ? `<button class="btn-secondary" id="retry" style="margin-top:0.6rem">Look up the ${retry.length} missing</button>` : ''}</div>`
			+ books.map(([id, b]) => `<details class="panel book" data-book="${esc(id)}" ${open.has(id) ? 'open' : ''}><summary><div class="book-top"><span class="book-title">${esc(b.title)}${b.author ? ` <span class="muted">· ${esc(b.author)}</span>` : ''}</span><span class="book-on">${b.words.length ? `${b.words.filter(k => W(k).on).length} of ${b.words.length} on` : 'Add your own words'}</span></div>${b.words.length ? bars(b.words) : ''}</summary>
				${open.has(id) ? `${id === CUSTOM ? finder() : ''}<div class="book-tools row" ${b.words.length ? '' : 'hidden'}><button class="btn-secondary" data-all="1">All on</button><button class="btn-secondary" data-all="0">All off</button>${id === CUSTOM ? '' : '<form class="add"><input type="search" placeholder="Add a word" aria-label="Add a word" autocapitalize="off" autocomplete="off"><button class="btn-secondary">Add</button></form>'}<button class="btn-link" data-delbook>${id === CUSTOM ? 'Remove all' : 'Delete book'}</button></div>
				${b.words.slice().sort((a, c) => a.localeCompare(c)).map(k => wordRow(k, id)).join('')}` : ''}</details>`).join('');
		if ($('#retry')) $('#retry').addEventListener('click', () => retryLookups());
	}
	// your own wording takes over when you first write it; the others can be ticked again beside it
	function setOwn(k, text) {
		const x = W(k), had = !!x.own;
		if (text && !had) { x.ownPos = (senses(k)[0] || { pos: '' }).pos; x.picks = ['own']; }
		if (!text) { x.picks = x.picks.filter(i => i !== 'own'); if (!x.picks.length) x.picks = [bestPick(x.w, x.defs)]; }
		x.own = text;
	}
	const vw = $('#view-words');
	const refresh = () => { const t = $('#page').scrollTop; renderWords(); $('#page').scrollTop = t; };
	const dropOrphans = () => { const used = new Set(Object.values(lib.books).flatMap(b => b.words)); Object.keys(lib.words).forEach(k => { if (!used.has(k)) { delete lib.words[k]; delete prog[k]; } }); saveLib(); saveProg(); };
	vw.addEventListener('toggle', e => { const d = e.target.closest('[data-book]'); if (!d || !d.isConnected) return; const id = d.dataset.book; if (d.open === open.has(id)) return; if (d.open) open.add(id); else open.delete(id); refresh(); }, true);
	vw.addEventListener('change', e => {
		const t = e.target.dataset;
		if (t.on != null) W(t.on).on = e.target.checked;
		else if (t.pick != null) {
			const x = W(t.k), id = t.pick === 'own' ? 'own' : +t.pick;
			const now = e.target.checked ? [...x.picks.filter(i => i !== id), id] : x.picks.filter(i => i !== id);
			if (!now.length) { e.target.checked = true; const box = e.target.closest('.edit'); if (!box.querySelector('.msg')) e.target.closest('label').insertAdjacentHTML('afterend', '<p class="msg bad" style="margin:0.2rem 0">Keep at least one meaning ticked. To leave the word out, untick the word itself.</p>'); return; }
			x.picks = now.sort((a, b) => (a === 'own') - (b === 'own') || a - b); delete x.ex;
		}
		else if (t.own != null) setOwn(t.own, e.target.value.trim());
		else if (t.ownpos != null) W(t.ownpos).ownPos = e.target.value;
		else if (t.ownex != null) W(t.ownex).ownEx = e.target.value.trim();
		else return;
		saveLib();
		if (t.ownex == null) refresh();
		if (t.pick != null || t.on != null) findSentences();
	});
	vw.addEventListener('click', async e => {
		const b = e.target.closest('button'); if (!b) return;
		const bd = b.closest('[data-book]'), id = bd && bd.dataset.book, t = b.dataset;
		if (t.edit) editing = editing === t.edit ? null : t.edit;
		else if (t.close != null) editing = null;
		else if (t.usenote) setOwn(t.usenote, W(t.usenote).note);
		else if (t.all != null) lib.books[id].words.forEach(k => { W(k).on = t.all === '1'; });
		else if (t.del) { const k = t.del.slice(t.del.indexOf('|') + 1); if (!(await window.askUser(`Remove “${W(k).w}” from this book? Its stats go too, unless another book has it.`))) return; lib.books[id].words = lib.books[id].words.filter(x => x !== k); editing = null; dropOrphans(); }
		else if (t.delbook != null) { if (!(await window.askUser(`Delete “${lib.books[id].title}” with its words and their stats? This can't be undone.`))) return; delete lib.books[id]; dropOrphans(); message = ''; }
		else return;
		saveLib(); refresh();
	});
	vw.addEventListener('submit', async e => {
		e.preventDefault();
		if (e.target.dataset.find != null) { clearTimeout(typing); F.q = squash($('#find').value); if (document.activeElement) document.activeElement.blur(); search(); return; }
		if (busy) return;
		const id = e.target.closest('[data-book]').dataset.book, t = clean(e.target.querySelector('input').value); if (!t) return;
		busy = true; say(`Looking up ${t}…`);
		const r = await addWord(lib.books[id], t, '', '', true); busy = false;
		saveLib(); editing = id + '|' + r.key; say(r.isNew ? `Added ${W(r.key).w}.` : `${W(r.key).w} is already in this book.`); refresh(); lookMore();
	});

	// ---------- the Custom book: search the dictionary, choose meanings, add ----------
	const CUSTOM = '~custom';   // book ids made from titles never contain ~
	const F = { q: '', list: null, sel: null, picks: [], own: false, msg: '', busy: false, turn: 0 };
	const customBook = () => lib.books[CUSTOM] || (lib.books[CUSTOM] = { title: 'Custom', author: '', added: 0, words: [] });
	const typeSelect = (attr, cur) => `<select ${attr} aria-label="Type of word">${[...POS_ORDER.map(p => [p, POS[p]]), ['', 'other']].map(([v, t]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
	const finder = () => `<div class="find"><p class="hint">Look up a word and add it. Its main meaning is already ticked; tick more if you want them.</p>
		<form class="add" data-find><input type="search" id="find" value="${esc(F.q)}" placeholder="Search for a word" aria-label="Search for a word" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false"><button class="btn-primary">Search</button></form>
		<div id="found">${foundHTML()}</div></div>`;
	function foundHTML() {
		const msg = F.msg ? `<p class="msg" aria-live="polite">${esc(F.msg)}</p>` : '';
		if (F.own) return `${msg}<div class="own-word"><input type="search" id="own-w" value="${esc(F.q)}" placeholder="Word or phrase" aria-label="Word or phrase" autocapitalize="off" autocomplete="off">
			${typeSelect('id="own-p"', 'n')}<textarea id="own-d" placeholder="Definition"></textarea><textarea id="own-e" placeholder="Example sentence (optional)"></textarea>
			<div class="row"><button class="btn-primary" data-c="addown">Add</button><button class="btn-secondary" data-c="back">Cancel</button></div></div>`;
		if (F.sel) {
			const x = F.sel, at = Object.values(lib.books).filter(b => b.words.includes(x.w.toLowerCase())).map(b => b.title);
			return `<div class="picked"><b class="big">${esc(x.w)}</b>${at.length ? `<div class="muted">Already in ${esc(at.join(', '))}. Its meanings and stats are shared.</div>` : ''}
				<div class="edit flat">${x.defs.map((d, i) => `<label><input type="checkbox" data-cpick="${i}" ${F.picks.includes(i) ? 'checked' : ''}><span>${label(d[0])} ${esc(d[1])}${d[2] ? ' <span class="muted">(Wiktionary)</span>' : ''}${d[3] ? `<span class="ex">${quote(x.w, d[3])}</span>` : ''}</span></label>`).join('')}</div>${msg}
				<div class="row"><button class="btn-primary" data-c="add" ${F.picks.length ? '' : 'disabled'}>${at.includes('Custom') ? 'Save' : 'Add'}</button><button class="btn-secondary" data-c="back">Back</button>${x.more ? '' : '<button class="btn-link" data-c="more">More from Wiktionary</button>'}<button class="btn-link" data-c="own">Write my own</button></div></div>`;
		}
		if (!F.list) return msg;
		return `${msg}<div class="results">${F.list.map((w, i) => `<button class="result" data-c="sel" data-i="${i}"><b>${esc(w.w)}</b> ${label(w.pos)}<span>${esc(w.d)}</span></button>`).join('')}</div>
			<button class="btn-link" data-c="own">None of these? Add “${esc(F.q)}” with my own definition</button>`;
	}
	const drawFound = () => { const el = $('#found'); if (el) el.innerHTML = foundHTML(); };
	const asResult = (w, e) => ({ w: e[0][2] || w, pos: e[0][0], d: e[0][1] });
	function distance(a, b) {   // letters to change, add, drop or swap; 3 = too different
		if (Math.abs(a.length - b.length) > 2) return 3;
		let p2 = [], p = Array.from({ length: b.length + 1 }, (_, i) => i);
		for (let i = 1; i <= a.length; i++) {
			const c = [i];
			for (let j = 1; j <= b.length; j++) { c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) c[j] = Math.min(c[j], p2[j - 2] + 1); }
			p2 = p; p = c;
		}
		return Math.min(3, p[b.length]);
	}
	// words starting with what's typed: everyday-looking ones first
	async function startsWith(q, max) {
		if (norm(q).length < 2) return [];
		const s = await shard(shardOf(q)), rank = w => (s[w][0][2] ? 4 : 0) + (w.includes(' ') ? 2 : 0) + (s[w].some(d => d[3]) ? 0 : 1);
		return Object.keys(s).filter(w => w.startsWith(q)).sort((a, b) => (b === q) - (a === q) || rank(a) - rank(b) || a.length - b.length || a.localeCompare(b)).slice(0, max).map(w => asResult(w, s[w]));
	}
	async function suggest() {
		const turn = ++F.turn, q = F.q.toLowerCase();
		let l = null; try { l = await startsWith(q, 8); } catch (e) { if (turn === F.turn) { F.msg = "Can't reach the dictionary. Check your connection."; F.list = null; drawFound(); } return; }
		if (turn !== F.turn) return;   // more was typed meanwhile
		F.list = l.length ? l : null; F.msg = ''; drawFound();
	}
	async function search() {
		const turn = ++F.turn, text = F.q, q = text.toLowerCase();
		if (!q) return;
		F.sel = null; F.own = false; F.msg = 'Searching…'; F.list = null; drawFound();
		let out = [], msg = '';
		try {
			out = await startsWith(q, 20);
			const base = q.includes(' ') ? [] : await lemmas(q);
			for (const l of base) out.splice(out[0] && out[0].w.toLowerCase() === q ? 1 : 0, 0, { w: l.w, pos: l.defs[0][0], d: l.defs[0][1] });
			if (!out.some(x => x.w.toLowerCase() === q)) {
				const s = norm(q).length > 3 && !base.length ? await shard(shardOf(q)) : {}, exactish = out.length;
				Object.keys(s).filter(w => !w.includes(' ')).map(w => [distance(q, w), w]).filter(x => x[0] <= (q.length > 5 ? 2 : 1)).sort((a, b) => a[0] - b[0] || !!s[a[1]][0][2] - !!s[b[1]][0][2]).slice(0, 8).forEach(x => out.push(asResult(x[1], s[x[1]])));
				let w = null; try { w = exactish ? null : await wiktionary(text); } catch (e) { msg = "Couldn't check Wiktionary just now. "; }
				if (w) out.unshift({ w: w.w, pos: w.defs[0][0], d: w.defs[0][1] });
				else if (!exactish) msg += out.length ? `No exact match for “${text}”. Did you mean:` : `Nothing found for “${text}”.`;
			}
		} catch (e) { msg = "Can't reach the dictionary. Check your connection."; }
		if (turn !== F.turn) return;
		F.list = out.filter((x, i) => out.findIndex(y => y.w === x.w) === i); F.msg = msg; drawFound();
	}
	async function choose(w) {
		const turn = ++F.turn; F.msg = 'Loading…'; F.list = null; drawFound();
		const r = await lookup(w), old = W(r.w.toLowerCase());
		if (turn !== F.turn) return;
		if (!r.defs.length) { F.msg = r.look === 'retry' ? "Couldn't load its meanings. Check your connection." : 'No definition found.'; drawFound(); return; }
		// a word you already have keeps its own list, so meanings already ticked stay ticked
		const defs = old ? old.defs.map(d => d.slice()) : [];
		r.defs.forEach(d => { const f = defs.find(y => y[1] === d[1]); if (!f) defs.push(d); else if (!f[3]) f[3] = d[3] || ''; });
		F.sel = { w: r.w, defs }; F.picks = old ? old.picks.filter(i => i !== 'own') : [bestPick(r.w, defs)]; F.msg = ''; drawFound();
	}
	function added(key, was) {
		const b = customBook(); if (!b.words.includes(key)) b.words.push(key);
		saveLib(); open.add(CUSTOM);
		Object.assign(F, { q: '', list: null, sel: null, own: false, msg: `${was ? 'Saved' : 'Added'} ${W(key).w}.` });
		refresh(); lookMore();
	}
	function addChosen() {
		const { w, defs } = F.sel, key = w.toLowerCase(), old = W(key), picks = F.picks.slice().sort((a, b) => a - b);
		if (!picks.length) return;
		if (old) { Object.assign(old, { defs, on: true, look: 'ok', picks: old.picks.includes('own') ? [...picks, 'own'] : picks }); delete old.ex; }
		else lib.words[key] = { on: true, own: '', note: '', seen: [], w, defs, picks, look: 'ok' };
		added(key, customBook().words.includes(key));
	}
	function addOwnWord() {
		const w = squash($('#own-w').value), d = squash($('#own-d').value), key = w.toLowerCase(), old = W(key);
		// keep what was typed: only the message changes
		const warn = t => { let m = $('#found .msg'); if (!m) { $('#found').insertAdjacentHTML('afterbegin', '<p class="msg bad" aria-live="polite"></p>'); m = $('#found .msg'); } m.className = 'msg bad'; m.textContent = t; };
		if (!w || !d) return warn(w ? 'Write a definition first.' : 'Write the word first.');
		if (old && old.own) return warn(`${old.w} already has a definition you wrote. Change it in the word's own row.`);
		const mine = { own: d, ownPos: $('#own-p').value, ownEx: squash($('#own-e').value), on: true };
		if (old) Object.assign(old, mine, { picks: [...old.picks.filter(i => old.defs[i]), 'own'] });
		else lib.words[key] = Object.assign({ note: '', seen: [], w, defs: [], picks: ['own'], look: 'ok' }, mine);
		added(key, customBook().words.includes(key));
	}
	let typing = null;
	vw.addEventListener('input', e => {
		if (e.target.id !== 'find') return;
		F.q = squash(e.target.value); F.sel = null; F.own = false; F.msg = ''; F.turn++;
		clearTimeout(typing); typing = setTimeout(suggest, 150);
	});
	vw.addEventListener('change', e => { const i = e.target.dataset.cpick; if (i == null) return; F.picks = e.target.checked ? [...F.picks, +i] : F.picks.filter(x => x !== +i); $('[data-c=add]').disabled = !F.picks.length; });
	vw.addEventListener('click', async e => {
		const b = e.target.closest('[data-c]'); if (!b) return;
		const c = b.dataset.c;
		if (c === 'sel') choose(F.list[+b.dataset.i].w);
		else if (c === 'add') addChosen();
		else if (c === 'addown') addOwnWord();
		else if (c === 'own') { if (F.sel) F.q = F.sel.w; F.own = true; F.msg = ''; drawFound(); $('#own-d').focus(); }
		else if (c === 'back') { F.own = false; if (F.sel) F.sel = null; F.msg = ''; if (F.q) suggest(); else drawFound(); }
		else if (c === 'more') {
			const x = F.sel; F.msg = 'Asking Wiktionary…'; drawFound();
			let w = null; try { w = await wiktionary(x.w); F.msg = w ? '' : 'Wiktionary has nothing for it.'; } catch (err) { F.msg = "Couldn't reach Wiktionary. Try again in a minute."; }
			if (F.sel !== x) return;
			if (w) { const n = x.defs.length; w.defs.forEach(d => { if (!x.defs.some(y => y[1] === d[1])) x.defs.push(d); }); if (x.defs.length === n) F.msg = 'Nothing more there.'; }
			if (!/Couldn/.test(F.msg)) x.more = true;
			drawFound();
		}
	});

	// ---------- screens ----------
	function show(v) {
		['daily', 'learn', 'review', 'words', 'play', 'done'].forEach(x => { $('#view-' + x).hidden = x !== v; });
		document.body.classList.toggle('playing', v === 'play');
		document.querySelectorAll('#main-tabs .tab').forEach(b => b.classList.toggle('active', b.dataset.view === v));
		if (v === 'daily') renderDaily(); else if (v === 'learn') renderLearn(); else if (v === 'review') renderReview(); else if (v === 'words') renderWords();
		$('#page').scrollTop = 0;
	}
	$('#main-tabs').addEventListener('click', e => { const b = e.target.closest('.tab'); if (b) show(b.dataset.view); });
	document.addEventListener('click', e => { if (e.target.closest('[data-reload]')) retryLookups(); });
	document.addEventListener('click', e => { if (e.target.closest('[data-upload]') && !busy) $('#file').click(); });
	$('#file').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; importFiles(f); });
	const page = $('#page');
	page.addEventListener('dragover', e => { if (!X && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); page.classList.add('drop'); } });
	page.addEventListener('dragleave', () => page.classList.remove('drop'));
	page.addEventListener('drop', e => { page.classList.remove('drop'); if (X) return; e.preventDefault(); importFiles([...e.dataTransfer.files]); });
	show(Object.keys(lib.words).length ? 'daily' : 'words');
	if (unread().length) retryLookups(); else lookMore();
	window.__vocab = { respell, dailySet, dayRank, ipaOf, findSounds, defOf, findSentences, senses, sense, wantsEx, lib, prog, set, options, active, lookup, parseHTML, parseCSV, sift, importFiles, askLimit, leaks, mask, get X() { return X; } };
})();
