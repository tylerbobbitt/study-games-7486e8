/* National Parks Trainer (adapted from the World Capitals Trainer engine) */
(function () {
	'use strict';

	// ---------- data ----------
	const STATES = window.STATE_SHAPES.map(s => ({ ...s, feature: { type: 'Feature', id: s.id, properties: {}, geometry: { type: 'MultiPolygon', coordinates: s.geom } } }));
	const stateById = Object.fromEntries(STATES.map(s => [s.id, s]));
	const STATE_NAMES = window.STATE_NAMES;
	const ALL = window.PARK_DATA.map(p => ({ ...p, ll: [p.lon, p.lat] }));
	const byId = Object.fromEntries(ALL.map(p => [p.id, p]));
	const PLAYABLE = ALL.slice().sort((a, b) => a.name.localeCompare(b.name));
	const GROUPS = ['East', 'Rockies & Plains', 'Southwest', 'Pacific & Hawaii', 'Alaska'];
	const US_FC = { type: 'FeatureCollection', features: STATES.map(s => s.feature) };
	const usProj = (w, h) => d3.geoAlbersUsa().fitExtent([[10, 10], [w - 10, h - 10]], US_FC);
	const stateList = p => p.states.map(s => STATE_NAMES[s]).join(', ');
	const factLine = p => `${esc(stateList(p))} · established ${p.year} · ${esc(p.known)}`;

	// ---------- progress (localStorage) ----------
	const PKEY = 'parksTrainer.progress.v1';
	let progress = {};
	try { progress = JSON.parse(localStorage.getItem(PKEY)) || {}; } catch (e) { progress = {}; }
	const saveProgress = () => localStorage.setItem(PKEY, JSON.stringify(progress));
	const isLearned = id => !!(progress[id] && progress[id].learned);
	function record(id, mode, correct) {
		if (correct === 'near') return;   // a one-letter typo doesn't count either way
		const p = progress[id] || (progress[id] = { seen: 0, right: 0, testRight: 0, testWrong: 0, learned: false,
			learnN: 0, learnRight: 0, testN: 0, lastLearn: null, lastTest: null });
		const now = Date.now();
		p.seen++; if (correct) p.right++;
		if (mode === 'test') {
			p.testN++; p.lastTest = now;
			if (correct) { p.testRight++; p.learned = true; } else { p.testWrong++; p.learned = false; }
		} else {
			p.learnN++; p.lastLearn = now;
			if (correct) p.learnRight++;
		}
		p.last = now;
		saveProgress();
		if (window.QuickLearnNote) window.QuickLearnNote(id, mode, correct);
	}

	// ---------- helpers ----------
	const $ = s => document.querySelector(s);
	const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
	const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
	const norm = s => plain(s).replace(/&/g, 'and').replace(/\bsaint\b/g, 'st').replace(/\bmt\b/g, 'mount').replace(/[^a-z0-9]/g, '');
	// typed park names: "National Park", "and Preserve", "the", accents, spaces and symbols don't matter
	const normPark = s => norm(String(s).replace(/^\s*the\s+/i, '').replace(/\bnational\s+parks?\b.*$/i, '').replace(/\b(np|n\.p\.)\s*$/i, '').replace(/\band\s+preserve\b/i, ''));
	const PARK_FORMS = Typo.lazy(() => ALL.flatMap(p => [p.name, ...p.alts].map(normPark)));
	const STATE_FORMS = Typo.lazy(() => Object.values(STATE_NAMES).map(norm));
	function checkPark(p, input) {
		const g = normPark(input);
		if (!g) return { ok: false };
		const opts = [p.name, ...p.alts].map(normPark);
		const r = Typo.grade(opts, g, PARK_FORMS);
		// the typo can be in "National Park" itself
		return r.ok || PARK_FORMS().has(g) ? r : [Typo.grade([p.name, ...p.alts].map(n => norm(n) + 'nationalpark'), norm(input)), r].find((x, i) => i || x.ok);
	}
	// typed state: any of the park's states, by name or postal code
	function checkState(p, input) {
		const g = norm(String(input).replace(/^\s*the\s+/i, ''));
		if (!g) return { ok: false };
		const opts = p.states.flatMap(s => [STATE_NAMES[s], s, s === 'VI' ? 'Virgin Islands' : s === 'AS' ? 'Samoa' : s]).map(norm);
		return Typo.grade(opts, g, STATE_FORMS);
	}
	const KM = 6371;
	const kmBetween = (a, b) => d3.geoDistance(a, b) * KM;
	// Alaska is drawn smaller in its inset, so its pins get more room
	const pinTolerance = p => p.states[0] === 'AK' ? 300 : p.states[0] === 'HI' ? 60 : 150;
	const fmtMi = km => { const mi = km * 0.621371; return mi < 10 ? mi.toFixed(1) + ' mi' : Math.round(mi).toLocaleString() + ' mi'; };

	// ---------- state ----------
	const S = { screen: 'setup', group: 'all', count: 10, pool: 'all', ask: 'pin', mode: 'learn',
		fullSet: [], queue: [], idx: 0, results: [], answered: false, isRedo: false, roundLabel: '', pin: null, picked: null };

	// ---------- map ----------
	const svg = d3.select('#map');
	const tooltip = $('#map-tooltip');
	let zoom = null, mapG = null, currentRender = null, proj = null, path = null;
	function mapSize() { const r = $('#mapcontainer').getBoundingClientRect(); return [Math.max(r.width, 200), Math.max(r.height, 200)]; }
	function setupZoom(minK, maxK, onZoom) {
		zoom = d3.zoom().scaleExtent([minK, maxK]).on('zoom', ev => { mapG.attr('transform', ev.transform); onZoom && onZoom(ev.transform.k); });
		svg.call(zoom).on('dblclick.zoom', null);
		svg.call(zoom.transform, d3.zoomIdentity);
	}
	function showTip(ev, text) {
		const r = $('#mapcontainer').getBoundingClientRect();
		tooltip.hidden = false; tooltip.textContent = text;
		tooltip.style.left = (ev.clientX - r.left + 12) + 'px';
		tooltip.style.top = (ev.clientY - r.top + 12) + 'px';
	}
	const hideTip = () => { tooltip.hidden = true; };
	const k = () => d3.zoomTransform(svg.node()).k;
	function onZoom(kk) {
		mapG.selectAll('.park-dot').attr('r', function () { return (+this.dataset.r || 4) / Math.sqrt(kk); });
		mapG.selectAll('.mini-mark').attr('transform', function () { return `translate(${this.dataset.x},${this.dataset.y}) scale(${1 / kk})`; });
		mapG.selectAll('.country-label').style('font-size', `${14 / kk}px`).style('stroke-width', `${4 / kk}px`);
	}
	// the base map: all states, optionally some highlighted
	function baseMap(stateCls) {
		const [w, h] = mapSize();
		svg.attr('viewBox', `0 0 ${w} ${h}`).selectAll('*').remove();
		hideTip();
		proj = usProj(w, h); path = d3.geoPath(proj);
		mapG = svg.append('g');
		mapG.append('g').selectAll('path').data(STATES).join('path')
			.attr('class', s => 'country' + (stateCls ? stateCls(s) : '')).attr('d', s => path(s.feature)).attr('fill', 'var(--land)');
		setupZoom(1, 20, onZoom);
		return { w, h };
	}
	function dots(list, cls, r, tip, click) {
		const g = mapG.append('g').selectAll('circle').data(list.filter(p => p.onMap && proj(p.ll))).join('circle')
			.attr('class', p => 'park-dot ' + (typeof cls === 'function' ? cls(p) : cls)).attr('data-r', r)
			.attr('cx', p => proj(p.ll)[0]).attr('cy', p => proj(p.ll)[1]).attr('r', r / Math.sqrt(k()));
		if (tip) g.on('mousemove', (ev, p) => showTip(ev, tip(p))).on('mouseleave', hideTip);
		if (click) g.style('cursor', 'pointer').on('click', (ev, p) => click(p));
		return g;
	}
	function mark(ll, cls, label, labelCls) {
		const pt = proj(ll); if (!pt) return;
		const g = mapG.append('g').attr('class', 'mini-mark').attr('data-x', pt[0]).attr('data-y', pt[1]).attr('transform', `translate(${pt[0]},${pt[1]}) scale(${1 / k()})`);
		if (cls === 'cap') { g.append('circle').attr('class', 'cap-ring').attr('r', 7); g.append('circle').attr('class', 'cap-dot').attr('r', 7); }
		else g.append('circle').attr('class', cls).attr('r', 6);
		if (label) { const [w] = mapSize(), right = pt[0] < w - 220; g.append('text').attr('class', labelCls || 'cap-label').attr('x', right ? 13 : -13).attr('y', 5).attr('text-anchor', right ? 'start' : 'end').text(label); }
	}
	function stateLabel(s) {
		const pt = path.centroid(s.feature); if (!pt || isNaN(pt[0])) return;
		mapG.append('text').attr('class', 'country-label').attr('x', pt[0]).attr('y', pt[1]).attr('text-anchor', 'middle').text(s.name)
			.style('font-size', `${14 / k()}px`).style('stroke-width', `${4 / k()}px`);
	}
	window.addEventListener('resize', () => { if (currentRender) currentRender(); });

	// setup map: every park, the chosen group bright
	function renderSetupMap() {
		currentRender = renderSetupMap;
		baseMap();
		const inSet = new Set(poolList().map(p => p.id));
		dots(ALL, p => inSet.has(p.id) ? 'dot-on' : 'dot-off', 4.5, p => `${p.name} — ${stateList(p)}${isLearned(p.id) ? '  ✓ learned' : ''}`);
		$('#map-help').textContent = 'Scroll to zoom · drag to pan · hover for names';
	}

	// ---------- setup ----------
	function bindSeg(group, onChange) {
		const box = document.querySelector(`.seg[data-group="${group}"]`);
		box.addEventListener('click', ev => {
			const b = ev.target.closest('.seg-btn'); if (!b) return;
			box.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('active', x === b));
			onChange(b.dataset.val);
		});
	}
	$('#group-seg').innerHTML = ['all', ...GROUPS].map(g => `<button class="seg-btn ${g === 'all' ? 'active' : ''}" data-val="${g}">${g === 'all' ? 'All 63' : g}</button>`).join('');
	$('#group-seg').addEventListener('click', e => {
		const b = e.target.closest('.seg-btn'); if (!b) return;
		S.group = b.dataset.val;
		$('#group-seg').querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('active', x === b));
		updateSetup(); renderSetupMap();
	});
	bindSeg('count', v => { S.count = +v; updateSetup(); });
	bindSeg('pool', v => { S.pool = v; updateSetup(); renderSetupMap(); });
	bindSeg('ask', v => { S.ask = v; updateSetup(); renderSetupMap(); });
	bindSeg('play-mode', v => { S.mode = v; });
	const ASK_HINT = {
		pin: 'You get a park name — click where it is on the map.',
		name: 'A dot marks a park — name it. "National Park" is optional and short names like "Smokies" work.',
		state: 'You get a park — which state is it in? Typing accepts any of its states, or the postal code.'
	};
	function poolList() {
		let list = PLAYABLE.filter(p => S.group === 'all' || p.group === S.group);
		if (S.ask !== 'state') list = list.filter(p => p.onMap);
		if (S.pool === 'learned') list = list.filter(p => isLearned(p.id));
		if (S.pool === 'unlearned') list = list.filter(p => !isLearned(p.id));
		return list;
	}
	function updateSetup() {
		$('#mode-box').hidden = S.ask === 'pin';
		$('#ask-hint').textContent = ASK_HINT[S.ask];
		const pool = poolList(), n = S.count ? Math.min(S.count, pool.length) : pool.length;
		$('#setup-summary').textContent = pool.length ? `${n} of ${pool.length} parks${S.group === 'all' ? '' : ' in ' + S.group}, in random order.`
			: S.pool === 'learned' ? 'No learned parks here yet.' : 'Nothing left to learn here!';
		$('#start-btn').disabled = !pool.length;
	}
	function updateProgress() {
		const n = PLAYABLE.filter(p => isLearned(p.id)).length;
		$('#progress-fill').style.width = (100 * n / PLAYABLE.length) + '%';
		$('#progress-text').textContent = `${n} / ${PLAYABLE.length} parks learned`;
	}
	$('#progress-reset').addEventListener('click', async () => {
		if (!(await askUser('Reset all your learned progress? This cannot be undone.'))) return;
		progress = {}; saveProgress(); updateProgress(); updateSetup(); renderSetupMap();
	});

	// ---------- game ----------
	function show(screen) {
		S.screen = screen;
		['setup', 'play', 'summary', 'stats', 'ql'].forEach(s => { $('#step-' + s).hidden = s !== (screen === 'daily' ? 'ql' : screen); });   // Daily is Quick Learn's other page
		$('#main-tabs').hidden = !(screen === 'setup' || screen === 'stats' || screen === 'ql' || screen === 'daily');
		$('#map').classList.toggle('mini-pinning', screen === 'play' && S.ask === 'pin');
		document.querySelectorAll('#main-tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.view === screen));
	}
	$('#start-btn').addEventListener('click', () => {
		const pool = shuffle(poolList()).map(p => p.id);
		const ids = S.count ? pool.slice(0, S.count) : pool;
		if (!ids.length) return;
		S.fullSet = ids; S.roundLabel = S.group === 'all' ? 'All parks' : S.group;
		startRound(ids, false);
	});
	const ASK_NAME = { pin: 'Where is it?', name: 'Name the dot', state: 'Which state?' };
	function startRound(ids, isRedo) {
		S.queue = shuffle(ids); S.idx = 0; S.results = []; S.isRedo = isRedo;
		$('#play-label').textContent = `${S.roundLabel}${isRedo ? ' · Redo' : ''} · ${ASK_NAME[S.ask]}${S.ask === 'pin' ? '' : S.mode === 'learn' ? ' · Learn' : ' · Test'}`;
		$('#learn-ui').hidden = S.ask === 'pin' || S.mode !== 'learn';
		$('#test-ui').hidden = S.ask === 'pin' || S.mode !== 'test';
		$('#pin-ui').hidden = S.ask !== 'pin';
		show('play');
		nextQuestion();
	}
	function promptFor(p, revealed, ask = S.ask) {
		if (ask === 'pin') return `Where is <strong>${esc(p.name)}</strong>?`;
		if (ask === 'state') return revealed ? `<strong>${esc(p.name)}</strong> is in <strong>${esc(stateList(p))}</strong>.` : `Which state is <strong>${esc(p.name)}</strong> in?`;
		if (revealed) return `That's <strong>${esc(p.name)}</strong>.`;
		return p.onMap ? 'Which national park is <strong>at the dot</strong>?' : `Which national park is in <strong>${esc(stateList(p))}</strong>?`;
	}
	function pickDistractors(p, n) {
		const same = shuffle(PLAYABLE.filter(o => o.id !== p.id && o.group === p.group));
		const other = shuffle(PLAYABLE.filter(o => o.id !== p.id && o.group !== p.group));
		return same.concat(other).slice(0, n);
	}
	function stateOptions(p) {
		const mine = new Set(p.states), seen = new Set([stateList(p)]), out = [];
		const near = shuffle(PLAYABLE.filter(o => o.group === p.group && !o.states.some(s => mine.has(s))).map(o => o.states[0]));
		const any = shuffle(Object.keys(STATE_NAMES).filter(s => !mine.has(s) && s !== 'DC'));
		for (const s of near.concat(any)) { const t = STATE_NAMES[s]; if (out.length >= 3) break; if (!seen.has(t)) { seen.add(t); out.push(t); } }
		return shuffle([{ label: stateList(p), ok: true }, ...out.map(t => ({ label: t, ok: false }))]);
	}
	function nextQuestion() {
		S.answered = false; S.pin = null; S.picked = null;
		const p = byId[S.queue[S.idx]], total = S.queue.length;
		$('#play-progress').textContent = `Question ${S.idx + 1} of ${total}`;
		$('#play-score').textContent = `${S.results.filter(r => r.correct === true).length} correct`;
		$('#qbar-fill').style.width = (100 * S.idx / total) + '%';
		$('#play-prompt').innerHTML = promptFor(p, false);
		const fb = $('#play-feedback'); fb.className = 'feedback'; fb.innerHTML = '';
		$('#next-btn').hidden = true;
		if (S.ask === 'pin') {
			$('#pin-giveup').disabled = false;
			$('#key-hint').textContent = 'Click the map to drop your pin (scroll to zoom). Enter for next.';
		} else if (S.mode === 'learn') {
			const opts = S.ask === 'state' ? stateOptions(p)
				: shuffle([p, ...pickDistractors(p, 3)]).map(o => ({ label: o.name, ok: o.id === p.id, id: o.id }));
			const box = $('#mc-options'); box.innerHTML = '';
			opts.forEach((o, i) => {
				const b = document.createElement('button');
				b.className = 'mc-option'; b.dataset.ok = o.ok ? '1' : '';
				b.innerHTML = `<span class="num">${i + 1}</span>${esc(o.label)}`;
				b.addEventListener('click', () => answerMC(b, o));
				box.appendChild(b);
			});
			$('#key-hint').textContent = 'Keys: 1–4 to answer, Enter for next.';
		} else {
			const inp = $('#test-input');
			inp.value = ''; inp.disabled = false; inp.className = '';
			inp.placeholder = S.ask === 'state' ? 'Type the state' : 'Type the park';
			$('#test-submit').disabled = false; $('#test-giveup').disabled = false;
			setTimeout(() => inp.focus(), 0);
			$('#key-hint').textContent = 'Enter to guess, Enter again for next. Capitals, accents and "National Park" don’t matter.';
		}
		renderPlay();
	}
	// play map
	function renderPlay(ask, p, done) {
		const fixed = ask !== undefined;
		ask = ask || S.ask; p = p || byId[S.queue[S.idx]]; done = done === undefined ? S.answered : done;
		currentRender = fixed ? () => renderPlay(ask, p, done) : () => renderPlay();
		const showStates = ask === 'state' && done;
		baseMap(s => showStates && p.states.includes(s.id) ? ' res-right' : '');
		if (showStates) p.states.forEach(s => stateById[s] && stateLabel(stateById[s]));
		if (ask === 'name') {
			if (p.onMap) mark(p.ll, 'cap', done ? p.name : '');
		} else if (ask === 'state') {
			if (done && p.onMap) mark(p.ll, 'cap', p.name);
		} else if (ask === 'pin') {
			if (done) {
				if (S.pin) mapG.append('path').attr('class', 'mini-line').attr('d', path({ type: 'LineString', coordinates: [S.pin, p.ll] }));
				if (S.pin) mark(S.pin, 'mini-pin-dot', S.res && S.res.km != null ? fmtMi(S.res.km) : '', 'mini-pin-label');
				mark(p.ll, 'cap', p.name);
			}
		}
		$('#map-help').textContent = ask === 'pin' && !done ? 'Scroll to zoom · drag to pan · click to pin' : 'Scroll to zoom · drag to pan';
		if (!p.onMap && ask !== 'pin') $('#map-help').textContent = `${p.name} is in ${stateList(p)}, off this map.`;
	}
	svg.on('click.pin', ev => {
		if (S.screen !== 'play' || S.ask !== 'pin' || S.answered || ev.defaultPrevented || !proj) return;
		const ll = proj.invert(d3.pointer(ev, mapG.node()));
		if (!ll || isNaN(ll[0])) return;
		S.pin = ll;
		const p = byId[S.queue[S.idx]], km = kmBetween(ll, p.ll), tol = pinTolerance(p);
		S.res = { km };
		finishAnswer(p, km <= tol, fmtMi(km) + ' off', km <= tol ? `${fmtMi(km)} away — close enough.`
			: `${fmtMi(km)} off${km <= tol * 2 ? ' — close, but not quite' : ''}. Needed within ${fmtMi(tol)}.`);
	});
	$('#pin-giveup').addEventListener('click', () => { if (S.answered) return; S.res = { km: null }; finishAnswer(byId[S.queue[S.idx]], false, '', 'Skipped.'); });

	function answerLine(p, ask = S.ask) {
		return ask === 'state' ? `<span class="answer">${esc(stateList(p))}</span><span class="answer-country"> · ${esc(p.name)}</span>`
			: `<span class="answer">${esc(p.name)}</span><span class="answer-country"> · ${esc(stateList(p))}</span>`;
	}
	function finishAnswer(p, correct, given, extraNote) {
		S.answered = true;
		S.results.push({ id: p.id, correct, given });
		record(p.id, S.ask === 'pin' || S.mode === 'test' ? 'test' : 'learn', correct);
		const fb = $('#play-feedback');
		fb.className = 'feedback ' + (Typo.fb(correct));
		fb.innerHTML = (correct === 'near' ? `≈ Almost — it's ${answerLine(p)}` : correct ? `✓ Correct — ${answerLine(p)}` : `✗ It's ${answerLine(p)}`)
			+ (extraNote ? `<span class="note">${extraNote}</span>` : '') + `<span class="note">Established ${p.year} · ${esc(p.known)}</span>`;
		$('#play-prompt').innerHTML = promptFor(p, true);
		$('#play-score').textContent = `${S.results.filter(r => r.correct === true).length} correct`;
		$('#pin-giveup').disabled = true;
		const last = S.idx === S.queue.length - 1, nb = $('#next-btn');
		nb.hidden = false; nb.innerHTML = last ? 'See results &rarr;' : 'Next &rarr;';
		setTimeout(() => nb.focus(), 0);
		renderPlay();
	}
	function answerMC(btn, o) {
		if (S.answered) return;
		document.querySelectorAll('#mc-options .mc-option').forEach(b => { b.disabled = true; if (b.dataset.ok) b.classList.add('correct'); });
		if (!o.ok) btn.classList.add('wrong');
		const p = byId[S.queue[S.idx]];
		const note = o.ok ? '' : o.id ? `${esc(o.label)} is in ${esc(stateList(byId[o.id]))}.` : '';
		finishAnswer(p, o.ok, o.label, note);
	}
	function answerTyped(giveUp) {
		if (S.answered) return;
		const p = byId[S.queue[S.idx]], inp = $('#test-input'), val = inp.value.trim();
		if (!giveUp && !val) { inp.focus(); return; }
		const r = giveUp ? { ok: false } : S.ask === 'state' ? checkState(p, val) : checkPark(p, val);
		inp.disabled = true; $('#test-submit').disabled = true; $('#test-giveup').disabled = true;
		inp.className = Typo.fb(r.ok);
		finishAnswer(p, r.ok, giveUp ? '' : val, r.ok === 'near' ? Typo.note(val) : !r.ok && r.close ? `So close — check the spelling (you typed “${esc(val)}”).` : !r.ok && !giveUp ? `You typed “${esc(val)}”.` : '');
	}
	$('#test-submit').addEventListener('click', () => answerTyped(false));
	$('#test-giveup').addEventListener('click', () => answerTyped(true));
	$('#test-input').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); answerTyped(false); } });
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
		if (S.ask !== 'pin' && S.mode === 'learn' && !S.answered && /^[1-4]$/.test(e.key)) {
			const b = document.querySelectorAll('#mc-options .mc-option')[+e.key - 1]; if (b) b.click();
		}
	});
	$('#exit-play').addEventListener('click', async () => {
		if (S.results.length && !(await askUser('Exit this round? Answers so far are still saved to your progress.'))) return;
		exitToSetup();
	});
	function showSummary() {
		const right = S.results.filter(r => r.correct === true), wrong = S.results.filter(r => !r.correct), total = Typo.counted(S.results);
		$('#summary-title').textContent = S.isRedo ? 'Redo complete' : 'Round complete';
		$('#summary-score').innerHTML = `${right.length} / ${total}<small>${wrong.length ? `${wrong.length} to go` : (!right.length ? '' : S.isRedo ? 'all fixed! 🎉' : 'perfect! 🎉')}${Typo.tail(S.results)}</small>`;
		$('#redo-btn').hidden = !wrong.length;
		$('#redo-btn').textContent = `Redo the ${wrong.length} I missed`;
		$('#replay-btn').className = wrong.length ? 'btn-secondary' : 'btn-primary';
		const row = r => {
			const p = byId[r.id];
			const yours = r.correct === true ? '' : `<span class="yours">${r.given ? (S.ask === 'pin' ? esc(r.given) : 'You said: ' + esc(r.given)) : 'Skipped'}</span>`;
			return `<li class="${Typo.cls(r.correct)}"><span>${esc(p.name)}${yours}</span><span class="res">${Typo.sym(r.correct)} ${esc(stateList(p))}</span></li>`;
		};
		$('#summary-list').innerHTML = (wrong.length ? '<li class="section">Missed</li>' + wrong.map(row).join('') : '')
			+ Typo.listHTML(S.results, row) + (right.length ? '<li class="section">Got right</li>' + right.map(row).join('') : '');
		$('#qbar-fill').style.width = '100%';
		show('summary');
		renderResultsMap();
	}
	function renderResultsMap() {
		currentRender = renderResultsMap;
		baseMap();
		const res = Object.fromEntries(S.results.map(r => [r.id, r.correct]));
		dots(S.fullSet.map(id => byId[id]), p => p.id in res ? 'dot-' + Typo.cls(res[p.id]) : 'dot-on', 5.5, p => `${p.name} — ${stateList(p)}`);
	}
	$('#redo-btn').addEventListener('click', () => { const m = S.results.filter(r => !r.correct).map(r => r.id); if (m.length) startRound(m, true); });
	$('#replay-btn').addEventListener('click', () => startRound(S.fullSet, false));
	$('#exit-btn').addEventListener('click', exitToSetup);
	function exitToSetup() { show('setup'); updateProgress(); updateSetup(); renderSetupMap(); }

	// ---------- my progress ----------
	const fmtDate = t => t ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
	const statCls = p => isLearned(p.id) ? 'dot-right' : progress[p.id] ? 'dot-on' : 'dot-off';
	function renderStatsMap() {
		currentRender = renderStatsMap;
		baseMap();
		dots(ALL, statCls, 5, p => { const g = progress[p.id] || {}; return `${p.name} — Learn ${g.learnN || 0}× · Test ${g.testN || 0}×`; }, p => selectStat(p.id));
		$('#map-help').textContent = 'Scroll to zoom · drag to pan · click a park';
	}
	function selectStat(id) {
		document.querySelectorAll('.stat-row').forEach(r => r.classList.toggle('selected', r.dataset.id === id));
		const row = document.querySelector(`.stat-row[data-id="${id}"]`);
		if (row) { row.scrollIntoView({ behavior: 'smooth', block: 'center' }); row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash'); }
		mapG.selectAll('.park-dot').classed('stat-selected', p => p.id === id);
	}
	function openStats() {
		show('stats');
		const learned = PLAYABLE.filter(p => isLearned(p.id)).length, practiced = PLAYABLE.filter(p => progress[p.id]).length;
		$('#stats-overall').textContent = `${learned} / ${PLAYABLE.length} learned · ${practiced} practiced at least once`;
		const box = $('#stats-list'); box.innerHTML = '';
		GROUPS.forEach(g => {
			const items = PLAYABLE.filter(p => p.group === g);
			const sec = document.createElement('section'); sec.className = 'panel stat-group';
			sec.innerHTML = `<h2 class="stat-head"><span>${esc(g)}</span><span class="muted">${items.filter(p => isLearned(p.id)).length} / ${items.length} learned</span></h2>`;
			items.forEach(p => {
				const g2 = progress[p.id] || {};
				const row = document.createElement('div'); row.className = 'stat-row'; row.dataset.id = p.id;
				row.innerHTML = `<div class="stat-top"><span class="stat-name">${esc(p.name)}</span>${isLearned(p.id) ? '<span class="badge">✓ learned</span>' : ''}<span class="stat-cap">${esc(stateList(p))}</span></div>
					<div class="stat-meta">${esc(p.known)} · ${p.year}</div>
					<div class="stat-meta">${g2.learnN ? `<b>Learn</b> ${g2.learnN}× · ${g2.learnRight || 0} right · last ${fmtDate(g2.lastLearn)}` : '<b>Learn</b> not yet'}</div>
					<div class="stat-meta">${g2.testN ? `<b>Test</b> ${g2.testN}× · ${g2.testRight || 0} right · last ${fmtDate(g2.lastTest)}` : '<b>Test</b> not yet'}</div>`;
				row.addEventListener('click', () => selectStat(p.id));
				sec.appendChild(row);
			});
			box.appendChild(sec);
		});
		renderStatsMap();
		$('#sidebar').scrollTop = 0;
	}
	$('#open-stats').addEventListener('click', openStats);
	document.querySelectorAll('#main-tabs .tab').forEach(t => t.addEventListener('click', () => {
		if (t.dataset.view === 'stats') openStats(); else if (t.dataset.view === 'ql' || t.dataset.view === 'daily') openQL(t.dataset.view); else exitToSetup();
	}));

	// ---------- quick learn: see a park's dot, name the park ----------
	function renderLevelMap(levelOf, upNext, K) {
		currentRender = () => renderLevelMap(levelOf, upNext, K);
		baseMap();
		const lvlName = l => l === 0 ? 'not started' : l >= K.MAX ? 'mastered' : 'level ' + l;
		dots(ALL, '', 5, p => `${p.name} — ${upNext.has(p.id) ? 'up next' : lvlName(levelOf(p.id))}`)
			.attr('fill', p => upNext.has(p.id) ? K.UP_NEXT_COLOR : levelOf(p.id) ? K.LEVEL_COLORS[levelOf(p.id)] : '#9a8aa8');
		$('#map-help').textContent = 'Dots colored by Quick Learn level · pink = up next';
	}
	const QL = window.QuickLearn({
		daily: { noun: 'park' },
		root: $('#step-ql'),
		storageKey: 'parksTrainer.quicklearn.v1',
		allIds: PLAYABLE.map(p => p.id),
		exists: id => !!byId[id],
		paths: [
			{ id: 'groups', label: 'Area by area', note: 'One part of the country at a time, oldest parks first, then the next area.',
				options: [{ key: 'start', label: 'Start with', choices: GROUPS.map(g => [g, g]) }] },
			{ id: 'one', label: 'One area', note: 'Only this area, oldest parks first.',
				options: [{ key: 'group', label: 'Area', choices: GROUPS.map(g => [g, g]) }] },
			{ id: 'age', label: 'Oldest to newest', note: 'Yellowstone (1872) first, New River Gorge (2020) last.' }
		],
		defaultPath: { id: 'groups', opts: { start: 'Southwest', group: 'Southwest' } },
		pathOrder: p => {
			const byAge = list => list.slice().sort((a, b) => a.year - b.year || a.name.localeCompare(b.name)).map(x => x.id);
			if (p.id === 'age') return byAge(PLAYABLE);
			if (p.id === 'one') return byAge(PLAYABLE.filter(x => x.group === p.opts.group));
			const i = Math.max(0, GROUPS.indexOf(p.opts.start));
			return GROUPS.slice(i).concat(GROUPS.slice(0, i)).flatMap(g => byAge(PLAYABLE.filter(x => x.group === g)));
		},
		title: id => byId[id].name,
		answerText: id => byId[id].name,
		feedbackAnswer: id => answerLine(byId[id], 'name'),
		studyHTML: id => { const p = byId[id]; return `<div class="ql-study-q">${esc(stateList(p))} · ${p.year}</div><div class="ql-study-a">${esc(p.name)}</div><div class="ql-study-extra">${esc(p.known)}</div>`
			+ (p.alts.length ? `<div class="ql-study-extra">Also accepted: ${p.alts.map(esc).join(', ')}</div>` : ''); },
		promptHTML: (id, revealed) => promptFor(byId[id], revealed, 'name') + (revealed ? '' : `<div class="hint">${esc(byId[id].known)}</div>`),
		mcOptions: id => { const p = byId[id]; return shuffle([p, ...pickDistractors(p, 3)]).map(o => ({ label: o.name, ok: o.id === id, note: o.id === id ? '' : `${esc(o.name)} is in ${esc(stateList(o))}.` })); },
		checkTyped: (id, v) => checkPark(byId[id], v),
		placeholder: () => 'Type the park',
		record, isLearned,
		getProgress: () => JSON.stringify(progress),
		setProgress: str => { progress = JSON.parse(str); saveProgress(); },
		renderItem: (id, revealed) => renderPlay('name', byId[id], revealed),
		renderHome: renderLevelMap,
		setTabsVisible: v => { $('#main-tabs').hidden = !v; },
		settingsNote: 'Shows the park\'s dot (and what it\'s known for) — you name the park.'
	});
	function openQL(page) { show(page); QL.open(page); $('#sidebar').scrollTop = 0; }

	// ---------- init ----------
	updateProgress();
	updateSetup();
	show('setup');
	renderSetupMap();
	window.__parks = { S, ALL, byId, checkPark, checkState, pinTolerance, QL };
	openQL('daily');
})();
