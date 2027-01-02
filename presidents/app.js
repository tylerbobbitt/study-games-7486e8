/* Presidents Trainer */
(function () {
	'use strict';

	// ---------- data ----------
	const ERAS = window.PRES_ERAS;
	const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
	const P = window.PRES_DATA.map(p => {
		const startD = parseD(p.start), endD = p.end ? parseD(p.end) : null;
		const era = ERAS.find(e => p.n >= e.range[0] && p.n <= e.range[1]);
		return { ...p, id: 'p' + p.n, startD, endD, era: era.key,
			years: `${startD.getFullYear()}–${endD ? endD.getFullYear() : 'present'}` };
	});
	const byId = Object.fromEntries(P.map(p => [p.id, p]));
	const MIN_N = 1, MAX_N = P.length;
	const eraOf = key => ERAS.find(e => e.key === key);
	const PARTY_COLOR = { 'Democratic': '#4f8bff', 'Republican': '#ff5a5f', 'Whig': '#f2b84b', 'Federalist': '#9a8cff',
		'Democratic-Republican': '#3fc7a3', 'National Republican': '#d38bff', 'National Union': '#ff8f6b', 'Unaffiliated': '#b9b9b9' };
	const ALL_PARTIES = Object.keys(PARTY_COLOR);
	const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'));
	const partyText = p => p.party.join(' / ');
	const vpText = p => p.vp.length ? p.vp.join(', ') : 'none';
	const KIND_LABEL = { number: 'Number', year: 'Year', vp: 'Vice president' };

	// ---------- progress ----------
	const PKEY = 'presidentsTrainer.progress.v1';
	let progress = {};
	try { progress = JSON.parse(localStorage.getItem(PKEY)) || {}; } catch (e) { progress = {}; }
	const saveProgress = () => localStorage.setItem(PKEY, JSON.stringify(progress));
	const isLearned = id => !!(progress[id] && progress[id].learned);
	function record(id, mode, correct) {
		if (correct === 'near') return;   // a one-letter typo doesn't count either way
		const p = progress[id] || (progress[id] = { learnN: 0, learnRight: 0, testN: 0, testRight: 0, lastLearn: null, lastTest: null, learned: false });
		const now = Date.now();
		if (mode === 'test') { p.testN++; p.lastTest = now; if (correct) { p.testRight++; p.learned = true; } else p.learned = false; }
		else { p.learnN++; p.lastLearn = now; if (correct) p.learnRight++; }
		saveProgress();
		if (window.QuickLearnNote) window.QuickLearnNote(id, mode, correct);   // feeds Smart review
	}

	// ---------- helpers ----------
	const $ = s => document.querySelector(s);
	const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
	const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
	// accepted forms of a name: full name, any trailing part (last name, "Van Buren"), or first name + last name skipping middles
	function nameForms(name) {
		const toks = name.split(/\s+/).filter(Boolean);
		const suffix = /^(jr|sr|ii|iii|iv)\.?,?$/i;
		const core = toks.filter(t => !suffix.test(t));
		const forms = new Set([norm(name), norm(core.join(' '))]);
		for (let k = 1; k < core.length; k++) {
			forms.add(norm(core.slice(k).join(' ')));
			if (k > 1) forms.add(norm(core[0] + ' ' + core.slice(k).join(' ')));
		}
		forms.delete('');
		return [...forms];
	}
	const lastName = name => { const t = name.split(/\s+/).filter(x => !/^(jr|sr)\.?$/i.test(x)); return norm(t[t.length - 1]); };
	// last names shared by different presidents: typing just these needs a first name or initials
	const FAMILY = (() => {
		const m = {}; P.forEach(p => { (m[lastName(p.name)] = m[lastName(p.name)] || new Set()).add(p.name); });
		return new Set(Object.keys(m).filter(k => m[k].size > 1));
	})();
	const presForms = p => p.only ? [...new Set([norm(p.name), ...p.only.map(norm)])]
		: [...new Set([...nameForms(p.name), ...(p.alt || []).flatMap(nameForms)])];
	function matchForms(forms, input, all) {
		const g = norm(input);
		if (!g) return { ok: false };
		return Typo.grade(forms, g, all);
	}
	// which president(s) does this typed text name? (used to say "that was the 22nd and 24th")
	const whoIs = input => { const g = norm(input); return g ? P.filter(p => presForms(p).includes(g)) : []; };
	const PRES_FORMS = Typo.lazy(() => P.flatMap(presForms).concat([...FAMILY], 'georgebush'));
	function checkPres(p, input) {
		const r = matchForms(presForms(p), input, PRES_FORMS);
		const g = norm(input);
		if (!r.ok && ((FAMILY.has(g) && lastName(p.name) === g) || (g === 'georgebush' && lastName(p.name) === 'bush'))) return { ok: false, ambiguous: true, close: true };
		// same person, other term (Cleveland 22/24, Trump 45/47) counts only for that number
		return r;
	}
	const vpForms = p => [...new Set(p.vp.flatMap(nameForms))];
	const VP_FORMS = Typo.lazy(() => P.flatMap(vpForms));
	const checkVP = (p, input) => matchForms(vpForms(p), input, VP_FORMS);
	const PARTY_FORMS = {
		'Democratic': ['democratic', 'democrat', 'democrats', 'dem', 'dems', 'd', 'democratic party'],
		'Republican': ['republican', 'republicans', 'gop', 'rep', 'r', 'republican party'],
		'Democratic-Republican': ['democratic republican', 'democratic republicans', 'dem rep', 'demrep', 'dr', 'jeffersonian', 'jeffersonian republican'],
		'National Republican': ['national republican', 'national republicans'],
		'Whig': ['whig', 'whigs', 'w', 'whig party'],
		'Federalist': ['federalist', 'federalists', 'fed', 'f', 'federalist party'],
		'National Union': ['national union', 'union', 'national union party'],
		'Unaffiliated': ['unaffiliated', 'none', 'no party', 'independent', 'nonpartisan', 'non partisan', 'no', 'nothing']
	};
	const PARTY_ALL = Typo.lazy(() => Object.values(PARTY_FORMS).flat().map(norm));
	const checkParty = (p, input) => matchForms(p.party.flatMap(x => (PARTY_FORMS[x] || [x]).map(norm)), input, PARTY_ALL);
	const fmtDate = d => d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
	const shortDate = t => t ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
	// a moment in this president's time in office, as a year when the whole year was theirs, otherwise a date
	function pickWhen(p) {
		const end = p.endD || new Date();
		const y0 = p.startD.getFullYear() + 1, y1 = end.getFullYear() - 1;
		if (y1 >= y0) { const y = y0 + Math.floor(Math.random() * (y1 - y0 + 1)); return { label: String(y), inline: `in <strong>${y}</strong>` }; }
		const a = p.startD.getTime() + 86400000, b = end.getTime() - 86400000;
		const d = new Date(a + Math.random() * Math.max(0, b - a));
		return { label: fmtDate(d), inline: `on <strong>${fmtDate(d)}</strong>` };
	}

	// ---------- state ----------
	const S = {
		screen: 'setup', from: MIN_N, to: MAX_N, kinds: new Set(['number', 'year']), incl: new Set(), excl: new Set(),
		count: 'all', pool: 'all', order: 'shuffle', mode: 'learn', hintYears: false,
		fullSet: [], queue: [], idx: 0, results: [], answered: false, isRedo: false, roundLabel: '',
		step: 0, steps: [], stepRes: [], statMetric: 'learn', statSel: null
	};

	// ---------- the president tiles (left side) ----------
	const tilesBox = $('#tiles');
	let currentRender = null;
	const lum = hex => { const m = /^#([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 0; const v = parseInt(m[1], 16); return (0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) / 255; };
	/* opts.fill(p) -> color or null, opts.off(p), opts.marker(p), opts.selected(p), opts.tip(p), opts.onClick(p) */
	function drawTiles(opts) {
		tilesBox.innerHTML = '';
		ERAS.forEach(e => {
			const lab = document.createElement('div'); lab.className = 'era-label';
			lab.innerHTML = `<span class="sw" style="background:${e.color}"></span>${esc(e.label)}`;
			tilesBox.appendChild(lab);
			P.filter(p => p.era === e.key).forEach(p => {
				const b = document.createElement('button'); b.type = 'button'; b.className = 'ptile'; b.dataset.id = p.id;
				const fill = opts.fill ? opts.fill(p) : null;
				if (fill) { b.style.background = fill; if (lum(fill) > 0.62) b.classList.add('dark'); }
				if (opts.off && opts.off(p)) b.classList.add('off');
				if (opts.selected && opts.selected(p)) b.classList.add('selected');
				b.title = opts.tip ? opts.tip(p) : `${ord(p.n)} president · ${p.years}`;
				b.innerHTML = `<span class="pn">${p.n}</span><span class="pname">${esc(opts.hideNames ? '?' : p.name)}</span><span class="pyears">${p.years}</span>${opts.marker && opts.marker(p) ? '<span class="mark"></span>' : ''}`;
				if (opts.onClick) b.addEventListener('click', () => opts.onClick(p)); else b.style.cursor = 'default';
				tilesBox.appendChild(b);
			});
		});
	}
	const isChosen = p => S.incl.has(p.id) || (p.n >= S.from && p.n <= S.to && !S.excl.has(p.id));
	function toggleChosen(p) {
		if (isChosen(p)) { S.incl.delete(p.id); S.excl.add(p.id); } else { S.excl.delete(p.id); S.incl.add(p.id); }
		renderSetupTiles(); updateSetup();
	}
	function renderSetupTiles() {
		currentRender = renderSetupTiles;
		const pool = new Set(selectionPool().map(p => p.id));
		drawTiles({
			fill: p => pool.has(p.id) ? eraOf(p.era).color : null,
			off: p => !pool.has(p.id),
			marker: p => isLearned(p.id),
			tip: p => `${ord(p.n)} president · ${p.years}${isLearned(p.id) ? ' · ✓ learned' : ''} · click to ${isChosen(p) ? 'remove' : 'add'}`,
			onClick: toggleChosen
		});
		$('#tiles-help').innerHTML = 'Bright = in this round · click to add or remove · <span class="dot-key"></span> learned';
	}
	function renderResultsTiles() {
		currentRender = renderResultsTiles;
		const res = {}; S.results.forEach(r => { res[r.pid] = Typo.all([r.correct, r.bonusOk]); });
		drawTiles({ fill: p => p.id in res ? (Typo.color(res[p.id])) : null, off: p => !(p.id in res) });
		$('#tiles-help').innerHTML = '<span class="key green"></span> right <span class="key red"></span> missed something';
	}

	// ---------- setup UI ----------
	function bindSeg(group, onChange) {
		const box = document.querySelector(`.seg[data-group="${group}"]`);
		box.addEventListener('click', ev => {
			const b = ev.target.closest('.seg-btn'); if (!b) return;
			box.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('active', x === b));
			onChange(b.dataset.val);
		});
	}
	['range-from', 'range-to', 'num-from', 'num-to'].forEach(id => { const el = $('#' + id); el.min = MIN_N; el.max = MAX_N; el.step = 1; });
	function setRange(a, b) {
		a = Math.max(MIN_N, Math.min(MAX_N, a | 0)); b = Math.max(MIN_N, Math.min(MAX_N, b | 0));
		if (a > b) [a, b] = [b, a];
		if (a !== S.from || b !== S.to) { S.incl.clear(); S.excl.clear(); }
		S.from = a; S.to = b;
		$('#range-from').value = a; $('#range-to').value = b;
		$('#num-from').value = a; $('#num-to').value = b;
		$('#range-names').textContent = `${P[a - 1].name.split(' ').pop()} – ${P[b - 1].name.split(' ').pop()} · ${P[a - 1].startD.getFullYear()}–${P[b - 1].endD ? P[b - 1].endD.getFullYear() : 'now'}`;
		document.querySelectorAll('#era-chips .chip').forEach(c => c.classList.toggle('active', +c.dataset.a === a && +c.dataset.b === b));
		if (S.screen === 'setup') renderSetupTiles();
		updateSetup();
	}
	$('#range-from').addEventListener('input', e => setRange(+e.target.value, S.to));
	$('#range-to').addEventListener('input', e => { const v = +e.target.value; setRange(Math.min(S.from, v), Math.max(S.from, v)); });
	$('#num-from').addEventListener('change', e => setRange(+e.target.value, S.to));
	$('#num-to').addEventListener('change', e => setRange(S.from, +e.target.value));
	[['All', MIN_N, MAX_N, null], ...ERAS.map(e => [e.label, e.range[0], e.range[1], e.color]), ['Last 10', MAX_N - 9, MAX_N, null]].forEach(([label, a, b, color]) => {
		const c = document.createElement('button'); c.className = 'chip'; c.dataset.a = a; c.dataset.b = b;
		c.innerHTML = (color ? `<span class="swatch" style="background:${color}"></span>` : '') + esc(label);
		c.addEventListener('click', () => setRange(a, b));
		$('#era-chips').appendChild(c);
	});
	document.querySelectorAll('#kind-checks input').forEach(cb => cb.addEventListener('change', () => {
		cb.checked ? S.kinds.add(cb.value) : S.kinds.delete(cb.value);
		updateSetup();
	}));
	bindSeg('count', v => { S.count = v; updateSetup(); });
	bindSeg('pool', v => { S.pool = v; renderSetupTiles(); updateSetup(); });
	bindSeg('order', v => { S.order = v; });
	bindSeg('play-mode', v => { S.mode = v; });
	$('#hint-years').addEventListener('change', e => { S.hintYears = e.target.checked; });

	function selectionPool() {
		return P.filter(p => isChosen(p) && (S.pool === 'all' || (S.pool === 'learned' ? isLearned(p.id) : !isLearned(p.id))));
	}
	const kindsFor = p => [...S.kinds].filter(k => k !== 'vp' || p.vp.length);
	function buildSet() {
		const pool = selectionPool().filter(p => kindsFor(p).length);
		const rng = S.from === S.to ? `#${S.from}` : `#${S.from}–${S.to}`;
		if (!S.kinds.size) return { ids: [], msg: 'Tick at least one kind of question.' };
		if (!pool.length) return { ids: [], msg: S.pool === 'learned' ? 'Nothing learned in this range yet — get some right in Test mode first.' : S.pool === 'unlearned' ? 'You have learned everyone in this range!' : 'No presidents to ask about here.' };
		const n = S.count === 'all' ? pool.length : Math.min(+S.count, pool.length);
		const ids = shuffle(pool.map(p => p.id)).slice(0, n);
		const tw = [S.incl.size ? `+${S.incl.size} added` : '', S.excl.size ? `−${S.excl.size} removed` : ''].filter(Boolean).join(', ');
		return { ids, label: `${rng} · ${n}`, msg: `${n} of ${pool.length} presidents (${rng})${tw ? `, ${tw} by clicking` : ''}.` };
	}
	$('#clear-clicks').addEventListener('click', () => { S.incl.clear(); S.excl.clear(); renderSetupTiles(); updateSetup(); });
	function updateSetup() {
		const r = buildSet();
		$('#setup-summary').textContent = r.msg;
		$('#start-btn').disabled = !r.ids.length;
		$('#clear-clicks').hidden = !(S.incl.size || S.excl.size);
	}
	function updateProgress() {
		const n = P.filter(p => isLearned(p.id)).length;
		$('#progress-fill').style.width = (100 * n / P.length) + '%';
		$('#progress-text').textContent = `${n} / ${P.length} presidents learned`;
	}
	$('#progress-reset').addEventListener('click', async () => {
		if (!(await askUser('Reset all your Presidents progress? This cannot be undone.'))) return;
		progress = {}; saveProgress(); updateProgress(); renderSetupTiles(); updateSetup();
	});

	// ---------- screens ----------
	function show(screen) {
		S.screen = screen;
		$('#step-setup').hidden = screen !== 'setup';
		$('#step-play').hidden = screen !== 'play';
		$('#step-summary').hidden = screen !== 'summary';
		$('#step-stats').hidden = screen !== 'stats';
		$('#step-ql').hidden = screen !== 'ql' && screen !== 'daily';   // Daily is Quick Learn's other page
		$('#main-tabs').hidden = !(screen === 'setup' || screen === 'stats' || screen === 'ql' || screen === 'daily');
		document.querySelectorAll('#main-tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.view === screen));
		$('#tiles').hidden = screen === 'play';
		$('#stage').hidden = screen !== 'play';
		$('#tiles-help').hidden = screen === 'play';
	}

	// ---------- game ----------
	$('#start-btn').addEventListener('click', () => {
		const r = buildSet(); if (!r.ids.length) return;
		S.fullSet = r.ids; S.roundLabel = r.label;
		startRound(r.ids, false);
	});
	function startRound(pids, isRedo) {
		const ordered = S.order === 'chrono' ? pids.slice().sort((a, b) => byId[a].n - byId[b].n) : shuffle(pids);
		S.queue = ordered.map(pid => {
			const p = byId[pid], ks = kindsFor(p), kind = ks[Math.floor(Math.random() * ks.length)] || 'number';
			return { pid, kind, when: kind === 'year' ? pickWhen(p) : null };
		});
		S.idx = 0; S.results = []; S.isRedo = isRedo;
		$('#play-label').textContent = `${S.roundLabel}${isRedo ? ' · Redo' : ''} · ${S.mode === 'learn' ? 'Learn' : 'Test'}`;
		$('#learn-ui').hidden = S.mode !== 'learn';
		$('#test-ui').hidden = S.mode !== 'test';
		show('play');
		nextQuestion();
	}
	const curQ = () => S.queue[S.idx];
	// the steps still to ask for this question: the main one, then party / VP if their boxes are ticked right now
	function followSteps(q) {
		if (q.kind === 'vp') return [];
		const p = byId[q.pid], out = [];
		if ($('#ask-party').checked) out.push('party');
		if ($('#ask-vp').checked && p.vp.length) out.push('vpf');
		return out;
	}
	const STEP_NAME = { main: 'the president', vpmain: 'the vice president', party: 'the party', vpf: 'the vice president' };
	function mainPrompt(q) {
		const p = byId[q.pid];
		if (q.kind === 'number') return `Who was the <strong>${ord(p.n)}</strong> president?${S.hintYears ? ` <span class="muted">(${p.years})</span>` : ''}`;
		if (q.kind === 'year') return `Who was president ${q.when.inline}?`;
		return `Who was <strong>${esc(p.name)}</strong>'s vice president?${p.vp.length > 1 ? ' <span class="muted">(any of them)</span>' : ''}`;
	}
	function stepPrompt(q, step) {
		const p = byId[q.pid];
		if (step === 'party') return `Which party was <strong>${esc(p.name)}</strong> in?`;
		if (step === 'vpf') return `Who was <strong>${esc(p.name)}</strong>'s vice president?${p.vp.length > 1 ? ' <span class="muted">(any of them)</span>' : ''}`;
		return mainPrompt(q);
	}
	function nextQuestion() {
		S.answered = false; S.step = 0; S.stepRes = [];
		const q = curQ();
		S.steps = [q.kind === 'vp' ? 'vpmain' : 'main'];
		$('#play-progress').textContent = `Question ${S.idx + 1} of ${S.queue.length}`;
		$('#play-score').textContent = `${S.results.filter(r => r.correct === true).length} correct`;
		$('#qbar-fill').style.width = (100 * S.idx / S.queue.length) + '%';
		const fb = $('#play-feedback'); fb.className = 'feedback'; fb.innerHTML = '';
		$('#next-btn').hidden = true;
		askStep();
	}
	function askStep() {
		const q = curQ(), step = S.steps[S.step];
		$('#play-prompt').innerHTML = stepPrompt(q, step);
		if (S.mode === 'learn') {
			renderOptions(q, step);
			$('#mc-step-label').textContent = S.step ? `Bonus · ${STEP_NAME[step]}` : '';
			$('#key-hint').textContent = 'Keys: number keys to answer, Enter for next.';
		} else {
			const inp = $('#test-input');
			inp.placeholder = step === 'party' ? 'Type the party' : (step === 'main' ? 'Type the president (last name is fine)' : 'Type the vice president (last name is fine)');
			inp.value = ''; inp.disabled = false; inp.className = '';
			$('#test-submit').disabled = false; $('#test-giveup').disabled = false;
			setTimeout(() => inp.focus(), 0);
			$('#key-hint').textContent = 'Enter to guess, Enter again for next. Capitals, accents and punctuation don’t matter.';
		}
		renderStage();
	}
	function mcFor(q, step) {
		const p = byId[q.pid];
		if (step === 'party') {
			const wrong = shuffle(ALL_PARTIES.filter(x => !p.party.includes(x))).slice(0, 3);
			return shuffle([p.party[0], ...wrong]).map(x => ({ label: x, ok: p.party.includes(x) }));
		}
		if (step === 'vpmain' || step === 'vpf') {
			const near = shuffle(P.filter(o => o.vp.length && Math.abs(o.n - p.n) <= 8).flatMap(o => o.vp)).filter(v => !p.vp.includes(v));
			const wrong = [...new Set(near)].slice(0, 4);
			return shuffle([p.vp[Math.floor(Math.random() * p.vp.length)], ...wrong]).map(v => ({ label: v, ok: p.vp.includes(v) }));
		}
		return presOptions(p);
	}
	// four other presidents from around the same time (never the same person twice)
	function presOptions(p) {
		const names = new Set([p.name]);
		const near = shuffle(P.filter(o => o.name !== p.name && Math.abs(o.n - p.n) <= 7));
		const wrong = [];
		near.forEach(o => { if (wrong.length < 4 && !names.has(o.name)) { names.add(o.name); wrong.push(o); } });
		return shuffle([p, ...wrong]).map(o => ({ label: o.name, ok: o.name === p.name, note: o.name === p.name ? '' : `${esc(o.name)} was the ${o.n === 24 ? '22nd and 24th' : o.n === 47 ? '45th and 47th' : ord(o.n)} president (${o.years}).` }));
	}
	function renderOptions(q, step) {
		const box = $('#mc-options'); box.innerHTML = '';
		mcFor(q, step).forEach((o, i) => {
			const b = document.createElement('button');
			b.className = 'mc-option'; b.dataset.ok = o.ok ? '1' : '';
			b.innerHTML = `<span class="num">${i + 1}</span>${esc(o.label)}`;
			b.addEventListener('click', () => answerMC(b, o));
			box.appendChild(b);
		});
	}
	function answerMC(btn, o) {
		if (S.answered || S.stepBusy) return;
		document.querySelectorAll('.mc-option').forEach(b => { b.disabled = true; if (b.dataset.ok) b.classList.add('correct'); });
		if (!o.ok) btn.classList.add('wrong');
		stepDone(o.ok, o.label, o.ok ? '' : (o.note || `You picked ${esc(o.label)}.`));
	}
	function answerTyped(giveUp) {
		if (S.answered || S.stepBusy) return;
		const q = curQ(), p = byId[q.pid], step = S.steps[S.step];
		const inp = $('#test-input'), val = inp.value.trim();
		if (!giveUp && !val) { inp.focus(); return; }
		const r = giveUp ? { ok: false } : step === 'main' ? checkPres(p, val) : step === 'party' ? checkParty(p, val) : checkVP(p, val);
		if (r.ambiguous) {   // "Adams", "Bush"... : ask which one instead of marking it wrong
			const fb = $('#play-feedback'); fb.className = 'feedback';
			fb.innerHTML = `<span class="note">Which ${esc(val)}? Add a first name or initials (e.g. “${lastName(p.name) === 'bush' ? 'George W. Bush or H. W. Bush' : 'first name + last name'}”).</span>`;
			inp.select(); return;
		}
		inp.disabled = true; inp.className = Typo.fb(r.ok);
		$('#test-submit').disabled = true; $('#test-giveup').disabled = true;
		let note = r.ok === 'near' ? Typo.note(val) : '';
		if (!giveUp && !r.ok) {
			const who = step === 'main' ? whoIs(val).filter(o => o.name !== p.name) : [];
			note = who.length ? `${esc(who[0].name)} was the ${who.map(o => ord(o.n)).join(' and ')} president.`
				: r.close ? `So close — check the spelling (“${esc(val)}”).` : `You typed “${esc(val)}”.`;
		}
		stepDone(r.ok, giveUp ? '' : val, note);
	}
	$('#test-submit').addEventListener('click', () => answerTyped(false));
	$('#test-giveup').addEventListener('click', () => answerTyped(true));
	$('#test-input').addEventListener('keydown', e => { if (e.key !== 'Enter') return; e.preventDefault(); e.stopPropagation(); answerTyped(false); });

	function stepAnswer(q, step) {
		const p = byId[q.pid];
		return step === 'party' ? partyText(p) : (step === 'main' ? p.name : vpText(p));
	}
	function stepDone(ok, given, note) {
		const q = curQ(), step = S.steps[S.step];
		S.stepRes.push({ step, ok, given });
		// after the main answer, the follow-ups come from the boxes as they are now (only if the main one was right)
		if (S.step === 0) S.steps = S.steps.concat(ok ? followSteps(q) : []);
		const more = S.step < S.steps.length - 1;
		const fb = $('#play-feedback');
		fb.className = 'feedback ' + (Typo.fb(ok));
		fb.innerHTML = (ok === 'near' ? `≈ Almost — it's <span class="answer">${esc(stepAnswer(q, step))}</span>` : ok ? `✓ Correct — <span class="answer">${esc(stepAnswer(q, step))}</span>` : `✗ It was <span class="answer">${esc(stepAnswer(q, step))}</span>`)
			+ (note ? `<span class="note">${note}</span>` : '') + (more ? `<span class="note">Next: ${STEP_NAME[S.steps[S.step + 1]]}…</span>` : '');
		if (S.step === 0) record(q.pid, S.mode, ok);
		if (more) {
			S.stepBusy = true;
			renderStage(true);
			setTimeout(() => { S.stepBusy = false; if (S.screen !== 'play') return; S.step++; fb.className = 'feedback'; fb.innerHTML = ''; askStep(); }, ok ? 900 : 1600);
			return;
		}
		finishQuestion();
	}
	function finishQuestion() {
		const q = curQ();
		S.answered = true;
		const main = S.stepRes[0], bonus = S.stepRes.slice(1);
		S.results.push({ pid: q.pid, kind: q.kind, when: q.when, correct: main.ok, given: main.given, bonus, bonusOk: Typo.all(bonus.map(b => b.ok)) });
		$('#play-score').textContent = `${S.results.filter(r => r.correct === true).length} correct`;
		const last = S.idx === S.queue.length - 1;
		const nb = $('#next-btn'); nb.hidden = false; nb.innerHTML = last ? 'See results &rarr;' : 'Next &rarr;';
		setTimeout(() => nb.focus(), 0);
		renderStage();
	}
	function advance() {
		if (!S.answered) return;
		if (S.idx < S.queue.length - 1) { S.idx++; nextQuestion(); } else showSummary();
	}
	$('#next-btn').addEventListener('click', advance);
	window.addSkip($('#next-btn'), () => {
		if (S.answered || S.stepBusy) return;
		if (S.step > 0) {   // a bonus question: the president's answer already counted, only the bonus goes
			S.steps.splice(S.step, 1);
			if (S.step < S.steps.length) askStep(); else { finishQuestion(); advance(); }
			return;
		}
		S.queue = S.queue.filter((_, i) => i !== S.idx);
		if (S.idx < S.queue.length) nextQuestion(); else if (S.results.length) showSummary(); else exitToSetup();
	});
	document.addEventListener('keydown', e => {
		if (S.screen !== 'play') return;
		if (e.key === 'Enter' && S.answered && !e.repeat && document.activeElement !== $('#next-btn')) { e.preventDefault(); advance(); return; }
		if (S.mode === 'learn' && !S.answered && /^[1-9]$/.test(e.key)) {
			const b = document.querySelectorAll('.mc-option')[+e.key - 1]; if (b && !b.disabled) b.click();
		}
	});
	$('#exit-play').addEventListener('click', async () => {
		if (S.results.length && !(await askUser('Exit this round? Answers so far are still saved to your progress.'))) return;
		exitToSetup();
	});

	// ---------- the stage (left side during play and Quick Learn) ----------
	let QLview = null;   // Quick Learn review toggles: { years, askParty, askVP }
	/* what to show: the question side until the main answer is in, then the facts (minus any still being asked) */
	function stageHTML(p, o) {
		// o: { kind, when, revealed, hide:Set('party','vp'), showYears }
		const facts = [];
		if (o.revealed) {
			facts.push(`<div>In office: <b>${fmtDate(p.startD)} – ${p.endD ? fmtDate(p.endD) : 'present'}</b></div>`);
			facts.push(o.hide.has('party') ? '<div class="hidden-fact">Party: ?</div>'
				: `<div>Party: <b>${p.party.map(x => `<span class="party-dot" style="background:${PARTY_COLOR[x] || '#999'}"></span>${esc(x)}`).join(' / ')}</b></div>`);
			facts.push(o.hide.has('vp') ? '<div class="hidden-fact">Vice president: ?</div>' : `<div>Vice president${p.vp.length > 1 ? 's' : ''}: <b>${esc(vpText(p))}</b></div>`);
			facts.push(`<div>Home state: <b>${esc(p.state)}</b></div>`);
		}
		let top, big, under = '';
		if (o.kind === 'year') { top = 'Who was president'; big = esc(o.when.label); }
		else if (o.kind === 'vp') { top = `${ord(p.n)} president · ${p.years}`; big = esc(p.name); under = o.revealed && !o.hide.has('vp') ? '' : '<div class="stage-years">Vice president?</div>'; }
		else { top = 'Number'; big = `${ord(p.n)} President`; under = o.showYears ? `<div class="stage-years">${p.years}</div>` : ''; }
		const name = o.revealed && o.kind !== 'vp' ? `<div class="stage-film">${esc(p.name)}</div><div class="stage-years">${ord(p.n)} president · ${p.years}</div>` : '';
		const mystery = !o.revealed ? '<div class="stage-mystery">?</div>' : '';
		return `<div class="stage-inner"><div class="stage-cer">${top}</div><div class="stage-cat">${big}</div>${under}${mystery}${name}
			${facts.length ? `<div class="stage-facts">${facts.join('')}</div>` : ''}</div>`;
	}
	function renderStage(midStep) {
		currentRender = null;
		const q = curQ(), p = byId[q.pid];
		const mainDone = S.answered || S.stepRes.length > 0;
		const hide = new Set();
		if (!S.answered) S.steps.slice(midStep ? S.step + 1 : S.step).forEach(s => { if (s === 'party') hide.add('party'); if (s === 'vpf' || s === 'vpmain') hide.add('vp'); });
		$('#stage').innerHTML = stageHTML(p, { kind: q.kind, when: q.when, revealed: mainDone, hide, showYears: S.hintYears });
	}

	// ---------- summary ----------
	const qTitle = r => { const p = byId[r.pid]; return r.kind === 'year' ? `President ${r.when.label}` : r.kind === 'vp' ? `${p.name}'s VP` : `${ord(p.n)} president`; };
	const rAnswer = r => { const p = byId[r.pid]; return r.kind === 'vp' ? vpText(p) : p.name; };
	function showSummary() {
		const bad = S.results.filter(r => !r.correct || !r.bonusOk), right = S.results.filter(r => r.correct === true);
		$('#summary-title').textContent = S.isRedo ? 'Redo complete' : 'Round complete';
		$('#summary-score').innerHTML = `${right.length} / ${Typo.counted(S.results)}<small>${bad.length ? `${bad.length} to go` : (!right.length ? '' : S.isRedo ? 'all fixed! 🎉' : 'perfect! 🎉')}${Typo.tail(S.results)}</small>`;
		const tally = k => { const xs = S.results.flatMap(r => r.bonus.filter(b => b.step === k && b.ok !== 'near')); return xs.length ? `${xs.filter(b => b.ok === true).length} / ${xs.length}` : ''; };
		const bits = [tally('party') && `party: ${tally('party')}`, tally('vpf') && `vice president: ${tally('vpf')}`].filter(Boolean);
		$('#summary-bonus').textContent = bits.length ? 'Bonus questions · ' + bits.join(' · ') : '';
		$('#redo-btn').hidden = !bad.length;
		$('#redo-btn').textContent = `Redo the ${bad.length} I missed`;
		$('#replay-btn').className = bad.length ? 'btn-secondary' : 'btn-primary';
		const list = $('#summary-list'); list.innerHTML = '';
		const row = r => {
			const li = document.createElement('li'); li.className = Typo.cls(Typo.all([r.correct, r.bonusOk]));
			const yours = r.correct !== true ? `<span class="yours">${r.given ? 'You said: ' + esc(r.given) : 'Skipped'}</span>`
				: !r.bonusOk ? `<span class="yours">Missed the ${r.bonus.filter(b => !b.ok).map(b => b.step === 'party' ? 'party' : 'vice president').join(' and ')}</span>`
				: r.bonusOk === 'near' ? `<span class="yours">Typo in the ${r.bonus.filter(b => b.ok === 'near').map(b => b.step === 'party' ? 'party' : 'vice president').join(' and ')}</span>` : '';
			li.innerHTML = `<span>${esc(qTitle(r))}${yours}</span><span class="res">${Typo.sym(r.correct)} ${esc(rAnswer(r))}</span>`;
			return li;
		};
		const section = t => { const li = document.createElement('li'); li.className = 'section'; li.textContent = t; return li; };
		const byN = (a, b) => byId[a.pid].n - byId[b.pid].n;
		if (bad.length) { list.appendChild(section('Missed')); bad.sort(byN).forEach(r => list.appendChild(row(r))); }
		const near = S.results.filter(r => Typo.all([r.correct, r.bonusOk]) === 'near');
		if (near.length) { list.appendChild(section('One-letter typos (not counted)')); near.sort(byN).forEach(r => list.appendChild(row(r))); }
		const good = S.results.filter(r => Typo.all([r.correct, r.bonusOk]) === true);
		if (good.length) { list.appendChild(section('Got right')); good.sort(byN).forEach(r => list.appendChild(row(r))); }
		$('#qbar-fill').style.width = '100%';
		show('summary');
		renderResultsTiles();
	}
	$('#redo-btn').addEventListener('click', () => { const m = S.results.filter(r => !r.correct || !r.bonusOk).map(r => r.pid); if (m.length) startRound(m, true); });
	$('#replay-btn').addEventListener('click', () => startRound(S.fullSet, false));
	$('#exit-btn').addEventListener('click', exitToSetup);
	function exitToSetup() { show('setup'); updateProgress(); updateSetup(); renderSetupTiles(); }

	// ---------- my progress ----------
	const HEAT = ['#3b6fd8', '#f2f2f2', '#e0393e'];
	const mix = (a, b, t) => { const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16); const c = s => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t); return '#' + ((1 << 24) + (c(16) << 16) + (c(8) << 8) + c(0)).toString(16).slice(1); };
	const heat = t => t <= 0.5 ? mix(HEAT[0], HEAT[1], t * 2) : mix(HEAT[1], HEAT[2], (t - 0.5) * 2);
	function statCount(id, metric) {
		const p = progress[id]; if (!p) return 0;
		return metric === 'learn' ? p.learnN || 0 : metric === 'test' ? p.testN || 0 : (p.learnN || 0) + (p.testN || 0);
	}
	function renderStatsTiles() {
		currentRender = renderStatsTiles;
		const max = Math.max(0, ...P.map(p => statCount(p.id, S.statMetric)));
		drawTiles({
			fill: p => { const n = statCount(p.id, S.statMetric); return n <= 0 ? null : heat(max > 1 ? (n - 1) / (max - 1) : 0); },
			selected: p => p.id === S.statSel,
			tip: p => { const x = progress[p.id] || {}; return `${p.name} · Learn ${x.learnN || 0}× · Test ${x.testN || 0}×`; },
			onClick: p => selectStat(p.id)
		});
		$('#heat-legend').innerHTML = !max ? '<span class="muted">Nothing practiced yet in this mode.</span>'
			: `<div class="heat-bar"></div><div class="heat-ticks"><span>1×</span>${max > 2 ? `<span>${Math.round((1 + max) / 2)}×</span>` : ''}${max > 1 ? `<span>${max}×</span>` : ''}</div><div class="heat-none"><span class="swatch-none"></span> not practiced</div>`;
		$('#tiles-help').innerHTML = 'Click a president to jump to them in the list';
	}
	function renderStatsList() {
		const box = $('#stats-list'); box.innerHTML = '';
		const nL = P.filter(p => isLearned(p.id)).length, nP = P.filter(p => statCount(p.id, 'total') > 0).length;
		$('#stats-overall').textContent = `${nL} / ${P.length} learned · ${nP} practiced at least once`;
		ERAS.slice().reverse().forEach(e => {
			const items = P.filter(p => p.era === e.key).reverse();
			const sec = document.createElement('section'); sec.className = 'panel stat-group';
			sec.innerHTML = `<h2 class="stat-head"><span>${esc(e.label)}</span><span class="muted">${items.filter(p => isLearned(p.id)).length} / ${items.length} learned</span></h2>`;
			items.forEach(p => {
				const x = progress[p.id] || {};
				const row = document.createElement('div');
				row.className = 'stat-row' + (S.statSel === p.id ? ' selected' : ''); row.dataset.id = p.id;
				const L = x.learnN ? `<b>Learn</b> ${x.learnN}× · ${x.learnRight || 0} right · last ${shortDate(x.lastLearn)}` : '<b>Learn</b> not yet';
				const T = x.testN ? `<b>Test</b> ${x.testN}× · ${x.testRight || 0} right · last ${shortDate(x.lastTest)}` : '<b>Test</b> not yet';
				row.innerHTML = `<div class="stat-top"><span class="stat-name">${p.n} · ${esc(p.name)}</span>${isLearned(p.id) ? '<span class="badge">✓ learned</span>' : ''}<span class="stat-cap">${p.years}</span></div>
					<div class="stat-meta">${L}</div><div class="stat-meta">${T}</div>`;
				row.addEventListener('click', () => selectStat(p.id));
				sec.appendChild(row);
			});
			box.appendChild(sec);
		});
	}
	function selectStat(id) {
		S.statSel = id;
		document.querySelectorAll('.ptile').forEach(t => t.classList.toggle('selected', t.dataset.id === id));
		document.querySelectorAll('.stat-row').forEach(r => r.classList.toggle('selected', r.dataset.id === id));
		const row = document.querySelector(`.stat-row[data-id="${id}"]`);
		if (row) { row.scrollIntoView({ behavior: 'smooth', block: 'center' }); row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash'); }
	}
	function openStats() { show('stats'); renderStatsList(); renderStatsTiles(); $('#sidebar').scrollTop = 0; }
	bindSeg('stat-metric', v => { S.statMetric = v; renderStatsTiles(); });
	document.querySelectorAll('#main-tabs .tab').forEach(t => t.addEventListener('click', () => t.dataset.view === 'stats' ? openStats() : t.dataset.view === 'ql' || t.dataset.view === 'daily' ? openQL(t.dataset.view) : exitToSetup()));

	// ---------- quick learn ----------
	const showTiles = () => { $('#tiles').hidden = false; $('#stage').hidden = true; $('#tiles-help').hidden = false; };
	const inOrder = (dir, list) => list.slice().sort((a, b) => dir === 'old' ? a.n - b.n : b.n - a.n).map(p => p.id);
	const DIR = { key: 'dir', label: 'Direction', choices: [['old', 'Washington first'], ['new', 'Newest first']] };
	const QL = window.QuickLearn({
		daily: { noun: 'president' },
		root: $('#step-ql'),
		storageKey: 'presidentsTrainer.quicklearn.v1',
		allIds: P.map(p => p.id),
		exists: id => !!byId[id],
		paths: [
			{ id: 'order', label: 'In order', note: 'Every president, one after another.', options: [DIR] },
			{ id: 'era', label: 'One era', note: 'Just the presidents of one era.', options: [{ key: 'era', label: 'Era', choices: ERAS.map(e => [e.key, e.label]) }, DIR] }
		],
		defaultPath: { id: 'order', opts: { dir: 'old', era: 'founding' } },
		pathOrder: pth => inOrder(pth.opts.dir, pth.id === 'era' ? P.filter(p => p.era === pth.opts.era) : P),
		title: id => `${ord(byId[id].n)} president (${byId[id].years})`,
		answerText: id => byId[id].name,
		studyHTML: id => {
			const p = byId[id];
			return `<div class="ql-study-q">${ord(p.n)} president · ${p.years}</div><div class="ql-study-a">${esc(p.name)}</div>
				<div class="ql-study-sub">${esc(partyText(p))} · VP: ${esc(vpText(p))}</div>
				<div class="ql-study-extra">${esc(p.state)} · ${fmtDate(p.startD)} – ${p.endD ? fmtDate(p.endD) : 'present'}</div>`;
		},
		promptHTML: id => { const p = byId[id]; return `Who was the <strong>${ord(p.n)}</strong> president?${QLview && QLview.years ? ` <span class="muted">(${p.years})</span>` : ''}`; },
		reviewToggles: [
			{ key: 'years', label: 'Show the years', def: false },
			{ key: 'askParty', label: 'Then name the party', def: true, deep: true },
			{ key: 'askVP', label: 'Then name the vice president', def: true, deep: true }
		],
		deep: {
			title: 'President, party & vice president', short: 'Deep', noun: 'presidents',
			desc: 'Get the president right and you go on to type their party, then their vice president. The bonus answers don\'t change levels, but Smart type review here favours the ones you miss.',
			filter: () => true
		},
		followUps: id => {
			const p = byId[id], v = QLview || {}, out = [];
			if (v.askParty) out.push({ key: 'askParty', label: 'the party', prompt: `Which party was <strong>${esc(p.name)}</strong> in?`,
				placeholder: 'Type the party', check: val => checkParty(p, val), answer: partyText(p) });
			if (v.askVP && p.vp.length) out.push({ key: 'askVP', label: 'the vice president', prompt: `Who was <strong>${esc(p.name)}</strong>'s vice president?${p.vp.length > 1 ? ' <span class="muted">(any of them)</span>' : ''}`,
				placeholder: 'Type the vice president (last name is fine)', check: val => checkVP(p, val), answer: vpText(p) });
			return out;
		},
		feedbackAnswer: id => `<span class="answer">${esc(byId[id].name)}</span>`,
		setView: v => { QLview = v; },
		reviewGroups: { label: 'Eras', groups: ERAS.map(e => ({ key: e.key, label: e.label, color: e.color })), of: id => byId[id].era },
		mcOptions: id => presOptions(byId[id]),
		checkTyped: (id, v) => checkPres(byId[id], v),
		placeholder: () => 'Type the president (last name is fine)',
		record, isLearned,
		getProgress: () => JSON.stringify(progress),
		setProgress: str => { progress = JSON.parse(str); saveProgress(); },
		renderItem: (id, revealed, hide) => {
			const h = new Set((hide || []).map(k => k === 'askParty' ? 'party' : 'vp'));
			$('#tiles').hidden = true; $('#stage').hidden = false; $('#tiles-help').hidden = true;
			currentRender = null;
			$('#stage').innerHTML = stageHTML(byId[id], { kind: 'number', revealed, hide: h, showYears: !!(QLview && QLview.years) });
		},
		renderHome: (levelOf, upNext, K) => {
			showTiles();
			currentRender = () => {
				drawTiles({
					fill: p => upNext.has(p.id) ? K.UP_NEXT_COLOR : (levelOf(p.id) ? K.LEVEL_COLORS[levelOf(p.id)] : null),
					tip: p => `${p.name} · ${upNext.has(p.id) ? 'up next' : levelOf(p.id) ? (levelOf(p.id) >= K.MAX ? 'mastered' : 'level ' + levelOf(p.id)) : 'not started'}`
				});
				$('#tiles-help').innerHTML = 'Colored by Quick Learn level · pink = up next';
			};
			currentRender();
		},
		setTabsVisible: v => { $('#main-tabs').hidden = !v; },
		settingsNote: 'Quick Learn asks “Who was the Nth president?”. The deep section adds party and vice president.'
	});
	function openQL(page) { show(page); QL.open(page); $('#sidebar').scrollTop = 0; }
	$('#open-stats').addEventListener('click', openStats);

	// ---------- init ----------
	show('setup');
	setRange(S.from, S.to);
	updateProgress();
	window.__presidents = { S, P, byId, checkPres, checkVP, checkParty, presForms, FAMILY, whoIs };
	openQL('daily');
})();
