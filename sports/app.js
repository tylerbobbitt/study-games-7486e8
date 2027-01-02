/* Sports Champions Trainer */
(function () {
	'use strict';
	const D = window.SPORTS;

	// ---------- data ----------
	const LEAGUES = ['nfl', 'mlb', 'nba'];
	const LG = {
		nfl: { name: 'Super Bowl', league: 'NFL', color: '#5b8def', venueWord: 'stadium' },
		mlb: { name: 'World Series', league: 'MLB', color: '#e2504c', venueWord: 'ballpark' },
		nba: { name: 'NBA Finals', league: 'NBA', color: '#f39c34', venueWord: 'arena' }
	};
	const ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
	const roman = n => ROMAN.reduce((s, [v, r]) => { while (n >= v) { s += r; n -= v; } return s; }, '');
	// "Lew Alcindor (Kareem Abdul-Jabbar)" → both names; "A|B" → co-MVPs
	const splitNames = s => s ? s.split('|').flatMap(x => { const m = x.match(/^(.*?)\s*\((.*)\)\s*$/); return m ? [m[1], m[2]] : [x]; }).map(x => x.trim()).filter(Boolean) : [];
	const showNames = s => s ? s.split('|').join(' & ') : '';

	const C = [];
	LEAGUES.forEach(lg => D[lg].forEach(([year, win, lose, score, mvp]) => C.push({ id: `${lg}-${year}`, kind: 'champ', lg, year, win, lose, score, mvp, mvps: splitNames(mvp) })));
	const V = [];
	LEAGUES.forEach(lg => D.teams[lg].forEach(([team, venue, city, cityAlt, venueAlt]) => V.push({ id: `venue-${lg}-${team.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, kind: 'venue', lg, team, venue, city, cityAlt, venueAlt })));
	const ALL = [...C, ...V];
	const byId = Object.fromEntries(ALL.map(q => [q.id, q]));
	const YEARS = C.map(q => q.year);
	const MIN_Y = Math.min(...YEARS), MAX_Y = Math.max(...YEARS);
	const isChamp = q => q.kind === 'champ';

	function eventName(q) {
		if (q.lg === 'nfl') return `Super Bowl ${q.year === 2016 ? '50' : roman(q.year - 1966)}`;
		if (q.lg === 'mlb') return `${q.year} World Series`;
		return `${q.year} ${q.year < 1950 ? 'BAA' : 'NBA'} Finals`;
	}
	const eventWhen = q => q.lg === 'nfl' ? `played Feb ${q.year} · ${q.year - 1} season` : q.lg === 'mlb' ? `October ${q.year}` : `${q.year - 1}–${String(q.year).slice(2)} season`;
	const qTitle = q => isChamp(q) ? eventName(q) : q.team;
	const answerText = q => isChamp(q) ? `${q.win} over ${q.lose} (${q.score})${q.mvp ? ` · MVP ${showNames(q.mvp)}` : ''}` : `${q.venue}, ${q.city}`;

	// ---------- progress ----------
	const PKEY = 'sportsTrainer.progress.v1';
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
	const TRANSLIT = { 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss', 'ł': 'l', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ı': 'i' };
	const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[øæœßłđðþı]/g, c => TRANSLIT[c]);
	const norm = s => plain(s).replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
	const ALL_FORMS = Typo.lazy(() => [...C, ...V].flatMap(q => [q.win, q.lose, q.team].filter(Boolean).flatMap(t => [...rawForms(t)])
		.concat(q.venue ? venueForms(q) : [], q.city ? cityForms(q) : [], (q.mvps || []).flatMap(nameForms))));
	function matchForms(forms, input) {
		const g = norm(input);
		if (!g) return { ok: false };
		return Typo.grade(forms, g, ALL_FORMS);
	}
	// a person: full name, last name(s), or first + last skipping middle names
	function nameForms(name) {
		const toks = name.split(/\s+/).filter(Boolean);
		const suffix = /^(jr|sr|ii|iii|iv)\.?,?$/i;
		const core = toks.filter(t => !suffix.test(t));
		const forms = new Set([norm(name), norm(core.join(' '))]);
		for (let k = 1; k < core.length; k++) { forms.add(norm(core.slice(k).join(' '))); if (k > 1) forms.add(norm(core[0] + ' ' + core.slice(k).join(' '))); }
		forms.delete('');
		return [...forms];
	}

	// ---------- teams: old names, today's names, nicknames ----------
	const FR = D.FRANCHISE;
	// the 1948 Baltimore Bullets folded; the later Baltimore Bullets are today's Wizards
	const franchise = (name, lg, year) => (name === 'Baltimore Bullets' && year < 1960) ? name + ' (1944–54)' : (FR[name + '|' + lg] || FR[name] || name);
	const ALIAS = {
		'Athletics': ['As', "A's", 'Oakland As'], 'Philadelphia 76ers': ['Sixers', 'Seventy Sixers'], 'Cleveland Cavaliers': ['Cavs'],
		'Minnesota Timberwolves': ['Wolves'], 'Los Angeles Dodgers': [], 'Washington Commanders': ['Washington'], 'LA Clippers': ['Los Angeles Clippers'],
		'San Francisco 49ers': ['Niners', 'Forty Niners'], 'Tampa Bay Buccaneers': ['Bucs'], 'Oklahoma City Thunder': ['OKC']
	};
	// every form of one name: the whole name and each run of its last words ("Red Sox", "Sox", "Trail Blazers", "Blazers")
	function rawForms(name) {
		const toks = name.split(/\s+/);
		const out = new Set([norm(name)]);
		for (let k = 1; k < toks.length; k++) out.add(norm(toks.slice(k).join(' ')));
		(ALIAS[name] || []).forEach(a => out.add(norm(a)));
		out.delete('');
		return out;
	}
	// teams seen in a league around a year (for telling "Sox" apart from "Sox")
	const teamYears = {};
	C.forEach(q => [q.win, q.lose].forEach(t => { (teamYears[q.lg] = teamYears[q.lg] || []).push([t, q.year]); }));
	V.forEach(q => (teamYears[q.lg] = teamYears[q.lg] || []).push([q.team, MAX_Y]));
	function teamForms(name, lg, year) {
		const fid = franchise(name, lg, year);
		// all names of this franchise (Oakland/LA/Las Vegas Raiders) are fine
		const names = new Set([name, fid]);
		Object.keys(FR).forEach(k => { if (FR[k] === fid) names.add(k.split('|')[0]); });
		const mine = new Set(); names.forEach(n => rawForms(n).forEach(f => mine.add(f)));
		const full = new Set([...names].map(norm));
		// drop short forms another franchise of that era also answers to
		const clash = new Set();
		(teamYears[lg] || []).forEach(([t, y]) => {
			if (Math.abs(y - year) > 15 || franchise(t, lg, y) === fid) return;
			rawForms(t).forEach(f => clash.add(f));
		});
		return [...mine].filter(f => full.has(f) || !clash.has(f));
	}
	const VGENERIC = /\b(stadium|field|park|arena|center|centre|ballpark|fieldhouse|forum|at|the|of)\b/gi;
	const venueForms = q => { const s = new Set(); [q.venue, ...q.venueAlt].forEach(v => { s.add(norm(v)); const g = norm(v.replace(VGENERIC, ' ')); if (g.length >= 3) s.add(g); }); s.delete(''); return [...s]; };
	const cityForms = q => { const s = new Set(); [q.city, q.city.split(',')[0], q.city.replace(/\s*\(.*\)/, ''), ...q.cityAlt].forEach(c => s.add(norm(c))); s.delete(''); return [...s]; };

	// ---------- the steps of a question (main answer, then any follow-ups) ----------
	const near = (q, list) => list.filter(x => x.lg === q.lg && x.id !== q.id).sort((a, b) => Math.abs(a.year - q.year) - Math.abs(b.year - q.year));
	function otherTeams(q, exclude, n) {
		const ex = new Set(exclude.map(t => franchise(t, q.lg, q.year)));
		const pool = [];
		near(q, C).slice(0, 30).forEach(o => [o.win, o.lose].forEach(t => { const f = franchise(t, q.lg, o.year); if (!ex.has(f)) { ex.add(f); pool.push(t); } }));
		return shuffle(pool).slice(0, n);
	}
	function otherOf(q, list, field, exclude, n) {
		const seen = new Set(exclude.map(norm)), out = [];
		shuffle(list.filter(x => x.lg === q.lg && x.id !== q.id)).forEach(x => { const v = x[field]; if (v && !seen.has(norm(v))) { seen.add(norm(v)); out.push(v); } });
		return out.slice(0, n);
	}
	const opts = (right, wrong, noteOf) => shuffle([{ label: right, ok: true, note: '' }, ...wrong.map(w => ({ label: w, ok: false, note: noteOf ? noteOf(w) : '' }))]);
	function mainStep(q, dirOverride) {
		if (isChamp(q)) return {
			key: 'win', tag: 'Winner', placeholder: 'Type the winning team (nickname is fine)',
			check: v => matchForms(teamForms(q.win, q.lg, q.year), v), answer: q.win,
			mc: () => opts(q.win, [q.lose, ...otherTeams(q, [q.win, q.lose], 2)], w => w === q.lose ? `${esc(q.lose)} lost that one.` : '')
		};
		const dir = dirOverride || 'team';
		if (dir === 'venue') return {
			key: 'team', tag: 'Team', placeholder: 'Type the team', answer: q.team,
			check: v => matchForms(teamForms(q.team, q.lg, MAX_Y), v),
			mc: () => opts(q.team, otherOf(q, V, 'team', [q.team], 3).filter(t => !V.some(o => o.team === t && o.venue === q.venue)))
		};
		return {
			key: 'venue', tag: LG[q.lg].venueWord, placeholder: `Type the ${LG[q.lg].venueWord}`, answer: q.venue,
			check: v => matchForms(venueForms(q), v),
			mc: () => opts(q.venue, otherOf(q, V, 'venue', [q.venue], 3))
		};
	}
	function followSteps(q, want) {
		const out = [];
		if (isChamp(q)) {
			if (want.askLoser && !want.showLoser) out.push({ key: 'askLoser', tag: 'Opponent', label: 'the opponent', prompt: `And who did the <strong>${esc(q.win)}</strong> beat?`, placeholder: 'Type the losing team',
				check: v => matchForms(teamForms(q.lose, q.lg, q.year), v), answer: q.lose,
				mc: () => opts(q.lose, otherTeams(q, [q.win, q.lose], 3)) });
			if (want.askMvp && q.mvps.length) out.push({ key: 'askMvp', tag: 'MVP', label: 'the MVP', prompt: `Who was the <strong>${q.lg === 'nfl' ? 'Super Bowl' : q.lg === 'mlb' ? 'World Series' : 'Finals'} MVP</strong>?`, placeholder: 'Type the MVP (last name is fine)',
				check: v => matchForms(q.mvps.flatMap(nameForms), v), answer: showNames(q.mvp),
				mc: () => opts(showNames(q.mvp), otherOf(q, C, 'mvp', [q.mvp], 3).map(showNames)) });
		} else if (want.askCity) out.push({ key: 'askCity', tag: 'City', label: 'the city', prompt: `Which city is that in?`, placeholder: 'Type the city',
			check: v => matchForms(cityForms(q), v), answer: q.city,
			mc: () => opts(q.city, otherOf(q, V, 'city', [q.city, ...q.cityAlt], 3)) });
		return out;
	}
	function promptFor(q, dir, showLoser) {
		if (isChamp(q)) return `Who won ${q.lg === 'nfl' ? '' : 'the '}<strong>${esc(eventName(q))}</strong>${q.lg === 'nfl' ? ` <span class="muted">(${q.year - 1} season)</span>` : ''}?${showLoser ? ` <span class="muted">They beat the ${esc(q.lose)}.</span>` : ''}`;
		return dir === 'venue' ? `Which ${LG[q.lg].league} team plays at <strong>${esc(q.venue)}</strong>?` : `Where do the <strong>${esc(q.team)}</strong> play home games?`;
	}

	// ---------- state ----------
	const S = {
		screen: 'setup', section: 'champs', lgs: new Set(LEAGUES), from: 1990, to: MAX_Y, incl: new Set(), excl: new Set(),
		count: '10', pool: 'all', order: 'shuffle', mode: 'learn', askLoser: false, askMvp: false, showLoser: false, askCity: false, venueDir: 'team',
		fullSet: [], queue: [], idx: 0, results: [], answered: false, isRedo: false, roundLabel: '', steps: [], step: 0, picks: [],
		statSel: null, qlHide: new Set()
	};
	let QLview = null;

	// ---------- the board (left side) ----------
	const board = $('#board'), tooltip = $('#map-tooltip');
	let currentRender = null;
	function showTip(ev, html) {
		const r = $('#mapcontainer').getBoundingClientRect();
		tooltip.hidden = false; tooltip.innerHTML = html;
		tooltip.style.left = Math.min(ev.clientX - r.left + 14, r.width - 260) + 'px'; tooltip.style.top = (ev.clientY - r.top + 14) + 'px';
	}
	const hideTip = () => { tooltip.hidden = true; };
	const shortTeam = t => { const toks = t.split(' '); return toks.length > 2 && /^(Red|White|Blue|Trail|Golden)$/.test(toks[toks.length - 2]) ? toks.slice(-2).join(' ') : toks[toks.length - 1]; };
	const lum = hex => { const m = /^#(..)(..)(..)$/.exec(hex || ''); if (!m) return 0; const [r, g, b] = m.slice(1).map(x => parseInt(x, 16)); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
	/* sections: which item kinds to draw ('champs', 'venues' or 'both'). cfg: fill(q), off(q), tip(q), click(q), sel(q) */
	function drawBoard(sections, cfg) {
		let html = '';
		const cell = (q, label, wide) => { const f = cfg.fill(q); return `<div class="bd-cell${wide ? ' wide' : ''}${cfg.off && cfg.off(q) ? ' off' : ''}${cfg.sel && cfg.sel(q) ? ' sel' : ''}${lum(f) > 0.6 ? ' dark' : ''}" data-id="${q.id}" style="background:${f}">${esc(label)}</div>`; };
		if (sections !== 'venues') LEAGUES.forEach(lg => {
			const items = C.filter(q => q.lg === lg);
			html += `<div class="bd-group"><div class="bd-title"><span class="lg-swatch" style="background:${LG[lg].color}"></span>${LG[lg].name} · ${items.length}</div><div class="bd-cells">${items.map(q => cell(q, lg === 'nfl' ? (q.year === 2016 ? '50' : roman(q.year - 1966)) : "'" + String(q.year).slice(2), false)).join('')}</div></div>`;
		});
		if (sections !== 'champs') LEAGUES.forEach(lg => {
			const items = V.filter(q => q.lg === lg);
			html += `<div class="bd-group"><div class="bd-title"><span class="lg-swatch" style="background:${LG[lg].color}"></span>${LG[lg].league} ${LG[lg].venueWord}s · ${items.length}</div><div class="bd-cells">${items.map(q => cell(q, shortTeam(q.team), true)).join('')}</div></div>`;
		});
		board.innerHTML = html;
		board.onmousemove = ev => { const c = ev.target.closest('.bd-cell'); if (c && cfg.tip) showTip(ev, cfg.tip(byId[c.dataset.id])); else hideTip(); };
		board.onmouseleave = hideTip;
		board.onclick = ev => { const c = ev.target.closest('.bd-cell'); if (c && cfg.click) cfg.click(byId[c.dataset.id]); };
	}
	const inSection = q => S.section === 'champs' ? isChamp(q) : !isChamp(q);
	const baseChosen = q => S.lgs.has(q.lg) && inSection(q) && (!isChamp(q) || (q.year >= S.from && q.year <= S.to));
	const isChosen = q => inSection(q) && (S.incl.has(q.id) || (!S.excl.has(q.id) && baseChosen(q)));
	function renderSetupBoard() {
		currentRender = renderSetupBoard;
		drawBoard(S.section, {
			fill: q => isChosen(q) ? (isLearned(q.id) ? '#2f9e62' : LG[q.lg].color) : 'var(--cell)',
			off: q => !isChosen(q),
			tip: q => `<b>${esc(qTitle(q))}</b><br>${isChosen(q) ? 'In this round' : 'Not in this round'}${isLearned(q.id) ? ' · <span class="good">learned</span>' : ''}<br><span class="muted">click to ${isChosen(q) ? 'take it out' : 'add it'}</span>`,
			click: q => {
				if (isChosen(q)) { S.incl.delete(q.id); if (baseChosen(q)) S.excl.add(q.id); }
				else { S.excl.delete(q.id); if (!baseChosen(q)) S.incl.add(q.id); }
				renderSetupBoard(); updateSetup();
			}
		});
		$('#grid-help').innerHTML = '<span class="key" style="background:#2f9e62"></span> learned · click squares to add or remove';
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
	const lgBox = $('#lg-checks');
	LEAGUES.forEach(lg => {
		const l = document.createElement('label'); l.className = 'check-row lg-check';
		l.innerHTML = `<input type="checkbox" value="${lg}" checked /> <span class="lg-swatch" style="background:${LG[lg].color}"></span><span class="lg-name"></span>`;
		l.querySelector('input').addEventListener('change', e => { e.target.checked ? S.lgs.add(lg) : S.lgs.delete(lg); S.incl.clear(); S.excl.clear(); renderSetupBoard(); updateSetup(); });
		lgBox.appendChild(l);
	});
	const lgLabels = () => lgBox.querySelectorAll('.lg-check').forEach((l, i) => { const lg = LEAGUES[i]; l.querySelector('.lg-name').innerHTML = S.section === 'champs' ? `${LG[lg].name} <span class="muted">(${LG[lg].league})</span>` : `${LG[lg].league} <span class="muted">${LG[lg].venueWord}s</span>`; });
	['year-from', 'year-to'].forEach(id => { const el = $('#' + id); el.min = MIN_Y; el.max = MAX_Y; });
	function setRange(a, b) {
		a = Math.max(MIN_Y, Math.min(MAX_Y, a | 0)); b = Math.max(MIN_Y, Math.min(MAX_Y, b | 0));
		if (a > b) [a, b] = [b, a];
		if (a !== S.from || b !== S.to) { S.incl.clear(); S.excl.clear(); }
		S.from = a; S.to = b;
		$('#year-from').value = a; $('#year-to').value = b;
		document.querySelectorAll('#era-chips .chip').forEach(c => c.classList.toggle('active', +c.dataset.a === a && +c.dataset.b === b));
		if (S.screen === 'setup') renderSetupBoard();
		updateSetup();
	}
	$('#year-from').addEventListener('change', e => setRange(+e.target.value, S.to));
	$('#year-to').addEventListener('change', e => setRange(S.from, +e.target.value));
	[['All years', MIN_Y, MAX_Y], ['Before 1950', MIN_Y, 1949], ['1950s–60s', 1950, 1969], ['1970s–80s', 1970, 1989], ['1990s', 1990, 1999], ['2000s', 2000, 2009], ['2010s', 2010, 2019], ['2020s', 2020, MAX_Y], ['Since 1990', 1990, MAX_Y]].forEach(([label, a, b]) => {
		const c = document.createElement('button'); c.className = 'chip'; c.textContent = label; c.dataset.a = a; c.dataset.b = b;
		c.addEventListener('click', () => setRange(a, b));
		$('#era-chips').appendChild(c);
	});
	bindSeg('count', v => { S.count = v; updateSetup(); });
	bindSeg('pool', v => { S.pool = v; updateSetup(); });
	bindSeg('order', v => { S.order = v; });
	bindSeg('play-mode', v => { S.mode = v; });
	bindSeg('venue-dir', v => { S.venueDir = v; });
	[['ask-loser', 'askLoser'], ['ask-mvp', 'askMvp'], ['show-loser', 'showLoser'], ['ask-city', 'askCity']].forEach(([el, k]) => $('#' + el).addEventListener('change', e => { S[k] = e.target.checked; }));

	const selectionPool = () => ALL.filter(q => isChosen(q) && (S.pool === 'all' || (S.pool === 'learned' ? isLearned(q.id) : !isLearned(q.id))));
	function buildSet() {
		if (!S.lgs.size && !S.incl.size) return { ids: [], msg: 'Pick at least one league.' };
		const pool = selectionPool();
		if (!pool.length) return { ids: [], msg: S.pool === 'learned' ? 'Nothing learned here yet: get some right in Test mode first.' : S.pool === 'unlearned' ? 'You have learned everything here!' : 'Nothing in this selection.' };
		const n = S.count === 'all' ? pool.length : Math.min(+S.count, pool.length);
		const ids = shuffle(pool.map(q => q.id)).slice(0, n);
		const what = S.section === 'champs' ? `champions from ${S.from === S.to ? S.from : `${S.from}–${S.to}`}` : 'teams';
		const tw = [S.incl.size ? `+${S.incl.size} added` : '', S.excl.size ? `−${S.excl.size} removed` : ''].filter(Boolean).join(', ');
		return { ids, label: `${S.section === 'champs' ? 'Champions' : 'Stadiums'} · ${n}`, msg: `${n} of ${pool.length} ${what}${tw ? ` (${tw} on the board)` : ''}.` };
	}
	$('#clear-clicks').addEventListener('click', () => { S.incl.clear(); S.excl.clear(); renderSetupBoard(); updateSetup(); });
	function updateSetup() {
		const r = buildSet();
		$('#setup-summary').textContent = r.msg;
		$('#start-btn').disabled = !r.ids.length;
		$('#clear-clicks').hidden = !(S.incl.size || S.excl.size);
	}
	function updateProgress() {
		const n = ALL.filter(q => isLearned(q.id)).length;
		$('#progress-fill').style.width = (100 * n / ALL.length) + '%';
		$('#progress-text').textContent = `${n} / ${ALL.length} learned`;
	}
	$('#progress-reset').addEventListener('click', async () => {
		if (!(await askUser('Reset all your Sports Champions progress? This cannot be undone.'))) return;
		progress = {}; saveProgress(); updateProgress(); renderSetupBoard(); updateSetup();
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
		const tab = screen === 'setup' ? S.section : screen;
		document.querySelectorAll('#main-tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.view === tab));
		board.hidden = screen === 'play';
		$('#stage').hidden = screen !== 'play';
		$('#grid-help').hidden = screen === 'play';
		hideTip();
	}
	function setSection(sec) {
		if (sec !== S.section) { S.section = sec; S.incl.clear(); S.excl.clear(); }
		document.querySelectorAll('.section-panel').forEach(p => { p.hidden = p.dataset.section !== sec; });
		$('#how-title').textContent = sec === 'champs' ? '3 · How to play' : '2 · How to play';
		lgLabels();
	}
	window.addEventListener('resize', () => { if (currentRender) currentRender(); });

	// ---------- game ----------
	$('#start-btn').addEventListener('click', () => {
		const r = buildSet(); if (!r.ids.length) return;
		S.fullSet = r.ids; S.roundLabel = r.label;
		startRound(r.ids, false);
	});
	const orderKey = q => isChamp(q) ? LEAGUES.indexOf(q.lg) * 10000 + q.year : LEAGUES.indexOf(q.lg) * 10000;
	const orderIds = ids => S.order === 'chrono' ? ids.slice().sort((a, b) => orderKey(byId[a]) - orderKey(byId[b]) || byId[a].id.localeCompare(byId[b].id)) : shuffle(ids);

	function startRound(ids, isRedo) {
		S.queue = orderIds(ids); S.idx = 0; S.results = []; S.isRedo = isRedo;
		$('#play-label').textContent = `${S.roundLabel}${isRedo ? ' · Redo' : ''} · ${S.mode === 'learn' ? 'Learn' : 'Test'}`;
		$('#learn-ui').hidden = S.mode !== 'learn';
		$('#test-ui').hidden = S.mode !== 'test';
		show('play');
		nextQuestion();
	}
	const cur = () => byId[S.queue[S.idx]];

	function nextQuestion() {
		S.answered = false; S.step = 0; S.picks = []; S.turn = (S.turn || 0) + 1;
		const q = cur();
		S.steps = [mainStep(q, S.venueDir), ...followSteps(q, S)];
		$('#play-progress').textContent = `Question ${S.idx + 1} of ${S.queue.length}`;
		$('#play-score').textContent = `${S.results.filter(r => r.correct === true).length} correct`;
		$('#qbar-fill').style.width = (100 * S.idx / S.queue.length) + '%';
		$('#play-prompt').innerHTML = promptFor(q, S.venueDir, S.showLoser) + (S.steps.length > 1 ? ` <span class="muted">Then: ${S.steps.slice(1).map(s => s.label).join(', ')}.</span>` : '');
		const fb = $('#play-feedback'); fb.className = 'feedback'; fb.innerHTML = '';
		$('#next-btn').hidden = true;
		if (S.mode === 'learn') { renderOptions(); $('#key-hint').textContent = 'Keys: number keys to answer, Enter for next.'; }
		else {
			const box = $('#test-inputs'); box.innerHTML = '';
			S.steps.forEach((st, i) => {
				const row = document.createElement('div'); row.className = 'input-row';
				row.innerHTML = `${S.steps.length > 1 ? `<span class="step-tag">${esc(st.tag)}</span>` : ''}<input type="text" autocomplete="off" spellcheck="false" placeholder="${esc(st.placeholder)}" />`;
				const inp = row.querySelector('input');
				inp.addEventListener('keydown', e => {
					if (e.key !== 'Enter') return;
					e.preventDefault(); e.stopPropagation();
					const all = [...box.querySelectorAll('input')], empty = all.find(x => !x.value.trim());
					if (empty) empty.focus(); else answerTyped(false);
				});
				box.appendChild(row);
			});
			$('#test-submit').disabled = false; $('#test-giveup').disabled = false;
			setTimeout(() => box.querySelector('input').focus(), 0);
			$('#key-hint').textContent = 'Enter to guess, Enter again for next. Nicknames ("Bears"), old or new team names, and last names are fine.';
		}
		renderStage();
	}

	function renderOptions() {
		const st = S.steps[S.step], box = $('#mc-options'); box.innerHTML = '';
		$('#mc-step-label').textContent = S.steps.length > 1 ? `Step ${S.step + 1} of ${S.steps.length} · ${st.tag}` : '';
		st.mc().forEach((o, i) => {
			const b = document.createElement('button');
			b.className = 'mc-option'; b.dataset.ok = o.ok ? '1' : '';
			b.innerHTML = `<span class="num">${i + 1}</span>${esc(o.label)}`;
			b.addEventListener('click', () => answerMC(b, o));
			box.appendChild(b);
		});
	}
	function answerMC(btn, o) {
		if (S.answered) return;
		const buttons = [...document.querySelectorAll('.mc-option')];
		if (buttons.some(b => b.disabled)) return;
		buttons.forEach(b => { b.disabled = true; if (b.dataset.ok) b.classList.add('correct'); });
		if (!o.ok) btn.classList.add('wrong');
		S.picks.push({ tag: S.steps[S.step].tag, label: o.label, ok: o.ok, answer: S.steps[S.step].answer });
		if (S.step < S.steps.length - 1) { const turn = S.turn; setTimeout(() => { if (S.turn !== turn) return; S.step++; renderOptions(); }, o.ok ? 450 : 1100); return; }
		const ok = S.picks.every(p => p.ok);
		const notes = S.picks.filter(p => !p.ok).map(p => `${S.steps.length > 1 ? esc(p.tag) + ': ' : ''}you picked ${esc(p.label)}.`);
		finishAnswer(cur(), ok, S.picks.map(p => p.label).join(' · '), notes.join('<br>'));
	}
	function answerTyped(giveUp) {
		if (S.answered) return;
		const inputs = [...$('#test-inputs').querySelectorAll('input')];
		const vals = inputs.map(x => x.value.trim());
		if (!giveUp) { const e = inputs.find(x => !x.value.trim()); if (e) { e.focus(); return; } }
		const res = S.steps.map((st, i) => giveUp ? { ok: false } : st.check(vals[i]));
		inputs.forEach((x, i) => { x.disabled = true; x.className = Typo.fb(res[i].ok); });
		$('#test-submit').disabled = true; $('#test-giveup').disabled = true;
		const notes = giveUp ? [] : S.steps.map((st, i) => res[i].ok === true ? '' : res[i].ok === 'near' ? (S.steps.length > 1 ? esc(st.tag) + ': ' : '') + Typo.note(vals[i]) : `${S.steps.length > 1 ? esc(st.tag) + ': ' : ''}${res[i].close ? `so close, check the spelling (“${esc(vals[i])}”)` : `you typed “${esc(vals[i])}”`}.`).filter(Boolean);
		finishAnswer(cur(), Typo.all(res.map(r => r.ok)), giveUp ? '' : vals.join(' · '), notes.join('<br>'));
	}
	$('#test-submit').addEventListener('click', () => answerTyped(false));
	$('#test-giveup').addEventListener('click', () => answerTyped(true));

	function finishAnswer(q, correct, given, note) {
		S.answered = true;
		S.results.push({ id: q.id, correct, given });
		record(q.id, S.mode, correct);
		const fb = $('#play-feedback');
		fb.className = 'feedback ' + (Typo.fb(correct));
		const ans = esc(S.steps.map(s => s.answer).join(' · '));
		fb.innerHTML = (correct === 'near' ? `≈ Almost — it's <span class="answer">${ans}</span>` : correct ? `✓ Correct: <span class="answer">${ans}</span>` : `✗ It was <span class="answer">${ans}</span>`) + (note ? `<span class="note">${note}</span>` : '');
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

	// ---------- the stage (left side during play and Quick Learn) ----------
	function renderStage() {
		currentRender = null;
		const q = cur(), revealed = S.answered;
		const hide = (QLview && S.qlHide) || new Set();
		let body;
		if (isChamp(q)) {
			const showLose = revealed ? !hide.has('askLoser') : (QLview ? !!QLview.showLoser : S.showLoser);
			body = `<div class="stage-cer">${LG[q.lg].league} · ${esc(eventWhen(q))}</div>
				<div class="stage-cat">${esc(eventName(q))}</div>
				<div class="scoreboard">
					<div><div class="sb-team win">${revealed ? esc(q.win) : '?'}</div><div class="sb-sub">champion</div></div>
					<div class="sb-score">${revealed && showLose ? esc(q.score) : '–'}</div>
					<div><div class="sb-team lose">${showLose ? esc(q.lose) : '?'}</div><div class="sb-sub">runner-up</div></div>
				</div>
				${revealed && q.mvp && !hide.has('askMvp') ? `<div class="stage-mvp">MVP · <b>${esc(showNames(q.mvp))}</b></div>` : ''}
				${revealed && franchise(q.win, q.lg, q.year) !== q.win ? `<div class="stage-note">Today: ${esc(franchise(q.win, q.lg, q.year))}</div>` : ''}`;
		} else {
			const dir = QLview ? 'team' : S.venueDir;
			body = `<div class="stage-cer">${LG[q.lg].league} · home ${LG[q.lg].venueWord}</div>
				<div class="stage-cat">${dir === 'venue' && !revealed ? '?' : esc(q.team)}</div>
				${dir === 'venue' || revealed ? `<div class="stage-film">${esc(q.venue)}</div>` : '<div class="stage-mystery">?</div>'}
				${revealed && !hide.has('askCity') ? `<div class="stage-note">${esc(q.city)}</div>` : ''}`;
		}
		$('#stage').innerHTML = `<div class="stage-inner">${body}</div>`;
	}

	// ---------- summary ----------
	function showSummary() {
		const right = S.results.filter(r => r.correct === true), wrong = S.results.filter(r => !r.correct);
		$('#summary-title').textContent = S.isRedo ? 'Redo complete' : 'Round complete';
		$('#summary-score').innerHTML = `${right.length} / ${Typo.counted(S.results)}<small>${wrong.length ? `${wrong.length} to go` : (!right.length ? '' : S.isRedo ? 'all fixed! 🎉' : 'perfect! 🎉')}${Typo.tail(S.results)}</small>`;
		$('#redo-btn').hidden = !wrong.length;
		$('#redo-btn').textContent = `Redo the ${wrong.length} I missed`;
		$('#replay-btn').className = wrong.length ? 'btn-secondary' : 'btn-primary';
		const list = $('#summary-list'); list.innerHTML = '';
		const row = r => {
			const q = byId[r.id];
			const li = document.createElement('li'); li.className = Typo.cls(r.correct);
			const yours = r.correct !== true ? `<span class="yours">${r.given ? 'You said: ' + esc(r.given) : 'Skipped'}</span>` : '';
			li.innerHTML = `<span>${esc(qTitle(q))}${yours}</span><span class="res">${Typo.sym(r.correct)} ${esc(answerText(q))}</span>`;
			return li;
		};
		const section = t => { const li = document.createElement('li'); li.className = 'section'; li.textContent = t; return li; };
		const by = (a, b) => orderKey(byId[a.id]) - orderKey(byId[b.id]);
		if (wrong.length) { list.appendChild(section('Missed')); wrong.sort(by).forEach(r => list.appendChild(row(r))); }
		const near = S.results.filter(r => r.correct === 'near');
		if (near.length) { list.appendChild(section('One-letter typos (not counted)')); near.sort(by).forEach(r => list.appendChild(row(r))); }
		if (right.length) { list.appendChild(section('Got right')); right.sort(by).forEach(r => list.appendChild(row(r))); }
		$('#qbar-fill').style.width = '100%';
		show('summary');
		const got = new Map(S.results.map(r => [r.id, r.correct]));
		board.hidden = false; $('#stage').hidden = true;
		currentRender = null;
		drawBoard(S.section, { fill: q => got.has(q.id) ? (Typo.color(got.get(q.id))) : 'var(--cell)', off: q => !got.has(q.id), tip: q => `<b>${esc(qTitle(q))}</b><br>${esc(answerText(q))}` });
		$('#grid-help').hidden = false;
		$('#grid-help').innerHTML = '<span class="key" style="background:#3ddc84"></span> right <span class="key" style="background:#ff6b6b"></span> missed' + (near.length ? ' <span class="key" style="background:#ffd166"></span> typo' : '');
	}
	$('#redo-btn').addEventListener('click', () => { const m = S.results.filter(r => !r.correct).map(r => r.id); if (m.length) startRound(m, true); });
	$('#replay-btn').addEventListener('click', () => startRound(S.fullSet, false));
	$('#exit-btn').addEventListener('click', exitToSetup);
	function exitToSetup() { show('setup'); setSection(S.section); updateProgress(); updateSetup(); renderSetupBoard(); }

	// ---------- my progress ----------
	const fmtDate = t => t ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
	const practiced = id => { const p = progress[id]; return p && (p.learnN || p.testN); };
	function renderStatsBoard() {
		currentRender = renderStatsBoard;
		drawBoard('both', {
			fill: q => isLearned(q.id) ? '#3ddc84' : practiced(q.id) ? '#ffc46b' : 'var(--cell)',
			sel: q => q.id === S.statSel,
			tip: q => { const p = progress[q.id] || {}; return `<b>${esc(qTitle(q))}</b><br>${esc(answerText(q))}<br>Learn ${p.learnN || 0}× · Test ${p.testN || 0}×`; },
			click: q => selectStat(q.id)
		});
		$('#grid-help').innerHTML = '<span class="key" style="background:#3ddc84"></span> learned <span class="key" style="background:#ffc46b"></span> practiced';
	}
	function renderStatsList() {
		const box = $('#stats-list'); box.innerHTML = '';
		const nL = ALL.filter(q => isLearned(q.id)).length, nP = ALL.filter(q => practiced(q.id)).length;
		$('#stats-overall').textContent = `${nL} / ${ALL.length} learned · ${nP} practiced at least once`;
		const groups = [...LEAGUES.map(lg => [LG[lg].name, C.filter(q => q.lg === lg).reverse()]), ...LEAGUES.map(lg => [`${LG[lg].league} ${LG[lg].venueWord}s`, V.filter(q => q.lg === lg)])];
		groups.forEach(([title, items]) => {
			const sec = document.createElement('section'); sec.className = 'panel stat-group';
			sec.innerHTML = `<h2 class="stat-head"><span>${esc(title)}</span><span class="muted">${items.filter(q => isLearned(q.id)).length} / ${items.length} learned</span></h2>`;
			items.filter(q => practiced(q.id) || q.id === S.statSel).forEach(q => {
				const p = progress[q.id] || {};
				const row = document.createElement('div');
				row.className = 'stat-row' + (S.statSel === q.id ? ' selected' : ''); row.dataset.id = q.id;
				const L = p.learnN ? `<b>Learn</b> ${p.learnN}× · ${p.learnRight || 0} right · last ${fmtDate(p.lastLearn)}` : '<b>Learn</b> not yet';
				const T = p.testN ? `<b>Test</b> ${p.testN}× · ${p.testRight || 0} right · last ${fmtDate(p.lastTest)}` : '<b>Test</b> not yet';
				row.innerHTML = `<div class="stat-top"><span class="stat-name">${esc(qTitle(q))}</span>${isLearned(q.id) ? '<span class="badge">✓ learned</span>' : ''}<span class="stat-cap">${esc(answerText(q))}</span></div>
					<div class="stat-meta">${L}</div><div class="stat-meta">${T}</div>`;
				row.addEventListener('click', () => selectStat(q.id));
				sec.appendChild(row);
			});
			if (!items.some(q => practiced(q.id))) sec.insertAdjacentHTML('beforeend', '<p class="hint" style="margin:0">Nothing practiced yet.</p>');
			box.appendChild(sec);
		});
	}
	function selectStat(id) {
		S.statSel = id;
		renderStatsList(); renderStatsBoard();
		const row = document.querySelector(`.stat-row[data-id="${id}"]`);
		if (row) { row.scrollIntoView({ behavior: 'smooth', block: 'center' }); row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash'); }
	}
	function openStats() { show('stats'); renderStatsList(); renderStatsBoard(); $('#sidebar').scrollTop = 0; }
	document.querySelectorAll('#main-tabs .tab').forEach(t => t.addEventListener('click', () => {
		const v = t.dataset.view;
		if (v === 'stats') openStats(); else if (v === 'ql' || v === 'daily') openQL(v); else { setSection(v); exitToSetup(); }
	}));
	$('#open-stats').addEventListener('click', openStats);

	// ---------- quick learn ----------
	const DIR = { key: 'dir', label: 'Direction', choices: [['new', 'Newest first'], ['old', 'Oldest first']] };
	const LGOPT = { key: 'lg', label: 'League', choices: LEAGUES.map(lg => [lg, `${LG[lg].name} (${LG[lg].league})`]) };
	const byYear = (dir, list) => list.slice().sort((a, b) => (dir === 'old' ? a.year - b.year : b.year - a.year) || LEAGUES.indexOf(a.lg) - LEAGUES.indexOf(b.lg)).map(q => q.id);
	const QL = window.QuickLearn({
		daily: { noun: 'card' },
		root: $('#step-ql'),
		storageKey: 'sportsTrainer.quicklearn.v1',
		allIds: ALL.map(q => q.id),
		exists: id => !!byId[id],
		paths: [
			{ id: 'league', label: 'One league', note: 'One championship, year after year.', options: [LGOPT, DIR] },
			{ id: 'all', label: 'All three', note: 'Super Bowl, World Series and NBA Finals, year by year.', options: [DIR] },
			{ id: 'venues', label: 'Stadiums', note: 'Each team’s home ground, A to Z.', options: [LGOPT] }
		],
		defaultPath: { id: 'league', opts: { lg: 'nfl', dir: 'new' } },
		pathOrder: p => p.id === 'venues' ? V.filter(q => q.lg === p.opts.lg).map(q => q.id)
			: byYear(p.opts.dir, p.id === 'league' ? C.filter(q => q.lg === p.opts.lg) : C),
		title: id => qTitle(byId[id]),
		answerText: id => answerText(byId[id]),
		studyHTML: id => {
			const q = byId[id];
			if (isChamp(q)) return `<div class="ql-study-q">${esc(eventName(q))}</div><div class="ql-study-a">${esc(q.win)}</div>
				<div class="ql-study-sub">beat the ${esc(q.lose)} · ${esc(q.score)}${q.mvp ? `<br>MVP: <b>${esc(showNames(q.mvp))}</b>` : ''}</div>
				<div class="ql-study-extra">${LG[q.lg].league} · ${esc(eventWhen(q))}${franchise(q.win, q.lg, q.year) !== q.win ? ` · today the ${esc(franchise(q.win, q.lg, q.year))}` : ''}</div>`;
			return `<div class="ql-study-q">${esc(q.team)}</div><div class="ql-study-a">${esc(q.venue)}</div><div class="ql-study-sub">${esc(q.city)}</div>`;
		},
		promptHTML: id => promptFor(byId[id], 'team', !!(QLview && QLview.showLoser)),
		reviewToggles: [
			{ key: 'showLoser', label: 'Show the losing team', note: '(champions)', def: false },
			{ key: 'askLoser', label: 'Then name the team they beat', def: true, deep: true },
			{ key: 'askMvp', label: 'Then name the MVP', def: true, deep: true },
			{ key: 'askCity', label: 'Then name the city', note: '(stadiums)', def: true, deep: true }
		],
		deep: {
			title: 'Full answers · opponent, MVP, city', short: 'Full', noun: 'items',
			desc: 'Get the champion right and you go on to type who they beat and the MVP; get a stadium right and you go on to its city. The bonus answers don\'t change levels, but Smart type review here favours the ones you miss.',
			filter: () => true
		},
		followUps: id => followSteps(byId[id], QLview || {}).map(s => ({ key: s.key, label: s.label, prompt: s.prompt, placeholder: s.placeholder, check: s.check, answer: s.answer })),
		feedbackAnswer: (id, hide) => { const q = byId[id]; return `<span class="answer">${esc(hide && hide.length ? (isChamp(q) ? q.win : q.venue) : answerText(q))}</span>`; },
		setView: v => { QLview = v; },
		reviewGroups: { label: 'Leagues', groups: [...LEAGUES.map(lg => ({ key: lg, label: LG[lg].name, color: LG[lg].color })), { key: 'venues', label: 'Stadiums', color: '#9fb0cc' }], of: id => isChamp(byId[id]) ? byId[id].lg : 'venues' },
		mcOptions: id => mainStep(byId[id], 'team').mc(),
		checkTyped: (id, v) => mainStep(byId[id], 'team').check(v),
		placeholder: id => mainStep(byId[id], 'team').placeholder,
		record, isLearned,
		getProgress: () => JSON.stringify(progress),
		setProgress: str => { progress = JSON.parse(str); saveProgress(); },
		renderItem: (id, revealed, hide) => { S.qlHide = new Set(hide || []); S.queue = [id]; S.idx = 0; S.answered = revealed; board.hidden = true; $('#stage').hidden = false; $('#grid-help').hidden = true; hideTip(); renderStage(); },
		renderHome: (levelOf, upNext, K) => {
			board.hidden = false; $('#stage').hidden = true; $('#grid-help').hidden = false;
			currentRender = () => {
				drawBoard('both', {
					fill: q => upNext.has(q.id) ? K.UP_NEXT_COLOR : (levelOf(q.id) ? K.LEVEL_COLORS[levelOf(q.id)] : 'var(--cell)'),
					tip: q => `<b>${esc(qTitle(q))}</b><br>${upNext.has(q.id) ? 'Up next' : levelOf(q.id) ? (levelOf(q.id) >= K.MAX ? 'Mastered' : 'Level ' + levelOf(q.id)) : 'Not started'}`
				});
				$('#grid-help').innerHTML = 'Colored by Quick Learn level · pink = up next';
			};
			currentRender();
		},
		setTabsVisible: v => { $('#main-tabs').hidden = !v; },
		settingsNote: 'Quick Learn asks for the champion (or the stadium); the Full answers section adds the opponent, MVP and city.'
	});
	function openQL(page) { show(page); QL.open(page); $('#sidebar').scrollTop = 0; }

	// ---------- init ----------
	show('setup');
	setSection('champs');
	setRange(S.from, S.to);
	updateProgress();
	window.__sports = { S, C, V, byId, teamForms, venueForms, cityForms, nameForms, matchForms, franchise };
	openQL('daily');
})();
