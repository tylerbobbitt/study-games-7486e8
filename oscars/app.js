/* Oscars Trainer */
(function () {
	'use strict';

	// ---------- data ----------
	// Director and the two screenplay awards are optional (checkbox in Quick Learn). CATS and Q hold whatever is
	// switched on right now and are changed in place by setExtras(); byId and saved progress always cover everything.
	const CORE = ['picture', 'actor', 'actress', 'supActor', 'supActress'], EXTRA = ['director', 'origScreen', 'adaptScreen'];
	const CATS = CORE.slice();
	const CAT_NAME = { picture: 'Best Picture', actor: 'Best Actor', actress: 'Best Actress', supActor: 'Best Supporting Actor', supActress: 'Best Supporting Actress',
		director: 'Best Director', origScreen: 'Best Original Screenplay', adaptScreen: 'Best Adapted Screenplay' };
	const CAT_COLOR = { picture: '#e8c35a', actor: '#5b8def', actress: '#e2609b', supActor: '#4fc48a', supActress: '#b07cf0', director: '#ff8a5c', origScreen: '#5cd0d6', adaptScreen: '#c9d65c' };
	const CAT_SHORT = { picture: 'Picture', actor: 'Actor', actress: 'Actress', supActor: 'Sup. Actor', supActress: 'Sup. Actress', director: 'Director', origScreen: 'Orig. Script', adaptScreen: 'Adap. Script' };
	const ALLQ = window.OSCAR_DATA.map(q => ({ ...q, winners: q.noms.filter(n => n.win) }));
	const Q = ALLQ.filter(q => CORE.includes(q.cat));
	const byId = Object.fromEntries(ALLQ.map(q => [q.id, q]));
	const PHOTOS = window.OSCAR_PHOTOS || { people: {}, casts: {} };
	const YEARS = [...new Set(Q.map(q => q.year))].sort((a, b) => a - b);
	const MIN_Y = YEARS[0], MAX_Y = YEARS[YEARS.length - 1];
	const isActing = q => !!q.cat.match(/^(actor|actress|supActor|supActress)$/);
	const isPerson = q => isActing(q) || q.cat === 'director';   // the answer is a name; otherwise it's a film
	const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'));
	const filmsOf = n => n.film.join(' / ');
	const winnerText = q => q.winners.map(n => isPerson(q) ? `${n.name} (${filmsOf(n)})` : filmsOf(n) + (n.writers && n.writers.length ? ` (${n.writers.join(', ')})` : '')).join(' & ');
	const askWhat = q => `${isPerson(q) ? 'Who' : 'Which film'} won <strong>${CAT_NAME[q.cat]}</strong>`;
	const qTitle = q => `${q.year} · ${CAT_NAME[q.cat]}`;

	// ---------- progress ----------
	const PKEY = 'oscarsTrainer.progress.v1';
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
	// letters that don't break apart into a plain letter + accent, spelled the way you'd type them
	const TRANSLIT = { 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss', 'ł': 'l', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ı': 'i', 'ħ': 'h', 'ŧ': 't' };
	const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[øæœßłđðþıħŧ]/g, c => TRANSLIT[c]);
	const norm = s => plain(s).replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
	// accepted forms of a person's name: full name, any trailing part (last name, "Del Toro", "Downey Jr."),
	// or first name + any trailing part, skipping middle names/initials ("Michael Jordan" for Michael B. Jordan)
	function nameForms(name) {
		const toks = name.replace(/["“”(][^"“”)]*["“”)]/g, ' ').split(/\s+/).filter(Boolean);   // drop quoted nicknames
		const suffix = /^(jr|sr|ii|iii|iv)\.?,?$/i;
		const core = toks.filter(t => !suffix.test(t));
		const suf = toks.filter(t => suffix.test(t)).join(' ');
		const forms = new Set([norm(name), norm(toks.join(' ')), norm(core.join(' '))]);
		for (let k = 1; k < core.length; k++) {
			const tail = core.slice(k).join(' ');
			forms.add(norm(tail));
			forms.add(norm(tail + ' ' + suf));
			if (k > 1) { forms.add(norm(core[0] + ' ' + tail)); forms.add(norm(core[0] + ' ' + tail + ' ' + suf)); }
		}
		forms.delete('');
		return [...forms];
	}
	function filmForms(title) {
		const forms = new Set([norm(title)]);
		const noArt = t => t.replace(/^\s*(the|a|an)\s+/i, '');
		forms.add(norm(noArt(title)));
		if (title.includes(':')) {
			const [a, ...rest] = title.split(':'); const b = rest.join(':');
			[a, b, noArt(a), noArt(b.trim())].forEach(x => forms.add(norm(x)));
		}
		forms.delete('');
		return [...forms];
	}
	// all: every real answer of that kind; typing a different one is wrong, not a typo
	function matchForms(forms, input, all) {
		const g = norm(input);
		if (!g) return { ok: false };
		return Typo.grade(forms, g, all);
	}
	const TEAM_FORMS = { '80-director': ['coenbrothers', 'thecoenbrothers', 'coens', 'thecoens'], '95-director': ['daniels', 'thedaniels'] };
	const PERSON_FORMS = Typo.lazy(() => ALLQ.filter(isPerson).flatMap(q => q.noms.flatMap(n => [n.name, ...(n.names || [])].flatMap(nameForms))).concat(...Object.values(TEAM_FORMS)));
	const FILM_FORMS = Typo.lazy(() => ALLQ.flatMap(q => q.noms.flatMap(n => n.film.flatMap(filmForms))));
	const ROLE_FORMS = Typo.lazy(() => ALLQ.flatMap(q => q.noms.flatMap(n => (n.role || []).flatMap(roleForms))));
	const checkPerson = (q, input) => {
		const forms = q.winners.flatMap(n => [n.name, ...(n.names || [])].flatMap(nameForms)).concat(TEAM_FORMS[q.id] || []);
		return matchForms(forms, input, PERSON_FORMS);
	};
	// a character's name: the whole thing, or any run of its words without titles ("Lecter", "Hannibal Lecter" for Dr. Hannibal Lecter)
	const ROLE_TITLE = /^(dr|mr|mrs|ms|miss|sir|dame|lady|lord|captain|capt|col|colonel|general|gen|sgt|sergeant|father|sister|brother|king|queen|prince|princess|aunt|uncle|judge|professor|prof|the|detective|det|officer|lieutenant|lt|major|reverend|rev|of)\.?$/i;
	function roleForms(role) {
		const alt = role.match(/\[([^\]]+)\]/);   // "General Dolgorucki [Grand Duke Sergius Alexander]": either name works
		if (alt) return [...new Set([...roleForms(role.replace(alt[0], ' ').trim()), ...roleForms(alt[1])])];
		const toks = role.replace(/["“”()]/g, ' ').split(/\s+/).filter(Boolean);
		const core = toks.filter(t => !ROLE_TITLE.test(t));
		const forms = new Set([norm(role), norm(core.join(' '))]);
		for (let i = 0; i < core.length; i++) for (let j = i + 1; j <= core.length; j++) { const f = norm(core.slice(i, j).join(' ')); if (f.length >= 3) forms.add(f); }
		forms.delete('');
		return [...forms];
	}
	const checkRole = (q, input) => matchForms(q.winners.flatMap(n => (n.role || []).flatMap(roleForms)), input, ROLE_FORMS);
	const checkFilm = (q, input, winnersOnly = true) => {
		const src = winnersOnly ? q.winners : q.noms;
		return matchForms(src.flatMap(n => n.film.flatMap(filmForms)), input, FILM_FORMS);
	};

	// ---------- state ----------
	const S = {
		screen: 'setup', from: 2000, to: MAX_Y, years: new Set(), untouched: true, cats: new Set(CATS), incl: new Set(), excl: new Set(), count: 10, pool: 'all', order: 'shuffle',
		mode: 'learn', difficulty: 'easy', nameFilm: false, hintActors: false, hintRoles: false,
		fullSet: [], queue: [], idx: 0, results: [], answered: false, isRedo: false, roundLabel: '', mcStep: 0, mcPick: null,
		statMetric: 'learn', statSel: null
	};

	// ---------- the year grid (left side) ----------
	const svg = d3.select('#grid');
	const tooltip = $('#map-tooltip');
	let currentRender = null;
	const DECADES = d3.range(Math.floor(MIN_Y / 10) * 10, MAX_Y + 1, 10);
	const qsByYear = d3.group(ALLQ, q => q.year);

	function areaSize() { const r = $('#mapcontainer').getBoundingClientRect(); return [Math.max(r.width, 300), Math.max(r.height, 300)]; }
	// finger or mouse? (phones also send made-up mouse events after a tap)
	let touch = matchMedia('(hover: none)').matches;
	window.addEventListener('pointerdown', ev => { touch = ev.pointerType === 'touch'; }, true);
	function showTip(ev, html) {
		if (touch && S.screen === 'setup') return;
		const r = $('#mapcontainer').getBoundingClientRect();
		tooltip.hidden = false; tooltip.innerHTML = html;
		const x = ev.clientX - r.left + 14, y = ev.clientY - r.top + 14;
		tooltip.style.left = Math.min(x, r.width - 260) + 'px'; tooltip.style.top = y + 'px';
	}
	const hideTip = () => { tooltip.hidden = true; };

	/* draws decades as rows, years as columns; each year cell holds one stripe per category.
	   opts.fill(q) -> color, opts.cellClass(year), opts.onYearDown/Enter, opts.onStripeClick, opts.tip(q) */
	function drawGrid(opts) {
		const [w, h] = areaSize();
		svg.attr('viewBox', `0 0 ${w} ${h}`).selectAll('*').remove();
		hideTip();
		const left = 64, top = 64, right = 24, bottom = 40;
		const cw = (w - left - right) / 10;
		const ch = Math.min((h - top - bottom) / DECADES.length, cw * 0.9);
		const g = svg.append('g').attr('transform', `translate(${left},${top})`);
		// header
		g.selectAll('.col-head').data(d3.range(10)).join('text').attr('class', 'grid-axis')
			.attr('x', d => d * cw + cw / 2).attr('y', -10).attr('text-anchor', 'middle').text(d => "'" + d);
		g.selectAll('.row-head').data(DECADES).join('text').attr('class', 'grid-axis')
			.attr('x', -10).attr('y', (d, i) => i * ch + ch / 2 + 4).attr('text-anchor', 'end').text(d => d + 's');
		// legend of stripe order
		const lg = svg.append('g').attr('transform', `translate(${left},${18})`);
		lg.append('text').attr('class', 'grid-axis').attr('x', 0).attr('y', 10).text('Stripes in each year:');
		CATS.forEach((c, i) => {
			const x = 130 + (i % 5) * 92, y = i < 5 ? 0 : 15;
			lg.append('rect').attr('x', x).attr('y', y).attr('width', 8).attr('height', 12).attr('rx', 2).attr('fill', CAT_COLOR[c]);
			lg.append('text').attr('class', 'grid-axis').attr('x', x + 13).attr('y', y + 10).text((i + 1) + ' ' + CAT_SHORT[c]);
		});

		const pad = 3, labelH = 14;
		DECADES.forEach((dec, ri) => {
			for (let ci = 0; ci < 10; ci++) {
				const year = dec + ci;
				if (year < MIN_Y || year > MAX_Y) continue;
				const x = ci * cw, y = ri * ch;
				const cell = g.append('g').attr('class', 'year-cell ' + (opts.cellClass ? opts.cellClass(year) : ''))
					.attr('transform', `translate(${x},${y})`);
				cell.append('rect').attr('class', 'year-bg').attr('x', 1).attr('y', 1).attr('width', cw - 2).attr('height', ch - 2).attr('rx', 4);
				cell.append('text').attr('class', 'year-label').attr('x', 5).attr('y', 12).text(year);
				const qs = qsByYear.get(year) || [];
				const cers = [...new Set(qs.map(q => q.cer))].sort((a, b) => a - b);
				const sw = (cw - 2 * pad - 2) / CATS.length, stripeTop = labelH + 1, stripeH = (ch - stripeTop - pad - 1) / Math.max(cers.length, 1);
				if (!cers.length) cell.append('text').attr('class', 'year-none').attr('x', cw / 2).attr('y', ch / 2 + 8).attr('text-anchor', 'middle').text('no ceremony');
				cers.forEach((cer, k) => {
					CATS.forEach((cat, i) => {
						const q = byId[`${cer}-${cat}`];
						const r = cell.append('rect').attr('x', pad + 1 + i * sw + 0.5).attr('y', stripeTop + k * stripeH + (k ? 1 : 0))
							.attr('width', Math.max(sw - 1.5, 1)).attr('height', Math.max(stripeH - (cers.length > 1 ? 1 : 0), 1)).attr('rx', 1.5);
						if (!q) { r.attr('class', 'stripe none'); return; }
						r.attr('class', 'stripe' + (opts.stripeClass ? ' ' + opts.stripeClass(q) : '')).attr('fill', opts.fill(q)).datum(q)
							.on('mousemove', ev => showTip(ev, opts.tip ? opts.tip(q) : `<b>${qTitle(q)}</b><br>${ord(q.cer)} Academy Awards`))
							.on('mouseleave', hideTip);
						if (opts.marker && opts.marker(q)) {
							const bx = pad + 1 + i * sw + 0.5 + Math.max(sw - 1.5, 1) / 2, by = stripeTop + (k + 1) * stripeH - Math.min(5, stripeH / 4);
							cell.append('circle').attr('class', 'stripe-mark').attr('cx', bx).attr('cy', by).attr('r', Math.max(1.5, Math.min(2.6, sw / 5)));
						}
						if (opts.onStripeDown) r.style('cursor', 'pointer').on('mousedown', ev => { ev.preventDefault(); ev.stopPropagation(); if (!touch) opts.onStripeDown(q, year, ev.shiftKey); });
						if (opts.onStripeClick) r.style('cursor', 'pointer').on('click', ev => { ev.stopPropagation(); opts.onStripeClick(q); });
					});
				});
				if (opts.onYearDown) {
					cell.style('cursor', 'pointer')
						.on('mousedown', ev => { ev.preventDefault(); if (!touch) opts.onYearDown(year, ev.shiftKey); })
						.on('pointerdown', ev => { tap = ev.pointerType === 'touch' ? { year, x: ev.clientX, y: ev.clientY } : null; })
						.on('mouseenter', () => opts.onYearEnter && opts.onYearEnter(year));
				}
			}
		});
		return g;
	}

	// setup grid: shows the current selection; drag across years to choose a range
	let dragStart = null;
	let pendingToggle = null;
	let paint = null;   // Shift held: true = adding years, false = removing them
	let tap = null;     // finger down on a year
	window.addEventListener('pointercancel', () => { tap = null; });
	window.addEventListener('pointerup', ev => {
		const t = tap; tap = null;
		if (t && S.screen === 'setup' && Math.hypot(ev.clientX - t.x, ev.clientY - t.y) < 10) pickYear(t.year);
	});
	window.addEventListener('mouseup', () => {
		paint = null;
		if (pendingToggle) toggleChosen(pendingToggle);
		pendingToggle = null; dragStart = null;
	});
	// individual stripe clicks on top of the range + category selection
	const isChosen = q => S.incl.has(q.id) || (S.years.has(q.year) && S.cats.has(q.cat) && !S.excl.has(q.id));
	function toggleChosen(q) {
		if (isChosen(q)) { S.incl.delete(q.id); S.excl.add(q.id); } else { S.excl.delete(q.id); S.incl.add(q.id); }
		renderSetupGrid(); updateSetup();
	}
	// Shift+click (or a tap on a phone) adds or removes one year. The first pick replaces the untouched starting range.
	function pickYear(y, on) {
		if (!qsByYear.has(y)) return;
		if (S.untouched) S.years.clear();
		if (on === undefined) on = !S.years.has(y);
		if (on) S.years.add(y); else S.years.delete(y);
		Q.forEach(q => { if (q.year === y || S.untouched) { S.incl.delete(q.id); S.excl.delete(q.id); } });
		S.untouched = false;
		if (S.years.size) { S.from = d3.min(S.years); S.to = d3.max(S.years); }
		syncYears();
		return on;
	}
	// "1995, 2003, 2010–2012"
	function yearsText() {
		const runs = [];
		[...S.years].sort((a, b) => a - b).forEach(y => { const r = runs[runs.length - 1]; if (r && r[1] === y - 1) r[1] = y; else runs.push([y, y]); });
		return runs.length > 6 ? `${S.years.size} years` : runs.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', ');
	}
	function renderSetupGrid() {
		currentRender = renderSetupGrid;
		const pool = new Set(selectionPool().map(q => q.id));
		drawGrid({
			fill: q => pool.has(q.id) ? CAT_COLOR[q.cat] : d3.interpolateRgb('#241e14', CAT_COLOR[q.cat])(0.22),
			marker: q => isLearned(q.id),
			cellClass: y => (S.years.has(y) ? 'in-range' : ''),
			tip: q => `<b>${qTitle(q)}</b><br>${ord(q.cer)} Academy Awards${isLearned(q.id) ? '<br><span class="good">✓ learned</span>' : ''}<br><span class="muted">Click to ${isChosen(q) ? 'remove' : 'add'}</span>`,
			onYearDown: (y, shift) => { if (shift) { paint = pickYear(y); return; } pendingToggle = null; dragStart = y; setRange(y, y); },
			onStripeDown: (q, y, shift) => { if (shift) { paint = pickYear(y); return; } pendingToggle = q; dragStart = y; },
			onYearEnter: y => { if (touch) return; if (typeof paint === 'boolean') { if (S.years.has(y) !== paint) pickYear(y, paint); return; } if (dragStart !== null && (!pendingToggle || y !== dragStart)) { pendingToggle = null; setRange(Math.min(dragStart, y), Math.max(dragStart, y)); } }
		});
		$('#grid-help').innerHTML = touch ? 'Tap years to pick them, tap again to remove · <span class="dot-key"></span> learned'
			: 'Drag across years for a range · hold Shift to pick several · click a stripe to add or remove that award · bright = selected, dim = not · <span class="dot-key"></span> learned';
	}

	function renderResultsGrid() {
		currentRender = renderResultsGrid;
		const res = {}; Round.merge(S.results).forEach(r => { res[r.id] = r.correct; });
		const inSet = new Set(S.fullSet);
		drawGrid({
			fill: q => q.id in res ? (Typo.color(res[q.id])) : (inSet.has(q.id) ? '#3ddc84' : 'var(--cell)'),
			tip: q => `<b>${qTitle(q)}</b><br>${esc(winnerText(q))}`
		});
		$('#grid-help').innerHTML = '<span class="key green"></span> right <span class="key red"></span> missed';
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
	['range-from', 'range-to'].forEach(id => { const el = $('#' + id); el.min = MIN_Y; el.max = MAX_Y; el.step = 1; });
	['year-from', 'year-to'].forEach(id => { const el = $('#' + id); el.min = MIN_Y; el.max = MAX_Y; });
	function setRange(a, b) {
		a = Math.max(MIN_Y, Math.min(MAX_Y, a | 0)); b = Math.max(MIN_Y, Math.min(MAX_Y, b | 0));
		if (a > b) [a, b] = [b, a];
		// the year range is a master control: changing it starts the stripe clicks over
		const range = d3.range(a, b + 1);
		if (S.years.size !== range.length || !range.every(y => S.years.has(y))) { S.incl.clear(); S.excl.clear(); }
		S.from = a; S.to = b; S.years = new Set(range); S.untouched = false;
		syncYears();
	}
	function syncYears() {
		const a = S.from, b = S.to, solid = S.years.size === b - a + 1;
		$('#range-from').value = a; $('#range-to').value = b;
		$('#year-from').value = a; $('#year-to').value = b;
		document.querySelectorAll('#decade-chips .chip').forEach(c => c.classList.toggle('active', solid && +c.dataset.a === a && +c.dataset.b === b));
		if (S.screen === 'setup') renderSetupGrid();
		updateSetup();
	}
	$('#years-clear').addEventListener('click', () => { S.years.clear(); S.incl.clear(); S.excl.clear(); S.untouched = false; syncYears(); });
	$('#range-from').addEventListener('input', e => setRange(+e.target.value, S.to));
	$('#range-to').addEventListener('input', e => { const v = +e.target.value; setRange(Math.min(S.from, v), Math.max(S.from, v)); });
	$('#year-from').addEventListener('change', e => setRange(+e.target.value, S.to));
	$('#year-to').addEventListener('change', e => setRange(S.from, +e.target.value));
	const chipBox = $('#decade-chips');
	[['All years', MIN_Y, MAX_Y], ...DECADES.map(d => [d + 's', Math.max(d, MIN_Y), Math.min(d + 9, MAX_Y)]), ['Last 10', MAX_Y - 9, MAX_Y]].forEach(([label, a, b]) => {
		const c = document.createElement('button'); c.className = 'chip'; c.textContent = label; c.dataset.a = a; c.dataset.b = b;
		c.addEventListener('click', () => setRange(a, b));
		chipBox.appendChild(c);
	});

	const catBox = $('#cat-checks');
	const renderCatChecks = () => { catBox.innerHTML = ''; CATS.forEach(c => {
		const l = document.createElement('label'); l.className = 'check-row cat-check';
		l.innerHTML = `<input type="checkbox" value="${c}" ${S.cats.has(c) ? 'checked' : ''} /> <span class="cat-swatch" style="background:${CAT_COLOR[c]}"></span>${CAT_NAME[c]}`;
		l.querySelector('input').addEventListener('change', e => {
			e.target.checked ? S.cats.add(c) : S.cats.delete(c);
			// the checkbox is the master switch: it overrides any stripe clicks in this category
			Q.forEach(q => { if (q.cat === c) { S.incl.delete(q.id); S.excl.delete(q.id); } });
			renderSetupGrid(); updateSetup();
		});
		catBox.appendChild(l);
	}); };
	renderCatChecks();
	// which: false = the five main awards, 'director' = plus Director, true = plus Director and both Screenplays
	function setExtras(which) {
		const add = which === 'director' ? ['director'] : which ? EXTRA : [], want = [...CORE, ...add];
		if (want.join() === CATS.join()) return;
		CATS.splice(0, CATS.length, ...want);
		Q.splice(0, Q.length, ...ALLQ.filter(q => CATS.includes(q.cat)));
		EXTRA.forEach(c => { if (add.includes(c)) S.cats.add(c); else S.cats.delete(c); });
		renderCatChecks(); updateSetup(); updateProgress();
	}
	bindSeg('count', v => { S.count = +v; updateSetup(); });
	bindSeg('pool', v => { S.pool = v; renderSetupGrid(); updateSetup(); });
	bindSeg('order', v => { S.order = v; });
	// Learn starts with photos, Test without; whatever you pick for each one sticks while the app is open
	const diffFor = { learn: 'easy', test: 'hard' };
	bindSeg('play-mode', v => { S.mode = v; $(`.seg[data-group="difficulty"] [data-val="${diffFor[v]}"]`).click(); });
	bindSeg('difficulty', v => { S.difficulty = diffFor[S.mode] = v; });
	$('#name-film').addEventListener('change', e => { S.nameFilm = e.target.checked; });
	$('#hint-actors').addEventListener('change', e => { S.hintActors = e.target.checked; });
	$('#hint-roles').addEventListener('change', e => { S.hintRoles = e.target.checked; });

	function selectionPool() {
		return Q.filter(q => isChosen(q) &&
			(S.pool === 'all' || (S.pool === 'learned' ? isLearned(q.id) : !isLearned(q.id))));
	}
	function buildSet() {
		const pool = selectionPool();
		const yr = yearsText();
		if (!S.years.size && !S.incl.size) return { ids: [], msg: 'Pick at least one year.' };
		if (!S.cats.size && !S.incl.size) return { ids: [], msg: 'Pick at least one category.' };
		if (!pool.length) return { ids: [], msg: S.pool === 'learned' ? 'Nothing learned in these years yet — get some right in Test mode first.' : S.pool === 'unlearned' ? 'You have learned everything in these years!' : 'No awards in these years.' };
		const n = pool.length === 1 ? 1 : S.count, ids = Round.fill(pool.map(q => q.id), n);   // fewer picked than questions: they come round again
		const tw = [S.incl.size ? `+${S.incl.size} added` : '', S.excl.size ? `−${S.excl.size} removed` : ''].filter(Boolean).join(', ');
		return { ids, label: `${yr || 'Picked awards'} · ${n}`, msg: `${n} question${n === 1 ? '' : 's'} from ${pool.length} award${pool.length === 1 ? '' : 's'}${yr ? ` from ${yr}` : ''}${tw ? ` (${tw} by clicking)` : ''}, ${Round.limitText(n, pool.length)}.` };
	}
	$('#clear-clicks').addEventListener('click', () => { S.incl.clear(); S.excl.clear(); renderSetupGrid(); updateSetup(); });
	function updateSetup() {
		const r = buildSet();
		$('#setup-summary').textContent = r.msg;
		$('#start-btn').disabled = !r.ids.length;
		$('#years-picked').textContent = S.years.size ? `Years: ${yearsText()}` : 'No years picked yet';
		$('#years-clear').hidden = S.untouched || !S.years.size;
		$('#clear-clicks').hidden = !(S.incl.size || S.excl.size);
	}
	function updateProgress() {
		const n = Q.filter(q => isLearned(q.id)).length;
		$('#progress-fill').style.width = (100 * n / Q.length) + '%';
		$('#progress-text').textContent = `${n} / ${Q.length} awards learned`;
	}
	$('#progress-reset').addEventListener('click', async () => {
		if (!(await askUser('Reset all your Oscars progress? This cannot be undone.'))) return;
		progress = {}; saveProgress(); updateProgress(); renderSetupGrid(); updateSetup();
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
		$('#grid').style.display = screen === 'play' ? 'none' : 'block';
		$('#stage').hidden = screen !== 'play';
		$('#grid-help').hidden = screen === 'play';
		hideTip();
	}
	window.addEventListener('resize', () => { if (currentRender) currentRender(); });

	// ---------- game ----------
	$('#start-btn').addEventListener('click', () => {
		const r = buildSet(); if (!r.ids.length) return;
		S.fullSet = r.ids; S.roundLabel = r.label;
		startRound(r.ids, false);
	});
	const orderIds = ids => S.order === 'chrono' ? Round.passes(ids, p => p.slice().sort((a, b) => byId[a].cer - byId[b].cer || CATS.indexOf(byId[a].cat) - CATS.indexOf(byId[b].cat))) : Round.spread(ids);

	function startRound(ids, isRedo) {
		S.queue = orderIds(ids); S.idx = 0; S.results = []; S.isRedo = isRedo;
		S.qlRev = false;
		$('#play-label').textContent = `${S.roundLabel}${isRedo ? ' · Redo' : ''} · ${S.mode === 'learn' ? 'Learn' : 'Test'} · ${S.difficulty === 'easy' ? 'Easy' : 'Hard'}`;
		$('#learn-ui').hidden = S.mode !== 'learn';
		$('#test-ui').hidden = S.mode !== 'test';
		show('play');
		nextQuestion();
	}
	const wantFilm = q => S.nameFilm && isActing(q);

	function nextQuestion() {
		S.answered = false; S.mcStep = 0; S.mcPick = null; S.turn = (S.turn || 0) + 1;
		const q = byId[S.queue[S.idx]];
		$('#play-progress').textContent = `Question ${S.idx + 1} of ${S.queue.length}`;
		$('#play-score').textContent = `${S.results.filter(r => r.correct === true).length} correct`;
		$('#qbar-fill').style.width = (100 * S.idx / S.queue.length) + '%';
		$('#play-prompt').innerHTML = `${askWhat(q)} at the <strong>${q.year}</strong> Oscars?${wantFilm(q) ? ' <span class="muted">And for which film?</span>' : ''}`;
		const fb = $('#play-feedback'); fb.className = 'feedback'; fb.innerHTML = '';
		$('#next-btn').hidden = true;
		if (S.mode === 'learn') { renderOptions(q); $('#key-hint').textContent = 'Keys: number keys to answer, Enter for next.'; }
		else {
			const inp = $('#test-input'), fin = $('#film-input');
			inp.placeholder = isPerson(q) ? 'Type the winner (last name is fine)' : 'Type the film';
			[inp, fin].forEach(x => { x.value = ''; x.disabled = false; x.className = ''; });
			$('#film-row').hidden = !wantFilm(q);
			$('#test-submit').disabled = false; $('#test-giveup').disabled = false;
			setTimeout(() => inp.focus(), 0);
			$('#key-hint').textContent = 'Enter to guess, Enter again for next. Capitals, accents and punctuation don’t matter.';
		}
		renderStage();
	}

	// learn mode: options are that year's real nominees (up to 5)
	function renderOptions(q) {
		const box = $('#mc-options'); box.innerHTML = '';
		let opts;
		if (S.mcStep === 0) {
			const others = shuffle(q.noms.filter(n => !n.win)).slice(0, Math.max(0, 5 - q.winners.length));
			opts = shuffle([...q.winners, ...others]).map(n => ({ key: isPerson(q) ? n.name : filmsOf(n), label: isPerson(q) ? n.name : filmsOf(n), ok: n.win }));
			$('#mc-step-label').textContent = wantFilm(q) ? 'Step 1 of 2 · the winner' : '';
		} else {
			// step 2: which film — choose among the films of this category's nominees
			const winFilms = new Set(q.winners.flatMap(n => n.film));
			const allFilms = [...new Set(q.noms.flatMap(n => n.film))];
			const wrong = shuffle(allFilms.filter(f => !winFilms.has(f))).slice(0, 4);
			const right = shuffle([...winFilms]).slice(0, 1);
			opts = shuffle([...right, ...wrong]).map(f => ({ key: f, label: f, ok: winFilms.has(f) }));
			$('#mc-step-label').textContent = 'Step 2 of 2 · the film';
		}
		opts.forEach((o, i) => {
			const b = document.createElement('button');
			b.className = 'mc-option'; b.dataset.ok = o.ok ? '1' : '';
			b.innerHTML = `<span class="num">${i + 1}</span>${esc(o.label)}`;
			b.addEventListener('click', () => answerMC(b, o));
			box.appendChild(b);
		});
	}
	function answerMC(btn, o) {
		if (S.answered) return;
		const q = byId[S.queue[S.idx]];
		const buttons = [...document.querySelectorAll('.mc-option')];
		buttons.forEach(b => { b.disabled = true; if (b.dataset.ok) b.classList.add('correct'); });
		if (!o.ok) btn.classList.add('wrong');
		if (S.mcStep === 0 && wantFilm(q)) {
			S.mcPick = o; const turn = S.turn;
			setTimeout(() => { if (S.turn !== turn) return; S.mcStep = 1; renderOptions(q); }, o.ok ? 450 : 1100);
			return;
		}
		if (S.mcStep === 1) {
			const ok = S.mcPick.ok && o.ok;
			const note = !S.mcPick.ok ? `You picked ${esc(S.mcPick.label)} for the winner.` : (!o.ok ? `Right winner, wrong film (you picked ${esc(o.label)}).` : '');
			return finishAnswer(q, ok, `${S.mcPick.label} — ${o.label}`, note);
		}
		finishAnswer(q, o.ok, o.label, o.ok ? '' : `You picked ${esc(o.label)}.`);
	}

	function answerTyped(giveUp) {
		if (S.answered) return;
		const q = byId[S.queue[S.idx]];
		const inp = $('#test-input'), fin = $('#film-input');
		const val = inp.value.trim(), fval = fin.value.trim();
		if (!giveUp && !val) { inp.focus(); return; }
		if (!giveUp && wantFilm(q) && !fval) { fin.focus(); return; }
		const r1 = giveUp ? { ok: false } : (isPerson(q) ? checkPerson(q, val) : checkFilm(q, val));
		const r2 = wantFilm(q) ? (giveUp ? { ok: false } : checkFilm(q, fval)) : { ok: true };
		[inp, fin].forEach(x => { x.disabled = true; });
		$('#test-submit').disabled = true; $('#test-giveup').disabled = true;
		inp.className = Typo.fb(r1.ok);
		if (wantFilm(q)) fin.className = Typo.fb(r2.ok);
		const notes = [];
		if (!giveUp) {
			if (r1.ok === 'near') notes.push(Typo.note(val));
			if (wantFilm(q) && r2.ok === 'near') notes.push('Film: ' + Typo.note(fval));
			if (!r1.ok) notes.push(r1.close ? `So close on the ${isPerson(q) ? 'name' : 'title'} — check the spelling (“${esc(val)}”).` : `You typed “${esc(val)}”.`);
			if (wantFilm(q) && !r2.ok) notes.push(r2.close ? `Film was close — check the spelling (“${esc(fval)}”).` : `Film: you typed “${esc(fval)}”.`);
			if (r1.ok && wantFilm(q) && !r2.ok) notes.unshift('Right winner, wrong film.');
		}
		finishAnswer(q, Typo.all([r1.ok, r2.ok]), giveUp ? '' : (wantFilm(q) ? `${val} — ${fval}` : val), notes.join('<br>'));
	}
	$('#test-submit').addEventListener('click', () => answerTyped(false));
	$('#test-giveup').addEventListener('click', () => answerTyped(true));
	['#test-input', '#film-input'].forEach(sel => $(sel).addEventListener('keydown', e => {
		if (e.key !== 'Enter') return;
		e.preventDefault(); e.stopPropagation();
		const q = byId[S.queue[S.idx]];
		if (sel === '#test-input' && wantFilm(q) && !$('#film-input').value.trim()) { $('#film-input').focus(); return; }
		answerTyped(false);
	}));

	function finishAnswer(q, correct, given, note) {
		S.answered = true;
		S.results.push({ id: q.id, correct, given });
		record(q.id, S.mode, correct);
		const fb = $('#play-feedback');
		fb.className = 'feedback ' + (Typo.fb(correct));
		const ans = esc(winnerText(q));
		fb.innerHTML = (correct === 'near' ? `≈ Almost — it's <span class="answer">${ans}</span>` : correct ? `✓ Correct — <span class="answer">${ans}</span>` : `✗ It was <span class="answer">${ans}</span>`) + (note ? `<span class="note">${note}</span>` : '');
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
		if (S.answered) return;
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

	// ---------- the stage (left side during play) ----------
	const photoImg = (file, alt, cls) => file
		? `<img class="${cls}" src="photos/${esc(file)}" alt="${esc(alt)}" loading="eager" />`
		: `<div class="${cls} no-photo"><span>no photo</span></div>`;
	function castCaption(c, revealed) {
		const showName = revealed || (S.difficulty === 'easy' && S.hintActors);
		const showRole = revealed || (S.difficulty === 'easy' && S.hintRoles);
		const parts = [];
		if (showName) parts.push(`<b>${esc(c.name)}</b>`);
		if (showRole && c.role) parts.push(`<i>${esc(c.role)}</i>`);
		return parts.join('<br>') || '&nbsp;';
	}
	let QLview = null;   // set by Quick Learn's Review only / Type review toggles: { photos, film }
	const filmHint = q => isPerson(q) && QLview && QLview.film ? q.winners.map(n => filmsOf(n)).join(' / ') : '';
	function renderStage() {
		currentRender = null;
		const q = byId[S.queue[S.idx]];
		const easy = QLview ? !!QLview.photos : S.difficulty === 'easy', revealed = S.answered;
		const hide = (QLview && S.qlHide) || new Set();   // Quick Learn follow-ups still to answer
		let photos = '';
		const headshots = isActing(q) || (isPerson(q) && q.winners.some(n => PHOTOS.people[n.pid]));
		if (headshots) {
			if (easy || revealed) {
				const roleOf = n => (n.role || []).join(' / ');
				photos = `<div class="headshots">${q.winners.map(n => `<figure>${(n.pids || [n.pid]).map(p => photoImg(PHOTOS.people[p], revealed ? n.name : 'Winner', 'headshot')).join(' ')}
					${revealed ? `<figcaption><b>${esc(n.name)}</b>${roleOf(n) && !hide.size ? ` <span class="as">as ${esc(roleOf(n))}</span>` : ''}${hide.has('askFilm') ? '' : `<br><i>${esc(filmsOf(n))}</i>`}</figcaption>`
						: (S.hintRoles && roleOf(n) ? `<figcaption><span class="as">as</span> <b>${esc(roleOf(n))}</b></figcaption>` : '')}</figure>`).join('')}</div>`;
			}
		} else if (!isPerson(q) && (easy || revealed)) {
			const w = q.winners[0], cast = (w && PHOTOS.casts[w.fid[0]]) || [];
			photos = cast.length ? `<div class="cast-label">${revealed ? 'Top-billed cast' : 'Top-billed cast of the winning film'}</div><div class="cast-grid">${cast.map(c => `<figure>${photoImg(c.file, revealed ? c.name : 'Cast member', 'cast-photo')}
				<figcaption>${castCaption(c, revealed)}</figcaption></figure>`).join('')}</div>`
				: (easy && !revealed && q.cat === 'picture' ? '<div class="cast-label">No cast photos for this film</div>' : '');
		}
		const nomList = revealed && !hide.size ? `<div class="nominees"><div class="nom-title">Nominees</div>${q.noms.map(n => `<div class="nom ${n.win ? 'win' : ''}">${n.win ? '★' : '·'} ${isPerson(q) ? `${esc(n.name)} <i>${esc(filmsOf(n))}</i>${(n.role || []).length ? ` <span class="as">as ${esc(n.role.join(' / '))}</span>` : ''}` : `<i>${esc(filmsOf(n))}</i>${(n.writers || []).length ? ` <span class="as">${esc(n.writers.join(', '))}</span>` : ''}`}</div>`).join('')}</div>` : '';
		if (S.qlRev && !revealed) {   // reverse question: everything but the year
			$('#stage').innerHTML = `<div class="stage-inner"><div class="stage-cer">Which year?</div><div class="stage-cat">${CAT_NAME[q.cat]}</div>
				${photos.replace(/<div class="cast-label">.*?<\/div>/, '')}
				<div class="stage-film">${esc(q.winners.map(n => isPerson(q) ? n.name : filmsOf(n)).join(' & '))}</div>
				${isPerson(q) ? `<div class="stage-by">for <i>${esc(q.winners.map(filmsOf).join(' / '))}</i></div>` : ''}</div>`;
			return;
		}
		$('#stage').innerHTML = `<div class="stage-inner">
			<div class="stage-cer">${ord(q.cer)} Academy Awards · ${q.year} <span class="muted">(films of ${esc(q.filmYear)})</span></div>
			<div class="stage-cat">${CAT_NAME[q.cat]}</div>
			${!revealed && filmHint(q) ? `<div class="stage-film-hint">for <i>${esc(filmHint(q))}</i></div>` : ''}
			${photos}
			${!photos && !revealed ? '<div class="stage-mystery">?</div>' : ''}
			${!photos && revealed && hide.size ? `<div class="stage-film">${esc(q.winners.map(n => n.name).join(' & '))}</div>` : ''}
			${revealed && !headshots ? q.winners.map(n => `<div class="stage-film">${esc(isPerson(q) ? n.name : filmsOf(n))}</div>${isPerson(q) ? `<div class="stage-by">for <i>${esc(filmsOf(n))}</i></div>` : n.writers ? `<div class="stage-by">written by ${esc(n.writers.join(', '))}</div>` : ''}`).join('') : ''}
			${nomList}
		</div>`;
	}

	// ---------- summary ----------
	function showSummary() {
		const all = Round.merge(S.results), right = all.filter(r => r.correct === true), wrong = all.filter(r => !r.correct), nRight = S.results.filter(r => r.correct === true).length;
		$('#summary-title').textContent = S.isRedo ? 'Redo complete' : 'Round complete';
		$('#summary-score').innerHTML = `${nRight} / ${Typo.counted(S.results)}<small>${wrong.length ? `${wrong.length} to go` : (!nRight ? '' : S.isRedo ? 'all fixed! 🎉' : 'perfect! 🎉')}${Typo.tail(S.results)}</small>`;
		$('#redo-btn').hidden = !wrong.length;
		$('#redo-btn').textContent = `Redo the ${wrong.length} I missed`;
		$('#replay-btn').className = wrong.length ? 'btn-secondary' : 'btn-primary';
		const list = $('#summary-list'); list.innerHTML = '';
		const row = r => {
			const q = byId[r.id];
			const li = document.createElement('li'); li.className = Typo.cls(r.correct);
			const yours = r.correct !== true ? `<span class="yours">${r.given ? 'You said: ' + esc(r.given) : 'Skipped'}</span>` : '';
			li.innerHTML = `<span>${esc(qTitle(q))}${Round.times(r)}${yours}</span><span class="res">${Typo.sym(r.correct)} ${esc(winnerText(q))}</span>`;
			return li;
		};
		const section = t => { const li = document.createElement('li'); li.className = 'section'; li.textContent = t; return li; };
		const byTime = (a, b) => byId[a.id].cer - byId[b.id].cer;
		if (wrong.length) { list.appendChild(section('Missed')); wrong.sort(byTime).forEach(r => list.appendChild(row(r))); }
		const near = all.filter(r => r.correct === 'near');
		if (near.length) { list.appendChild(section('One-letter typos (not counted)')); near.sort(byTime).forEach(r => list.appendChild(row(r))); }
		if (right.length) { list.appendChild(section('Got right')); right.sort(byTime).forEach(r => list.appendChild(row(r))); }
		$('#qbar-fill').style.width = '100%';
		show('summary');
		renderResultsGrid();
	}
	$('#redo-btn').addEventListener('click', () => { const m = Round.merge(S.results).filter(r => !r.correct).map(r => r.id); if (m.length) startRound(m, true); });
	$('#replay-btn').addEventListener('click', () => startRound(S.fullSet, false));
	$('#exit-btn').addEventListener('click', exitToSetup);
	function exitToSetup() { show('setup'); updateProgress(); updateSetup(); renderSetupGrid(); }

	// ---------- my progress ----------
	const HEAT = d3.interpolateRgbBasis(['#3b6fd8', '#f2f2f2', '#e0393e']);
	const fmtDate = t => t ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
	function statCount(id, metric) {
		const p = progress[id]; if (!p) return 0;
		return metric === 'learn' ? p.learnN || 0 : metric === 'test' ? p.testN || 0 : (p.learnN || 0) + (p.testN || 0);
	}
	function renderStatsGrid() {
		currentRender = renderStatsGrid;
		const max = d3.max(Q, q => statCount(q.id, S.statMetric)) || 0;
		const color = n => n <= 0 ? 'var(--cell)' : HEAT(max > 1 ? (n - 1) / (max - 1) : 0);
		drawGrid({
			fill: q => color(statCount(q.id, S.statMetric)),
			stripeClass: q => q.id === S.statSel ? 'stat-selected' : '',
			tip: q => { const p = progress[q.id] || {}; return `<b>${qTitle(q)}</b><br>${esc(winnerText(q))}<br>Learn ${p.learnN || 0}× · Test ${p.testN || 0}×`; },
			onStripeClick: q => selectStat(q.id)
		});
		const lg = $('#heat-legend');
		lg.innerHTML = !max ? '<span class="muted">Nothing practiced yet in this mode.</span>'
			: `<div class="heat-bar"></div><div class="heat-ticks"><span>1×</span>${max > 2 ? `<span>${Math.round((1 + max) / 2)}×</span>` : ''}${max > 1 ? `<span>${max}×</span>` : ''}</div><div class="heat-none"><span class="swatch-none"></span> not practiced</div>`;
		$('#grid-help').innerHTML = 'Hover a stripe for details · click to jump to it in the list';
	}
	function renderStatsList() {
		const box = $('#stats-list'); box.innerHTML = '';
		const nL = Q.filter(q => isLearned(q.id)).length, nP = Q.filter(q => statCount(q.id, 'total') > 0).length;
		$('#stats-overall').textContent = `${nL} / ${Q.length} learned · ${nP} practiced at least once`;
		DECADES.slice().reverse().forEach(dec => {
			const items = Q.filter(q => q.year >= dec && q.year <= dec + 9).sort((a, b) => b.cer - a.cer || CATS.indexOf(a.cat) - CATS.indexOf(b.cat));
			if (!items.length) return;
			const sec = document.createElement('section'); sec.className = 'panel stat-group';
			sec.innerHTML = `<h2 class="stat-head"><span>${dec}s</span><span class="muted">${items.filter(q => isLearned(q.id)).length} / ${items.length} learned</span></h2>`;
			items.forEach(q => {
				const p = progress[q.id] || {};
				const row = document.createElement('div');
				row.className = 'stat-row' + (S.statSel === q.id ? ' selected' : ''); row.dataset.id = q.id;
				const L = p.learnN ? `<b>Learn</b> ${p.learnN}× · ${p.learnRight || 0} right · last ${fmtDate(p.lastLearn)}` : '<b>Learn</b> not yet';
				const T = p.testN ? `<b>Test</b> ${p.testN}× · ${p.testRight || 0} right · last ${fmtDate(p.lastTest)}` : '<b>Test</b> not yet';
				row.innerHTML = `<div class="stat-top"><span class="stat-name">${q.year} · ${CAT_SHORT[q.cat]}</span>${isLearned(q.id) ? '<span class="badge">✓ learned</span>' : ''}<span class="stat-cap">${esc(winnerText(q))}</span></div>
					<div class="stat-meta">${L}</div><div class="stat-meta">${T}</div>`;
				row.addEventListener('click', () => selectStat(q.id));
				sec.appendChild(row);
			});
			box.appendChild(sec);
		});
	}
	function selectStat(id) {
		S.statSel = id;
		svg.selectAll('.stripe').classed('stat-selected', q => q && q.id === id);
		document.querySelectorAll('.stat-row').forEach(r => r.classList.toggle('selected', r.dataset.id === id));
		const row = document.querySelector(`.stat-row[data-id="${id}"]`);
		if (row) { row.scrollIntoView({ behavior: 'smooth', block: 'center' }); row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash'); }
	}
	function openStats() { show('stats'); renderStatsList(); renderStatsGrid(); $('#sidebar').scrollTop = 0; }
	bindSeg('stat-metric', v => { S.statMetric = v; renderStatsGrid(); });
	document.querySelectorAll('#main-tabs .tab').forEach(t => t.addEventListener('click', () => t.dataset.view === 'stats' ? openStats() : t.dataset.view === 'ql' || t.dataset.view === 'daily' ? openQL(t.dataset.view) : exitToSetup()));

	// ---------- year stories ----------
	// how one ceremony fits together, worked out from the winners: films by how many of these eight awards they took, then
	// the winners who had won before. Director and the screenplays are always in it, learned or not
	const STORY_ORDER = ['picture', 'director', 'actor', 'actress', 'supActor', 'supActress', 'origScreen', 'adaptScreen'];
	const listText = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
	function yearStory(cer) {
		const films = [], repeats = [];
		ALLQ.filter(q => q.cer === cer).sort((a, b) => STORY_ORDER.indexOf(a.cat) - STORY_ORDER.indexOf(b.cat)).forEach(q => q.winners.forEach(n => {
			let f = films.find(x => n.fid.some(i => x.fids.includes(i)));
			if (!f) films.push(f = { fids: [], title: filmsOf(n), cats: [], parts: [] });
			f.fids.push(...n.fid);
			f.cats.push(q.cat); f.parts.push(`<b>${CAT_NAME[q.cat]}</b>${isPerson(q) ? ` (${esc(n.name)})` : ''}`);
			if (isPerson(q)) (n.pids || [n.pid]).forEach((pid, k) => {
				const before = ALLQ.filter(p => p.cer < cer && isPerson(p) && p.winners.some(w => (w.pids || [w.pid]).includes(pid))).sort((a, b) => a.cer - b.cer);
				const name = n.pids && n.names ? n.names[k] : n.name;
				if (before.length && name && !repeats.some(r => r.pid === pid)) repeats.push({ pid, text: `<b>${esc(name)}</b> had won before: ${listText([...new Set(before.map(p => p.cat))].map(c => `${CAT_NAME[c]} in ${listText(before.filter(p => p.cat === c).map(p => p.year))}`))}.` });
			});
		}));
		films.sort((a, b) => b.cats.length - a.cats.length || STORY_ORDER.indexOf(a.cats[0]) - STORY_ORDER.indexOf(b.cats[0]));
		const pic = films.find(f => f.cats.includes('picture')), top = films[0];
		const lead = top.cats.length === 1 ? 'The big awards were spread out: no film won more than one of these.'
			: pic === top || pic.cats.length === top.cats.length ? (pic.cats.length >= 4 ? `<i>${esc(pic.title)}</i> was the film of the year, with ${pic.cats.length} of these awards.` : `<i>${esc(pic.title)}</i> won Best Picture and ${pic.cats.length - 1} more of these awards.`)
			: `<i>${esc(pic.title)}</i> won Best Picture, but <i>${esc(top.title)}</i> won the most of these awards.`;
		return { films, repeats, lead, pic };
	}
	const storyHTML = id => {
		const q = byId[id], s = yearStory(q.cer);
		return `<div class="ql-new-badge">Year story</div><div class="ql-study-q">${ord(q.cer)} Academy Awards · films of ${esc(q.filmYear)}</div><div class="ql-study-a">${q.year}</div>
			<p class="story-lead">${s.lead}</p>
			<ul class="story-films">${s.films.map(f => `<li><i>${esc(f.title)}</i> won ${listText(f.parts)}.</li>`).join('')}</ul>
			${s.repeats.length ? `<p class="story-more">${s.repeats.map(r => r.text).join('<br>')}</p>` : ''}`;
	};
	function renderStoryStage(id) {
		const q = byId[id], s = yearStory(q.cer);
		currentRender = null; $('#grid').style.display = 'none'; $('#stage').hidden = false; $('#grid-help').hidden = true; hideTip();
		$('#stage').innerHTML = `<div class="stage-inner"><div class="stage-cer">${ord(q.cer)} Academy Awards</div><div class="stage-cat">The ${q.year} Oscars</div>
			<div class="stage-by">Best Picture</div><div class="stage-film">${esc(s.pic.title)}</div></div>`;
	}
	// reverse questions: the winner is given, you say the year of the ceremony
	const winnersLine = q => q.winners.map(n => isPerson(q) ? `<strong>${esc(n.name)}</strong> (<i>${esc(filmsOf(n))}</i>)` : `<strong><i>${esc(filmsOf(n))}</i></strong>`).join(' and ');
	function checkYear(q, input) {
		const g = input.replace(/\D/g, ''), is = y => g === String(y) || (g.length === 2 && g === String(y).slice(2));
		if (is(q.year)) return { ok: true };
		const filmYears = String(q.filmYear).split('/').map((y, i, a) => (i ? a[0].slice(0, 4 - y.length) + y : y));
		return { ok: false, note: filmYears.some(is) ? `${esc(input)} is when the film came out. The ceremony was in ${q.year}.` : '' };
	}

	// ---------- quick learn ----------
	const showGrid = () => { $('#grid').style.display = 'block'; $('#stage').hidden = true; $('#grid-help').hidden = false; };
	const chrono = (dir, list) => list.slice().sort((a, b) => (dir === 'old' ? a.cer - b.cer : b.cer - a.cer) || CATS.indexOf(a.cat) - CATS.indexOf(b.cat)).map(q => q.id);
	const DIR = { key: 'dir', label: 'Direction', choices: [['new', 'Newest first'], ['old', 'Oldest first']] };
	// reviews now start with photos off; switch over anyone who saved the old default (once)
	try {
		const k = 'oscarsTrainer.quicklearn.v1', saved = JSON.parse(localStorage.getItem(k));
		if (saved && saved.settings && !saved.settings.photosOffV) {
			saved.settings.photosOffV = 1;
			if (saved.settings.toggles) saved.settings.toggles.photos = false;
			localStorage.setItem(k, JSON.stringify(saved));
		}
	} catch (e) { /* no saved state yet */ }
	const QL = window.QuickLearn({
		daily: { noun: 'award', batch: 'year' },
		story: { html: storyHTML, render: renderStoryStage },
		reverse: {
			can: () => true,
			promptHTML: id => `${winnersLine(byId[id])} won <strong>${CAT_NAME[byId[id].cat]}</strong> at which year's Oscars? <span class="muted">(the year of the ceremony)</span>`,
			mcOptions: id => {
				const y = byId[id].year, near = YEARS.filter(x => x !== y).sort((a, b) => Math.abs(a - y) - Math.abs(b - y)).slice(0, 10);
				return [y, ...shuffle(near).slice(0, 4)].sort((a, b) => a - b).map(x => ({ label: String(x), ok: x === y, note: x === y ? '' : `You picked ${x}.` }));
			},
			check: (id, v) => checkYear(byId[id], v),
			placeholder: 'Type the year',
			answerHTML: id => `<span class="answer">${byId[id].year}</span>, the ${ord(byId[id].cer)} Academy Awards (films of ${esc(byId[id].filmYear)})`
		},
		root: $('#step-ql'),
		storageKey: 'oscarsTrainer.quicklearn.v1',
		get allIds() { return Q.map(q => q.id); },
		exists: id => !!byId[id] && CATS.includes(byId[id].cat),
		extra: { set: setExtras, choices: [
			{ value: 'director', label: 'Also learn Director', note: 'One more award a year (6 in all). Catches up on the years you\'ve already learned first.' },
			{ value: true, label: 'Also learn Director and Screenplay', note: 'Three more awards a year: Director, Original Screenplay and Adapted Screenplay. What you\'ve already learned is kept either way.' }
		] },
		// Year by year: each learning session is one ceremony, or whatever is left of it
		newBatch: (id, p) => (p.id === 'years' ? { key: byId[id].cer, label: `${byId[id].year}` + (byId[id].year === 1930 ? ` (${ord(byId[id].cer)} ceremony)` : '') } : null),
		paths: [
			{ id: 'years', label: 'Year by year', note: 'One ceremony per session, every category you haven\'t learned from it yet.', options: [DIR] },
			{ id: 'category', label: 'One category', note: 'One category, year after year.',
				options: [{ key: 'cat', label: 'Category', get choices() { return CATS.map(c => [c, CAT_NAME[c]]); } }, DIR] }
		],
		defaultPath: { id: 'years', opts: { dir: 'new', cat: 'picture' } },
		pathOrder: p => p.id === 'category' ? chrono(p.opts.dir, Q.filter(q => q.cat === p.opts.cat)) : chrono(p.opts.dir, Q),
		title: id => qTitle(byId[id]),
		answerText: id => winnerText(byId[id]),
		studyHTML: id => {
			const q = byId[id];
			const main = q.winners.map(n => isPerson(q) ? n.name : filmsOf(n)).join(' & ');
			const sub = isActing(q) ? q.winners.map(n => `<i>${esc(filmsOf(n))}</i>${(n.role || []).length ? ` <span class="as">as ${esc(n.role.join(' / '))}</span>` : ''}`).join('<br>')
				: isPerson(q) ? q.winners.map(n => `for <i>${esc(filmsOf(n))}</i>`).join(' & ')
				: q.winners.filter(n => n.writers).map(n => `written by ${esc(n.writers.join(', '))}`).join('<br>');
			return `<div class="ql-study-q">${q.year} · ${CAT_NAME[q.cat]}</div><div class="ql-study-a">${esc(main)}</div>${sub ? `<div class="ql-study-sub">${sub}</div>` : ''}
				<div class="ql-study-extra">${ord(q.cer)} Academy Awards · films of ${esc(q.filmYear)}</div>`;
		},
		promptHTML: id => { const q = byId[id], f = filmHint(q); return `${askWhat(q)}${f ? ` for <i>${esc(f)}</i>` : ''} at the <strong>${q.year}</strong> Oscars?`; },
		reviewToggles: [
			{ key: 'reverse', label: 'Mix in reverse questions', note: '(name the year)', def: false },
			{ key: 'photos', label: 'Show photos', def: false },
			{ key: 'film', label: 'Show the film', note: '(acting awards, director)', def: false, excludes: ['filmToo'] },
			{ key: 'filmToo', label: 'Also guess the film', note: '(acting awards, director)', def: false, mainFollow: true, excludes: ['film'] },
			{ key: 'askFilm', label: 'Then name the film', def: true, deep: true },
			{ key: 'askRole', label: 'Then name the character', def: true, deep: true }
		],
		deep: {
			title: 'Acting awards · winner, film, character', short: 'Acting', noun: 'acting awards',
			desc: 'Only the four acting awards (in the ticked categories). Get the winner right and you go on to type the film, then the character they played. The bonus answers don\'t change levels, but Smart type review here favours the ones you miss.',
			filter: id => isActing(byId[id])
		},
		followUps: (id, deep) => {
			const q = byId[id], v = QLview || {};
			if (!(deep ? isActing(q) : isPerson(q))) return [];
			const names = esc(q.winners.map(n => n.name).join(' & ')), films = q.winners.map(n => filmsOf(n)).join(' / ');
			const roles = q.winners.flatMap(n => n.role || []);
			const out = [];
			if ((deep ? v.askFilm : v.filmToo) && !v.film) out.push({ key: 'askFilm', label: 'the film', prompt: `Which film did <strong>${names}</strong> win for?`,
				placeholder: 'Type the film', check: val => checkFilm(q, val), answer: films });
			if (deep && v.askRole && roles.length) out.push({ key: 'askRole', label: 'the character', prompt: `And who did <strong>${names}</strong> play${v.askFilm || v.film ? ` in <i>${esc(films)}</i>` : ''}?`,
				placeholder: 'Type the character (last name is fine)', check: val => checkRole(q, val), answer: roles.join(' / ') });
			return out;
		},
		feedbackAnswer: (id, hide) => `<span class="answer">${esc(hide && hide.length ? byId[id].winners.map(n => n.name).join(' & ') : winnerText(byId[id]))}</span>`,
		setView: v => { QLview = v; },
		reviewGroups: { label: 'Categories', get groups() { return CATS.map(c => ({ key: c, label: CAT_NAME[c], color: CAT_COLOR[c] })); }, of: id => byId[id].cat },
		mcOptions: id => {
			const q = byId[id];
			const others = shuffle(q.noms.filter(n => !n.win)).slice(0, Math.max(0, 5 - q.winners.length));
			return shuffle([...q.winners, ...others]).map(n => ({ label: isPerson(q) ? n.name : filmsOf(n), ok: n.win, note: n.win ? '' : `${esc(isPerson(q) ? n.name : filmsOf(n))} was nominated but didn't win.` }));
		},
		checkTyped: (id, v) => { const q = byId[id]; return isPerson(q) ? checkPerson(q, v) : checkFilm(q, v); },
		placeholder: id => isPerson(byId[id]) ? 'Type the winner (last name is fine)' : 'Type the film',
		record, isLearned,
		getProgress: () => JSON.stringify(progress),
		setProgress: str => { progress = JSON.parse(str); saveProgress(); },
		renderItem: (id, revealed, hide, rev) => { S.qlRev = !!rev; S.qlHide = new Set(hide || []); S.queue = [id]; S.idx = 0; S.answered = revealed; $('#grid').style.display = 'none'; $('#stage').hidden = false; $('#grid-help').hidden = true; hideTip(); renderStage(); },
		renderHome: (levelOf, upNext, K) => {
			showGrid();
			const draw = () => drawGrid({
				fill: q => upNext.has(q.id) ? K.UP_NEXT_COLOR : (levelOf(q.id) ? K.LEVEL_COLORS[levelOf(q.id)] : 'var(--cell)'),
				tip: q => `<b>${qTitle(q)}</b><br>${upNext.has(q.id) ? 'Up next' : levelOf(q.id) ? (levelOf(q.id) >= K.MAX ? 'Mastered' : 'Level ' + levelOf(q.id)) : 'Not started'}`
			});
			currentRender = () => { draw(); $('#grid-help').innerHTML = 'Colored by Quick Learn level · pink = up next'; };
			currentRender();
		},
		setTabsVisible: v => { $('#main-tabs').hidden = !v; },
		settingsNote: 'Uses your Easy/Hard and photo-hint settings from the Play tab. Learning asks for the winner only; in reviews you can tick “Also guess the film”.'
	});
	function openQL(page) { show(page); QL.open(page); $('#sidebar').scrollTop = 0; }
	$('#open-stats').addEventListener('click', openStats);

	// ---------- init ----------
	show('setup');
	setRange(S.from, S.to); S.untouched = true; updateSetup();
	updateProgress();
	openQL('daily');
	window.__oscars = { S, Q, yearStory, storyHTML, checkYear, byId, checkPerson, checkFilm, checkRole, roleForms, nameForms, filmForms, PHOTOS };
})();
