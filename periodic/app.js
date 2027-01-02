/* Periodic Table Trainer: the "map" is the periodic table, drawn as an SVG grid. */
(function () {
	'use strict';
	const $ = s => document.querySelector(s);
	const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
	const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

	// ---------- data ----------
	const CATS = window.ELEMENT_CATS, ALTS = window.ELEMENT_ALTS || {};
	const CAT_ORDER = Object.keys(CATS);
	const START = [0, 1, 3, 11, 19, 37, 55, 87];   // first atomic number of each period
	const periodOf = n => n <= 2 ? 1 : n <= 10 ? 2 : n <= 18 ? 3 : n <= 36 ? 4 : n <= 54 ? 5 : n <= 86 ? 6 : 7;
	const isF = n => (n >= 57 && n <= 71) || (n >= 89 && n <= 103);
	function groupOf(n) {
		const p = periodOf(n);
		if (p === 1) return n === 1 ? 1 : 18;
		const i = n - START[p];
		if (p <= 3) return i < 2 ? i + 1 : i + 11;
		if (p <= 5) return i + 1;
		if (isF(n)) return null;
		return i < 2 ? i + 1 : n - (p === 6 ? 68 : 100);
	}
	const EL = window.ELEMENT_ROWS.trim().split('\n').map(line => {
		const [num, sym, name, weight, cat] = line.split('|');
		const n = +num, g = groupOf(n), p = periodOf(n);
		const block = isF(n) ? 'f' : (g <= 2 || n === 2) ? 's' : g <= 12 ? 'd' : 'p';
		// where it sits: main grid (column = group, row = period); f-block in two rows under it
		const x = isF(n) ? 2 + (n - (n < 89 ? 57 : 89)) : g - 1;
		const y = isF(n) ? (n < 89 ? 8 : 9) : p - 1;
		return { id: sym, n, sym, name, weight, cat, g, p, block, x, y };
	});
	const byId = Object.fromEntries(EL.map(e => [e.id, e]));
	const ALL_IDS = EL.map(e => e.id);

	// ---------- progress ----------
	const PKEY = 'elementsTrainer.progress.v1';
	let progress = {};
	try { progress = JSON.parse(localStorage.getItem(PKEY)) || {}; } catch (e) { progress = {}; }
	const saveProgress = () => localStorage.setItem(PKEY, JSON.stringify(progress));
	const isLearned = id => !!(progress[id] && progress[id].learned);
	function record(id, mode, correct) {
		if (correct === 'near') return;   // a one-letter typo doesn't count either way
		const p = progress[id] || (progress[id] = { seen: 0, right: 0, learned: false, learnN: 0, learnRight: 0, testN: 0, testRight: 0, last: null });
		p.seen++; if (correct) p.right++;
		if (mode === 'test') { p.testN++; if (correct) { p.testRight++; p.learned = true; } else p.learned = false; }
		else { p.learnN++; if (correct) p.learnRight++; }
		p.last = Date.now();
		saveProgress();
		if (window.QuickLearnNote) window.QuickLearnNote(id, mode, correct);
	}

	// ---------- settings ----------
	const SKEY = 'elementsTrainer.settings.v1';
	const S = Object.assign({ sel: 'range', rangeTo: 36, cats: ['ng'], periods: [1, 2], picked: [], count: 'all', pool: 'all',
		qtype: 'sym2name', mode: 'learn', showSymbols: false }, (() => { try { return JSON.parse(localStorage.getItem(SKEY)) || {}; } catch (e) { return {}; } })());
	const saveS = () => localStorage.setItem(SKEY, JSON.stringify({ sel: S.sel, rangeTo: S.rangeTo, cats: S.cats, periods: S.periods, picked: S.picked,
		count: S.count, pool: S.pool, qtype: S.qtype, mode: S.mode, showSymbols: S.showSymbols }));
	let screen = 'setup';

	// ---------- the table ----------
	const svg = $('#map');
	const CW = 52, CH = 60, GAP = 3, PAD = 8, FGAP = 14;
	const W = 18 * CW + PAD * 2, H = 10 * CH + FGAP + PAD * 2 - CH;   // rows 0–6 main, 8–9 f-block (row 7 = gap)
	const cellX = e => PAD + e.x * CW;
	const cellY = e => PAD + (e.y >= 8 ? (e.y - 1) * CH + FGAP : e.y * CH);
	svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
	const tooltip = $('#map-tooltip');
	function showTip(ev, text) {
		const r = $('#mapcontainer').getBoundingClientRect();
		tooltip.textContent = text; tooltip.hidden = false;
		tooltip.style.left = Math.min(ev.clientX - r.left + 12, r.width - 160) + 'px';
		tooltip.style.top = (ev.clientY - r.top + 12) + 'px';
	}
	const hideTip = () => { tooltip.hidden = true; };
	let onCellClick = null;
	/* opts.fill(e) → color; opts.label(e) → 'full' | 'sym' | 'num' | 'none'; opts.cls(e) → extra class; opts.tip(e) → text */
	function drawTable(opts) {
		hideTip();
		const parts = [];
		// placeholders for where the f-block belongs
		[[5, '57–71'], [6, '89–103']].forEach(([row, t]) => {
			const x = PAD + 2 * CW, y = PAD + row * CH;
			parts.push(`<g class="pt-ph"><rect x="${x + GAP / 2}" y="${y + GAP / 2}" width="${CW - GAP}" height="${CH - GAP}" rx="5"/><text x="${x + CW / 2}" y="${y + CH / 2 + 4}">${t}</text></g>`);
		});
		EL.forEach(e => {
			const x = cellX(e), y = cellY(e), lab = opts.label ? opts.label(e) : 'full';
			const fill = opts.fill ? opts.fill(e) : CATS[e.cat].color;
			let t = '';
			if (lab === 'full' || lab === 'num') t += `<text class="pt-num" x="${x + 5}" y="${y + 14}">${e.n}</text>`;
			if (lab === 'full' || lab === 'sym') t += `<text class="pt-sym" x="${x + CW / 2}" y="${y + CH / 2 + 7}">${e.sym}</text>`;
			if (lab === 'full') t += `<text class="pt-name" x="${x + CW / 2}" y="${y + CH - 7}">${esc(e.name.length > 10 ? e.name.slice(0, 9) + '…' : e.name)}</text>`;
			parts.push(`<g class="pt-cell ${opts.cls ? opts.cls(e) : ''}" data-id="${e.id}"><rect x="${x + GAP / 2}" y="${y + GAP / 2}" width="${CW - GAP}" height="${CH - GAP}" rx="5" fill="${fill}"/>${t}</g>`);
		});
		svg.innerHTML = parts.join('');
		svg.querySelectorAll('.pt-cell').forEach(g => {
			const e = byId[g.dataset.id];
			g.addEventListener('mousemove', ev => { const t = opts.tip ? opts.tip(e) : null; if (t) showTip(ev, t); else hideTip(); });
			g.addEventListener('mouseleave', hideTip);
			g.addEventListener('click', () => { if (onCellClick) onCellClick(e); });
		});
		svg.classList.toggle('pt-clickable', !!onCellClick);
	}
	const fullTip = e => `${e.n} ${e.sym} · ${e.name} — ${CATS[e.cat].one}`;
	const catLine = e => `${CATS[e.cat].one}${e.g ? ', group ' + e.g : ''}, period ${e.p}`;

	// ---------- setup ----------
	function selection() {
		if (S.sel === 'range') return EL.filter(e => e.n <= S.rangeTo).map(e => e.id);
		if (S.sel === 'cat') return EL.filter(e => S.cats.includes(e.cat)).map(e => e.id);
		if (S.sel === 'period') return EL.filter(e => S.periods.includes(e.p)).map(e => e.id);
		return S.picked.filter(id => byId[id]);
	}
	function pool() {
		let ids = selection();
		if (S.pool === 'learned') ids = ids.filter(isLearned);
		if (S.pool === 'unlearned') ids = ids.filter(id => !isLearned(id));
		return ids;
	}
	function renderSetupTable() {
		const sel = new Set(selection());
		onCellClick = S.sel === 'pick' ? e => {
			const i = S.picked.indexOf(e.id); if (i >= 0) S.picked.splice(i, 1); else S.picked.push(e.id);
			saveS(); refreshSetup();
		} : null;
		drawTable({
			fill: e => sel.has(e.id) ? CATS[e.cat].color : '#3a1752',
			cls: e => sel.has(e.id) ? 'pt-on' : 'pt-off',
			label: () => 'full', tip: fullTip
		});
		$('#map-help').textContent = S.sel === 'pick' ? 'Click elements to add or remove them' : 'Bright = in this round';
	}
	function refreshSetup() {
		$('#range-value').textContent = S.rangeTo;
		$('#range-last').textContent = `(H – ${EL[S.rangeTo - 1].sym}, ${EL[S.rangeTo - 1].name})`;
		$('#range-to').value = S.rangeTo;
		document.querySelectorAll('#range-chips .chip').forEach(c => c.classList.toggle('active', +c.dataset.to === S.rangeTo));
		document.querySelectorAll('#cat-chips .chip').forEach(c => c.classList.toggle('active', S.cats.includes(c.dataset.cat)));
		document.querySelectorAll('#period-chips .chip').forEach(c => c.classList.toggle('active', S.periods.includes(+c.dataset.p)));
		const n = pool().length, q = S.count === 'all' ? n : Math.min(+S.count, n);
		$('#setup-summary').textContent = n ? `${q} question${q === 1 ? '' : 's'} from ${n} element${n === 1 ? '' : 's'}.` : 'Nothing selected yet.';
		$('#start-btn').disabled = !n;
		$('#mode-row').hidden = S.qtype === 'name2cell';
		if (screen === 'setup') renderSetupTable();
		renderProgressBar();
		if (window.updateMoreSummaries) window.updateMoreSummaries();
	}
	[[18, 'Up to Ar'], [36, 'Up to Kr'], [54, 'Up to Xe'], [86, 'Up to Rn'], [118, 'All 118']].forEach(([to, t]) => {
		const b = document.createElement('button'); b.className = 'chip'; b.dataset.to = to; b.textContent = t;
		b.addEventListener('click', () => { S.rangeTo = to; saveS(); refreshSetup(); });
		$('#range-chips').appendChild(b);
	});
	$('#range-to').addEventListener('input', ev => { S.rangeTo = +ev.target.value; saveS(); refreshSetup(); });
	CAT_ORDER.forEach(k => {
		const b = document.createElement('button'); b.className = 'chip'; b.dataset.cat = k;
		b.innerHTML = `<span class="swatch" style="background:${CATS[k].color}"></span>${esc(CATS[k].name)}`;
		b.addEventListener('click', () => { const i = S.cats.indexOf(k); if (i >= 0) S.cats.splice(i, 1); else S.cats.push(k); saveS(); refreshSetup(); });
		$('#cat-chips').appendChild(b);
	});
	for (let p = 1; p <= 7; p++) {
		const b = document.createElement('button'); b.className = 'chip'; b.dataset.p = p; b.textContent = 'Row ' + p;
		b.addEventListener('click', () => { const i = S.periods.indexOf(p); if (i >= 0) S.periods.splice(i, 1); else S.periods.push(p); saveS(); refreshSetup(); });
		$('#period-chips').appendChild(b);
	}
	$('#pick-clear').addEventListener('click', () => { S.picked = []; saveS(); refreshSetup(); });
	$('#pick-all').addEventListener('click', () => { S.picked = ALL_IDS.slice(); saveS(); refreshSetup(); });
	function selectTab(sel) {
		S.sel = sel;
		document.querySelectorAll('#select-tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.sel === sel));
		['range', 'cat', 'period', 'pick'].forEach(k => { $('#sel-' + k).hidden = k !== sel; });
	}
	document.querySelectorAll('#select-tabs .tab').forEach(t => t.addEventListener('click', () => { selectTab(t.dataset.sel); saveS(); refreshSetup(); }));
	function bindSeg(group, val, onChange) {
		const box = document.querySelector(`.seg[data-group="${group}"]`);
		box.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('active', x.dataset.val === String(val)));
		box.addEventListener('click', ev => {
			const b = ev.target.closest('.seg-btn'); if (!b) return;
			box.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('active', x === b));
			onChange(b.dataset.val); saveS(); refreshSetup();
		});
	}
	bindSeg('count', S.count, v => { S.count = v; });
	bindSeg('pool', S.pool, v => { S.pool = v; });
	bindSeg('qtype', S.qtype, v => { S.qtype = v; });
	bindSeg('play-mode', S.mode, v => { S.mode = v; });
	$('#show-symbols').checked = S.showSymbols;
	$('#show-symbols').addEventListener('change', ev => { S.showSymbols = ev.target.checked; saveS(); refreshSetup(); });

	function renderProgressBar() {
		const n = ALL_IDS.filter(isLearned).length;
		$('#progress-fill').style.width = (100 * n / ALL_IDS.length) + '%';
		$('#progress-text').textContent = `${n} of ${ALL_IDS.length} elements learned`;
	}
	$('#progress-reset').addEventListener('click', async () => {
		if (!(await askUser('Reset your Play / My Progress stats for all elements? (Quick Learn levels are kept.)'))) return;
		progress = {}; saveProgress(); refreshSetup();
	});

	// ---------- play ----------
	const QT = {
		sym2name: { label: 'Symbol → name', answer: 'name' },
		name2sym: { label: 'Name → symbol', answer: 'sym' },
		cell2name: { label: 'Spot on the table → name', answer: 'name' },
		num2name: { label: 'Number → name', answer: 'name' },
		name2cell: { label: 'Name → find it', answer: 'cell' },
	};
	let G = null;   // current round
	function startRound(ids) {
		const qs = shuffle(ids || pool());
		const n = S.count === 'all' || ids ? qs.length : Math.min(+S.count, qs.length);
		G = { qs: qs.slice(0, n), i: 0, right: 0, results: [], qtype: S.qtype, mode: S.qtype === 'name2cell' ? 'click' : S.mode, answered: false, all: ids ? ids.slice() : null };
		G.first = G.qs.slice();
		show('play');
		$('#play-label').textContent = QT[G.qtype].label + (G.mode === 'click' ? '' : G.mode === 'test' ? ' · Test' : ' · Learn');
		question();
	}
	function promptHTML(e, qtype, revealed) {
		if (qtype === 'sym2name') return `Which element has the symbol <span class="pt-big">${esc(e.sym)}</span>?`;
		if (qtype === 'name2sym') return `What is the symbol for <strong>${esc(e.name)}</strong>?`;
		if (qtype === 'cell2name') return 'Which element sits in the <strong>highlighted spot</strong> on the table?';
		if (qtype === 'num2name') return `Which element has atomic number <span class="pt-big">${e.n}</span>?`;
		return revealed ? `<strong>${esc(e.name)}</strong> is highlighted on the table.` : `Click <strong>${esc(e.name)}</strong> on the table.`;
	}
	// what the table shows while a question is open (answer state shows the target in full)
	function drawQuestionTable(e, qtype, revealed, clicked) {
		const showSym = S.showSymbols;
		drawTable({
			fill: c => CATS[c.cat].color,
			label: c => {
				if (revealed && c.id === e.id) return 'full';
				if (revealed && clicked && c.id === clicked) return 'full';
				if (qtype === 'sym2name') return c.id === e.id ? 'sym' : showSym ? 'sym' : 'none';
				if (qtype === 'name2sym') return c.id === e.id ? 'none' : showSym ? 'sym' : 'none';
				if (qtype === 'cell2name') return 'none';
				if (qtype === 'num2name') return 'none';
				return showSym ? 'sym' : 'none';
			},
			cls: c => {
				let k = 'pt-q';
				const hl = qtype === 'sym2name' || qtype === 'name2sym' || qtype === 'cell2name' || revealed;
				if (c.id === e.id && hl) k += revealed ? (G && G.lastOk ? ' pt-target pt-right' : ' pt-target pt-ans') : ' pt-target';
				if (revealed && clicked && c.id === clicked && clicked !== e.id) k += ' pt-wrong';
				return k;
			},
			tip: c => revealed ? fullTip(c) : null
		});
	}
	function question() {
		const e = byId[G.qs[G.i]];
		G.answered = false; G.lastOk = null;
		$('#play-progress').textContent = `Question ${G.i + 1} of ${G.qs.length}`;
		$('#play-score').textContent = `${G.right} correct`;
		$('#qbar-fill').style.width = (100 * G.i / G.qs.length) + '%';
		$('#play-prompt').innerHTML = promptHTML(e, G.qtype, false);
		const fb = $('#play-feedback'); fb.className = 'feedback'; fb.innerHTML = '';
		$('#next-btn').hidden = true;
		$('#learn-ui').hidden = G.mode !== 'learn';
		$('#test-ui').hidden = G.mode !== 'test';
		$('#click-ui').hidden = G.mode !== 'click';
		onCellClick = G.mode === 'click' ? c => { if (!G.answered) answer(c.id === e.id, c.id); } : null;
		if (G.mode === 'learn') {
			const box = $('#mc-options'); box.innerHTML = '';
			mcFor(e, QT[G.qtype].answer).forEach((o, k) => {
				const b = document.createElement('button');
				b.className = 'mc-option'; b.dataset.ok = o.ok ? '1' : '';
				b.innerHTML = `<span class="num">${k + 1}</span>${esc(o.label)}`;
				b.addEventListener('click', () => { if (G.answered) return; b.classList.add(o.ok ? 'correct' : 'wrong'); answer(o.ok, null, o.ok ? '' : o.note); });
				box.appendChild(b);
			});
			$('#key-hint').textContent = 'Keys: 1–4 to answer, Enter for next.';
		} else if (G.mode === 'test') {
			const inp = $('#test-input'); inp.value = ''; inp.disabled = false; inp.className = '';
			inp.placeholder = QT[G.qtype].answer === 'sym' ? 'Type the symbol' : 'Type the name';
			$('#test-submit').disabled = false; $('#test-giveup').disabled = false;
			setTimeout(() => inp.focus(), 0);
			$('#key-hint').textContent = 'Enter to guess, Enter again for next. Capitals and spelling marks don’t matter.';
		} else {
			$('#key-hint').textContent = 'Click the element on the table. Enter for next.';
		}
		drawQuestionTable(e, G.qtype, false);
		$('#map-help').textContent = G.mode === 'click' ? 'Click the element' : '';
	}
	// four choices; wrong ones come from nearby elements and the same category, so they're plausible
	function mcFor(e, kind) {
		const near = EL.filter(c => c.id !== e.id).map(c => ({ c, d: Math.abs(c.n - e.n) + (c.cat === e.cat ? 0 : 6) + Math.random() * 8 }))
			.sort((a, b) => a.d - b.d).slice(0, 3).map(x => x.c);
		return shuffle([e, ...near]).map(c => ({ label: kind === 'sym' ? c.sym : c.name, ok: c.id === e.id,
			note: c.id === e.id ? '' : (kind === 'sym' ? `${c.sym} is ${c.name}.` : `${c.name} is ${c.sym}, number ${c.n}.`) }));
	}
	const NAME_FORMS = Typo.lazy(() => EL.flatMap(e => [e.name, ...(ALTS[e.id] || [])].map(norm)));
	function checkAnswer(e, kind, input) {
		const g = norm(input);
		if (!g) return { ok: false };
		if (kind === 'sym') return { ok: g === norm(e.sym) };
		const opts = [e.name, ...(ALTS[e.id] || [])].map(norm);
		return Typo.grade(opts, g, NAME_FORMS);
	}
	function answer(ok, clicked, note) {
		if (G.answered) return;
		const e = byId[G.qs[G.i]];
		G.answered = true; G.lastOk = ok;
		if (ok === true) G.right++;
		G.results.push({ id: e.id, ok, yours: G.yours || null });
		G.yours = null;
		record(e.id, G.mode === 'test' ? 'test' : 'learn', ok);
		const fb = $('#play-feedback');
		fb.className = 'feedback ' + (Typo.fb(ok));
		const ans = `<span class="answer">${esc(e.sym)} · ${esc(e.name)}</span> <span class="muted">(${e.n})</span>`;
		const clickNote = clicked && clicked !== e.id ? `You clicked ${esc(byId[clicked].name)} (${esc(byId[clicked].sym)}).` : '';
		fb.innerHTML = (ok === 'near' ? `≈ Almost — it's ${ans}` : ok ? `✓ Correct — ${ans}` : `✗ It's ${ans}`) + `<span class="note">${esc(catLine(e))}${note ? ' · ' + esc(note) : ''}${clickNote ? ' · ' + clickNote : ''}</span>`;
		document.querySelectorAll('.mc-option').forEach(b => { b.disabled = true; if (b.dataset.ok) b.classList.add('correct'); });
		$('#test-input').disabled = true; $('#test-submit').disabled = true; $('#test-giveup').disabled = true;
		$('#play-score').textContent = `${G.right} correct`;
		$('#play-prompt').innerHTML = promptHTML(e, G.qtype, true);
		drawQuestionTable(e, G.qtype, true, clicked);
		const nb = $('#next-btn'); nb.hidden = false; nb.innerHTML = G.i + 1 < G.qs.length ? 'Next &rarr;' : 'See results &rarr;';
		setTimeout(() => nb.focus(), 0);
	}
	function submitTyped(giveUp) {
		if (G.answered) return;
		const e = byId[G.qs[G.i]], inp = $('#test-input'), v = inp.value.trim();
		if (!giveUp && !v) { inp.focus(); return; }
		const r = giveUp ? { ok: false } : checkAnswer(e, QT[G.qtype].answer, v);
		inp.className = Typo.fb(r.ok);
		G.yours = giveUp ? null : v;
		answer(r.ok, null, r.ok === 'near' ? Typo.note(v, true) : !r.ok && !giveUp ? (r.close ? `So close — check the spelling (“${v}”).` : `You typed “${v}”.`) : '');
	}
	$('#test-submit').addEventListener('click', () => submitTyped(false));
	$('#test-input').addEventListener('keydown', ev => { if (ev.key === 'Enter' && G && !G.answered) { ev.preventDefault(); ev.stopPropagation(); submitTyped(false); } });
	$('#test-giveup').addEventListener('click', () => submitTyped(true));
	$('#click-giveup').addEventListener('click', () => { if (!G.answered) answer(false, null); });
	$('#next-btn').addEventListener('click', next);
	window.addSkip($('#next-btn'), () => {
		if (!G || G.answered) return;
		G.qs = G.qs.filter((_, i) => i !== G.i);
		if (G.i < G.qs.length) question(); else if (G.results.length) summary(); else show('setup');
	});
	function next() {
		if (!G || !G.answered) return;
		G.i++;
		if (G.i < G.qs.length) question(); else summary();
	}
	document.addEventListener('keydown', ev => {
		if (screen !== 'play' || !G) return;
		if (ev.key === 'Enter') {
			if (G.answered) { if (!ev.repeat) { ev.preventDefault(); next(); } }
			return;
		}
		if (G.mode === 'learn' && !G.answered && /^[1-4]$/.test(ev.key) && document.activeElement.tagName !== 'INPUT') {
			const b = document.querySelectorAll('.mc-option')[+ev.key - 1]; if (b) b.click();
		}
	});
	function summary() {
		show('summary');
		const n = Typo.counted(G.results), r = G.results.filter(x => x.ok === true).length;
		$('#summary-score').innerHTML = `${r} / ${n} <small>${n ? Math.round(100 * r / n) : 0}%${Typo.tail(G.results)}</small>`;
		const row = x => { const e = byId[x.id]; return `<li class="${Typo.cls(x.ok)}"><span>${e.n} · ${esc(e.sym)} — ${esc(e.name)}${x.yours ? `<span class="yours">you typed “${esc(x.yours)}”</span>` : ''}</span><span class="res">${Typo.sym(x.ok)}</span></li>`; };
		const wrong = G.results.filter(x => !x.ok), right = G.results.filter(x => x.ok === true);
		$('#summary-list').innerHTML = (wrong.length ? '<li class="section">Missed</li>' + wrong.map(row).join('') : '')
			+ Typo.listHTML(G.results, row) + (right.length ? '<li class="section">Got right</li>' + right.map(row).join('') : '');
		$('#redo-btn').hidden = !wrong.length;
		const missed = new Set(wrong.map(x => x.id)), typos = new Set(G.results.filter(x => x.ok === 'near').map(x => x.id));
		drawTable({ fill: e => missed.has(e.id) ? '#ff6b6b' : typos.has(e.id) ? '#ffd166' : G.first.includes(e.id) ? '#3ddc84' : '#3a1752', label: () => 'full', tip: fullTip });
		$('#map-help').textContent = 'Green = right · red = missed';
	}
	$('#redo-btn').addEventListener('click', () => { const ids = G.results.filter(x => !x.ok).map(x => x.id); startRound(ids); });
	$('#replay-btn').addEventListener('click', () => startRound(G.first));
	$('#exit-btn').addEventListener('click', () => show('setup'));
	$('#exit-play').addEventListener('click', async () => {
		if (G && G.results.length && !(await askUser('Exit this round? Answers so far are saved in your progress.'))) return;
		show('setup');
	});
	$('#start-btn').addEventListener('click', () => startRound());

	// ---------- my progress ----------
	function openStats() {
		show('stats');
		const learned = ALL_IDS.filter(isLearned).length, tried = ALL_IDS.filter(id => progress[id]).length;
		$('#stats-overall').textContent = `${learned} learned · ${tried} practiced · ${ALL_IDS.length - tried} not tried yet`;
		drawTable({ fill: e => isLearned(e.id) ? '#3ddc84' : progress[e.id] ? '#e3c74f' : '#3a1752', label: () => 'full',
			tip: e => { const p = progress[e.id]; return p ? `${e.name}: ${p.right}/${p.seen} right${p.learned ? ' · learned' : ''}` : `${e.name}: not tried`; } });
		$('#map-help').textContent = 'Green = learned · yellow = practiced';
		const rows = EL.filter(e => progress[e.id]).sort((a, b) => {
			const pa = progress[a.id], pb = progress[b.id];
			return (pa.right / pa.seen) - (pb.right / pb.seen) || a.n - b.n;
		});
		$('#stats-list').innerHTML = rows.length ? `<section class="panel"><div class="sub-label" style="margin-top:0">Weakest first</div><ul class="result-list pt-stats">${rows.map(e => {
			const p = progress[e.id];
			return `<li class="${p.learned ? 'right' : 'wrong'}"><span>${e.n} · ${esc(e.sym)} — ${esc(e.name)}<span class="yours">Learn ${p.learnRight}/${p.learnN} · Test ${p.testRight}/${p.testN}</span></span><span class="res">${p.learned ? 'learned' : ''}</span></li>`;
		}).join('')}</ul></section>` : '<section class="panel"><p class="hint" style="margin:0">Play a round and your results show up here.</p></section>';
	}
	$('#open-stats').addEventListener('click', openStats);

	// ---------- screens ----------
	function show(s) {
		screen = s;
		['setup', 'play', 'summary', 'stats', 'ql'].forEach(k => { $('#step-' + k).hidden = k !== (s === 'daily' ? 'ql' : s); });   // Daily is Quick Learn's other page
		$('#main-tabs').hidden = !(s === 'setup' || s === 'stats' || s === 'ql' || s === 'daily');
		document.querySelectorAll('#main-tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.view === s));
		if (s !== 'play') onCellClick = null;
		if (s === 'setup') { onCellClick = null; refreshSetup(); }
		$('#sidebar').scrollTop = 0;
	}
	document.querySelectorAll('#main-tabs .tab').forEach(t => t.addEventListener('click', () => {
		if (t.dataset.view === 'stats') openStats(); else if (t.dataset.view === 'ql' || t.dataset.view === 'daily') openQL(t.dataset.view); else show('setup');
	}));

	// ---------- quick learn ----------
	const QL = window.QuickLearn({
		daily: { noun: 'element' },
		root: $('#step-ql'),
		storageKey: 'elementsTrainer.quicklearn.v1',
		allIds: ALL_IDS,
		exists: id => !!byId[id],
		paths: [
			{ id: 'order', label: 'In order', note: 'By atomic number, starting with hydrogen. Pick how far the set goes; change it any time to add more.',
				options: [{ key: 'range', label: 'Elements', choices: [['18', 'First 18 (H–Ar)'], ['36', 'First 36 (H–Kr)'], ['54', 'First 54 (H–Xe)'], ['86', 'First 86 (H–Rn)'], ['118', 'All 118']] }] },
			{ id: 'cat', label: 'One category', note: 'Only this category, in order.',
				options: [{ key: 'cat', label: 'Category', choices: CAT_ORDER.map(k => [k, CATS[k].name]) }] }
		],
		defaultPath: { id: 'order', opts: { range: '36', cat: 'ng' } },
		pathOrder: p => p.id === 'cat' ? EL.filter(e => e.cat === p.opts.cat).map(e => e.id) : EL.filter(e => e.n <= +(p.opts.range || 36)).map(e => e.id),
		title: id => `${byId[id].sym} · ${byId[id].name}`,
		answerText: id => byId[id].name,
		feedbackAnswer: id => { const e = byId[id]; return `<span class="answer">${esc(e.sym)} · ${esc(e.name)}</span> <span class="muted">(${e.n}, ${esc(catLine(e))})</span>`; },
		studyHTML: id => { const e = byId[id]; return `<div class="ql-study-q"><span class="pt-big">${esc(e.sym)}</span> · number ${e.n}</div><div class="ql-study-a">${esc(e.name)}</div><div class="ql-study-extra">${esc(catLine(e))}${ALTS[id] ? ' · also spelled ' + ALTS[id].join(', ') : ''}</div>`; },
		promptHTML: (id, revealed) => `Which element is <span class="pt-big">${esc(byId[id].sym)}</span>?`,
		mcOptions: id => mcFor(byId[id], 'name'),
		checkTyped: (id, v) => checkAnswer(byId[id], 'name', v),
		placeholder: () => 'Type the element name',
		record, isLearned,
		getProgress: () => JSON.stringify(progress),
		setProgress: str => { progress = JSON.parse(str); saveProgress(); },
		renderItem: (id, revealed) => { onCellClick = null; G = null; drawQuestionTable(byId[id], 'sym2name', revealed); $('#map-help').textContent = ''; },
		renderHome: (levelOf, upNext, K) => {
			onCellClick = null;
			drawTable({ fill: e => upNext.has(e.id) ? K.UP_NEXT_COLOR : levelOf(e.id) ? K.LEVEL_COLORS[levelOf(e.id)] : '#3a1752', label: () => 'full',
				tip: e => `${e.name} — ${upNext.has(e.id) ? 'up next' : levelOf(e.id) === 0 ? 'not started' : levelOf(e.id) >= K.MAX ? 'mastered' : 'level ' + levelOf(e.id)}` });
			$('#map-help').textContent = 'Colored by Quick Learn level · pink = up next';
		},
		setTabsVisible: v => { $('#main-tabs').hidden = !v; },
		settingsNote: 'Questions show the symbol (highlighted on the table) and ask for the name.'
	});
	function openQL(page) { show(page); QL.open(page); }

	// ---------- start ----------
	selectTab(S.sel);
	show('setup');
	window.__periodic = { EL, byId, S, checkAnswer, groupOf };
	openQL('daily');
})();
