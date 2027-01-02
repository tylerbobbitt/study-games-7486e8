/* World Landmarks Trainer — rivers, mountains, deserts, seas & oceans, lakes. Map data: Natural Earth (public domain). */
(function () {
	'use strict';
	const $ = s => document.querySelector(s);
	const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
	const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const R = 6371;

	// ---------- data ----------
	const TYPES = [
		{ key: 'rivers', label: 'Rivers', one: 'river', color: '#4fb3ff',
			intro: 'The great rivers of every continent. Learn them by their course, then find them on the map.' },
		{ key: 'mountains', label: 'Mountains', one: 'mountain', color: '#e0a15a',
			intro: 'Mountain ranges (shaded areas) and famous peaks (triangles).', kinds: [['all', 'Both'], ['Range', 'Ranges'], ['Peak', 'Peaks']] },
		{ key: 'deserts', label: 'Deserts', one: 'desert', color: '#e8c95a',
			intro: 'The world\u2019s big deserts, from the Sahara to the Atacama.' },
		{ key: 'seas', label: 'Seas & oceans', one: 'sea', color: '#3fc2b5',
			intro: 'Oceans, seas, gulfs, bays and straits.', kinds: [['all', 'All'], ['Ocean', 'Oceans'], ['Sea', 'Seas'], ['gulfbay', 'Gulfs & bays'], ['strait', 'Straits']] },
		{ key: 'lakes', label: 'Lakes', one: 'lake', color: '#7da7ff',
			intro: 'The largest and best-known lakes.' }
	];
	const TYPE = Object.fromEntries(TYPES.map(t => [t.key, t]));
	const kindMatch = (it, k) => k === 'all' || !k ? true
		: k === 'gulfbay' ? (it.kind === 'Gulf' || it.kind === 'Bay')
		: k === 'strait' ? (it.kind === 'Strait' || it.kind === 'Channel' || it.kind === 'Sound') : it.kind === k;
	// a polygon wound the wrong way would cover the rest of the globe: flip any piece bigger than a hemisphere
	window.LANDMARKS.forEach(it => { if (it.geom.type === 'MultiPolygon') it.geom.coordinates = it.geom.coordinates.map(p =>
		d3.geoArea({ type: 'Polygon', coordinates: p }) > 2 * Math.PI ? p.map(r => r.slice().reverse()) : p); });
	const ITEMS = window.LANDMARKS.map(it => {
		const isLine = it.geom.type === 'MultiLineString', isPoint = it.geom.type === 'Point';
		const feature = { type: 'Feature', properties: {}, geometry: it.geom };
		const size = isPoint ? (it.elev || 0) : isLine ? d3.geoLength(feature) : d3.geoArea(feature);
		return Object.assign({}, it, { isLine, isPoint, feature, size });
	});
	const byId = Object.fromEntries(ITEMS.map(i => [i.id, i]));
	const ofType = t => ITEMS.filter(i => i.group === t).sort((a, b) => (a.isPoint - b.isPoint) || b.size - a.size);
	const REGIONS = ['Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania', 'Antarctica', 'Oceans'];
	const BASE = window.BASE_MAP.map(c => ({ type: 'Feature', properties: { name: c.name }, geometry: { type: 'MultiPolygon', coordinates: c.geom } }));
	const kindWord = it => it.kind === 'Range' ? 'mountain range' : it.kind === 'Peak' ? 'peak' : it.kind.toLowerCase();

	// ---------- progress ----------
	const PKEY = 'landmarksTrainer.progress.v1', SKEY = 'landmarksTrainer.settings.v1';
	let progress = {};
	try { progress = JSON.parse(localStorage.getItem(PKEY)) || {}; } catch (e) { progress = {}; }
	const saveProgress = () => localStorage.setItem(PKEY, JSON.stringify(progress));
	const isLearned = id => !!(progress[id] && progress[id].learned);
	function record(id, mode, correct) {
		if (correct === 'near') return;   // a one-letter typo doesn't count either way
		const p = progress[id] || (progress[id] = { seen: 0, right: 0, learned: false, learnN: 0, learnRight: 0, testN: 0, testRight: 0, lastLearn: null, lastTest: null });
		const now = Date.now();
		p.seen++; if (correct) p.right++;
		if (mode === 'test') { p.testN++; p.lastTest = now; if (correct) { p.testRight++; p.learned = true; } else p.learned = false; }
		else { p.learnN++; p.lastLearn = now; if (correct) p.learnRight++; }
		p.last = now;
		saveProgress();
		if (window.QuickLearnNote) window.QuickLearnNote(id, mode, correct);
	}
	let settings = {};
	try { settings = JSON.parse(localStorage.getItem(SKEY)) || {}; } catch (e) { settings = {}; }
	const saveSettings = () => localStorage.setItem(SKEY, JSON.stringify(settings));
	const tset = t => settings[t] || (settings[t] = { region: 'all', kind: 'all', count: '10', pool: 'all', mode: 'learn' });

	// ---------- lenient name matching ----------
	const TRANSLIT = { 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss', 'ł': 'l', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ı': 'i', 'ħ': 'h' };
	const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[øæœßłđðþıħ]/g, c => TRANSLIT[c]);
	// generic words and articles don't count: "the Sahara Desert" = "Sahara", "Lake Baikal" = "Baikal"
	const FILLER = new Set(['the', 'a', 'an', 'of', 'de', 'del', 'la', 'le', 'el', 'al', 'river', 'rio', 'r', 'mountains', 'mountain', 'mount', 'mt', 'mts',
		'range', 'ranges', 'desert', 'deserts', 'desierto', 'sea', 'lake', 'lago', 'lac', 'ocean', 'peak', 'pico', 'monte', 'mont', 'gora', 'massif', 'highlands', 'nevado', 'volcan', 'cerro']);
	function norm(s) {
		const words = plain(s).replace(/&/g, ' and ').replace(/\bsaint\b/g, 'st').replace(/\(.*?\)/g, ' ').split(/[^a-z0-9]+/).filter(Boolean);
		const kept = words.filter(w => !FILLER.has(w));
		return (kept.length ? kept : words).join('');
	}
	const answersFor = it => [it.name, ...(it.alts || [])];
	const whole = s => plain(s).replace(/[^a-z0-9]/g, '');
	const ALL_FORMS = Typo.lazy(() => ITEMS.flatMap(it => answersFor(it).map(norm)));
	function checkTyped(it, input) {
		const g = norm(input);
		if (!g) return { ok: false };
		const opts = answersFor(it).map(norm);
		const r = Typo.grade(opts, g, ALL_FORMS);
		// the typo can be in a word that normally doesn't matter ("Rocky Muntains"): compare the whole name too
		return r.ok || ALL_FORMS().has(g) ? r : [Typo.grade(answersFor(it).map(whole), whole(input)), r].find((x, i) => i || x.ok);
	}

	// ---------- map ----------
	const svg = d3.select('#map'), tooltip = $('#map-tooltip');
	let zoom = null, mapG = null, proj = null, path = null, currentRender = null, curK = 1;
	function mapSize() { const r = $('#mapcontainer').getBoundingClientRect(); return [Math.max(r.width, 200), Math.max(r.height, 200)]; }
	function showTip(ev, text) {
		const r = $('#mapcontainer').getBoundingClientRect();
		tooltip.hidden = false; tooltip.textContent = text;
		tooltip.style.left = Math.min(ev.clientX - r.left + 12, r.width - 160) + 'px';
		tooltip.style.top = (ev.clientY - r.top + 12) + 'px';
	}
	const hideTip = () => { tooltip.hidden = true; };
	let onZoomCb = null;
	function baseMap(keepView) {
		const prevT = keepView ? d3.zoomTransform(svg.node()) : d3.zoomIdentity;
		const [w, h] = mapSize();
		svg.on('click.find', null).interrupt();
		svg.attr('viewBox', `0 0 ${w} ${h}`).selectAll('*').remove();
		hideTip();
		proj = d3.geoNaturalEarth1().fitExtent([[10, 10], [w - 10, h - 10]], { type: 'Sphere' });
		path = d3.geoPath(proj);
		mapG = svg.append('g');
		mapG.append('path').attr('class', 'sphere').attr('d', path({ type: 'Sphere' }));
		mapG.append('path').attr('class', 'graticule').attr('d', path(d3.geoGraticule10()));
		mapG.append('g').selectAll('path').data(BASE).join('path').attr('class', 'land').attr('d', path);
		zoom = d3.zoom().scaleExtent([1, 60]).on('zoom', ev => { mapG.attr('transform', ev.transform); curK = ev.transform.k; mapG.style('--k', curK); onZoomCb && onZoomCb(curK); });
		svg.call(zoom).on('dblclick.zoom', null);
		svg.call(zoom.transform, prevT); curK = prevT.k;
		return [w, h];
	}
	// draw a set of landmarks; returns the d3 selection of their shapes
	function drawItems(items, cls, fill) {
		const g = mapG.append('g');
		const shapes = g.selectAll('.lm').data(items, d => d.id).join('path')
			.attr('class', d => `lm ${cls} ${d.isLine ? 'lm-line' : d.isPoint ? 'lm-peak' : 'lm-area'} g-${d.group}`)
			.attr('d', d => d.isPoint ? peakPath(d) : path(d.feature));
		if (fill) shapes.each(function (d) { const c = fill(d); if (d.isLine) this.style.stroke = c; else { this.style.fill = c; if (d.isPoint) this.style.stroke = '#fff'; } });
		// fat invisible hit lines so thin rivers are easy to hover/tap
		const hits = g.selectAll('.lm-hit').data(items.filter(d => d.isLine)).join('path').attr('class', 'lm-hit').attr('d', d => path(d.feature));
		return { g, shapes, hits };
	}
	const PEAK = 7;
	function peakPath(d) { const [x, y] = proj(d.geom.coordinates); const s = PEAK / Math.sqrt(curK); return `M${x},${y - s}L${x + s * 0.9},${y + s * 0.6}L${x - s * 0.9},${y + s * 0.6}Z`; }
	function rescalePeaks() { mapG.selectAll('.lm-peak').attr('d', peakPath); }
	function zoomTo(items, ms = 650, maxK = 12) {
		const [w, h] = mapSize();
		const fc = { type: 'FeatureCollection', features: items.map(i => i.feature) };
		let [[x0, y0], [x1, y1]] = path.bounds(fc);
		if (items.length === 1 && items[0].isPoint) { const [x, y] = proj(items[0].geom.coordinates); x0 = x - 30; x1 = x + 30; y0 = y - 22; y1 = y + 22; }
		if (x1 - x0 > w * 0.85) { svg.transition().duration(ms).call(zoom.transform, d3.zoomIdentity); return; }   // spans the globe
		const pad = 0.55;
		const k = Math.max(1, Math.min(maxK, pad * Math.min(w / Math.max(x1 - x0, 1), h / Math.max(y1 - y0, 1))));
		const t = d3.zoomIdentity.translate(w / 2, h / 2).scale(k).translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
		svg.transition().duration(ms).call(zoom.transform, t);
	}
	$('#zoom-in').addEventListener('click', () => svg.transition().duration(300).call(zoom.scaleBy, 1.8));
	$('#zoom-out').addEventListener('click', () => svg.transition().duration(300).call(zoom.scaleBy, 1 / 1.8));
	$('#zoom-reset').addEventListener('click', () => svg.transition().duration(400).call(zoom.transform, d3.zoomIdentity));
	let resizeT = null;
	window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => currentRender && currentRender(), 150); });

	// ---------- distance from a click to a landmark (km) ----------
	function segDistKm(p, a, b) {   // local equirectangular approximation around p
		const cos = Math.cos(p[1] * Math.PI / 180), k = Math.PI / 180 * R;
		let ax = a[0] - p[0], bx = b[0] - p[0];
		if (Math.abs(bx - ax) > 180) return Infinity;   // segment crossing the antimeridian
		ax = ((ax + 540) % 360 - 180) * cos * k; bx = ((bx + 540) % 360 - 180) * cos * k;
		const ay = (a[1] - p[1]) * k, by = (b[1] - p[1]) * k;
		const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
		const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
		return Math.hypot(ax + t * dx, ay + t * dy);
	}
	function distKm(it, ll) {
		if (it.isPoint) return d3.geoDistance(ll, it.geom.coordinates) * R;
		if (!it.isLine && d3.geoContains(it.feature, ll)) return 0;
		const lines = it.isLine ? it.geom.coordinates : it.geom.coordinates.flat();
		let best = Infinity;
		for (const l of lines) for (let i = 0; i + 1 < l.length; i++) best = Math.min(best, segDistKm(ll, l[i], l[i + 1]));
		if (best > 300) {   // the flat approximation drifts far away: use the true distance to the nearest vertex instead
			best = Infinity;
			for (const l of lines) for (const v of l) best = Math.min(best, d3.geoDistance(ll, v) * R);
		}
		return best;
	}
	// click tolerance: a base distance, or ~18 screen pixels at the current zoom, whichever is bigger
	function pxKm(screenXY, px) {
		const t = d3.zoomTransform(svg.node());
		const a = proj.invert(t.invert(screenXY)), b = proj.invert(t.invert([screenXY[0] + px, screenXY[1]]));
		return a && b ? d3.geoDistance(a, b) * R : 0;
	}
	const BASE_TOL = { rivers: 60, lakes: 40, deserts: 80, seas: 60, mountains: 80 };

	// ---------- state & views ----------
	const S = { screen: 'type', type: 'rivers', mode: 'learn', fullSet: [], queue: [], idx: 0, results: [], answered: false, isRedo: false };
	function show(screen) {
		S.screen = screen;
		$('#step-setup').hidden = screen !== 'type';
		$('#step-play').hidden = screen !== 'play';
		$('#step-summary').hidden = screen !== 'summary';
		$('#step-stats').hidden = screen !== 'stats';
		$('#step-ql').hidden = screen !== 'ql' && screen !== 'daily';   // Daily is Quick Learn's other page
		$('#main-tabs').hidden = !(screen === 'type' || screen === 'stats' || screen === 'ql' || screen === 'daily');
		document.querySelectorAll('#main-tabs .tab').forEach(t => t.classList.toggle('active',
			t.dataset.view === screen && (screen !== 'type' || t.dataset.type === S.type)));
	}
	document.querySelectorAll('#main-tabs .tab').forEach(t => t.addEventListener('click', () => {
		if (t.dataset.view === 'type') openType(t.dataset.type);
		else if (t.dataset.view === 'ql' || t.dataset.view === 'daily') openQL(t.dataset.view);
		else openStats();
	}));

	// ---------- type (setup) screen ----------
	function poolFor(t) {
		const st = tset(t);
		return ofType(t).filter(it => (st.region === 'all' || it.region === st.region) && kindMatch(it, TYPE[t].kinds ? st.kind : 'all')
			&& (st.pool === 'all' || (st.pool === 'learned') === isLearned(it.id)));
	}
	function setSeg(group, val) { document.querySelectorAll(`.seg[data-group="${group}"] .seg-btn`).forEach(b => b.classList.toggle('active', b.dataset.val === val)); }
	function openType(t) {
		S.type = t; settings.lastType = t; saveSettings();
		show('type');
		const T = TYPE[t], st = tset(t), all = ofType(t);
		$('#type-title').innerHTML = `<span class="swatch" style="background:${T.color}"></span>${esc(T.label)}`;
		$('#type-intro').textContent = `${T.intro} ${all.length} in all.`;
		const learned = all.filter(i => isLearned(i.id)).length;
		$('#type-progress-fill').style.width = (100 * learned / all.length) + '%';
		$('#type-progress-text').textContent = `${learned} of ${all.length} learned`;
		const regions = REGIONS.filter(r => all.some(i => i.region === r));
		if (st.region !== 'all' && !regions.includes(st.region)) st.region = 'all';
		$('#region-chips').innerHTML = ['all', ...regions].map(r => `<button class="chip${st.region === r ? ' active' : ''}" data-r="${esc(r)}">${r === 'all' ? 'Whole world' : esc(r)}</button>`).join('');
		$('#kind-label').hidden = $('#kind-seg').hidden = !T.kinds;
		$('#kind-seg').innerHTML = (T.kinds || []).map(([v, l]) => `<button class="seg-btn${st.kind === v ? ' active' : ''}" data-val="${v}">${l}</button>`).join('');
		setSeg('count', st.count); setSeg('pool', st.pool); setSeg('mode', st.mode);
		updateSummary();
		renderBrowse();
		$('#sidebar').scrollTop = 0;
	}
	function updateSummary() {
		const st = tset(S.type), pool = poolFor(S.type);
		const n = st.count === 'all' ? pool.length : Math.min(+st.count, pool.length);
		const modeTxt = { learn: 'name each one (multiple choice)', test: 'type each name', click: 'find each one on the map' }[st.mode];
		$('#setup-summary').textContent = pool.length ? `${n} ${n === 1 ? 'landmark' : 'landmarks'} · ${modeTxt}` : 'Nothing matches — try another region or pool.';
		$('#start-btn').disabled = !pool.length;
	}
	$('#region-chips').addEventListener('click', e => { const b = e.target.closest('.chip'); if (!b) return; tset(S.type).region = b.dataset.r; saveSettings(); openType(S.type); });
	document.querySelectorAll('#step-setup .seg').forEach(seg => seg.addEventListener('click', e => {
		const b = e.target.closest('.seg-btn'); if (!b) return;
		const g = seg.dataset.group; tset(S.type)[g] = b.dataset.val; saveSettings();
		seg.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('active', x === b));
		updateSummary(); if (g !== 'mode' && g !== 'count') renderBrowse();
	}));

	function renderBrowse() {
		currentRender = renderBrowse; S.mapItem = null;
		baseMap();
		const T = TYPE[S.type], pool = new Set(poolFor(S.type).map(i => i.id));
		const items = ofType(S.type).filter(i => !i.isPoint).concat(ofType(S.type).filter(i => i.isPoint));
		const color = d => pool.has(d.id) ? (isLearned(d.id) ? '#3ddc84' : T.color) : 'rgba(200,190,220,0.25)';
		const { shapes, hits } = drawItems(items, 'browse', color);
		const tip = (ev, d) => { showTip(ev, `${d.name} · ${kindWord(d)}${isLearned(d.id) ? '  ✓ learned' : ''}`); shapes.classed('hover', x => x.id === d.id); };
		const off = () => { hideTip(); shapes.classed('hover', false); };
		[shapes, hits].forEach(s => s.on('mousemove', tip).on('mouseleave', off).on('click', tip));
		onZoomCb = rescalePeaks;
		const st = tset(S.type);
		if (st.region !== 'all') zoomTo(ITEMS.filter(i => pool.has(i.id)), 0, 4);
		$('#map-help').textContent = 'Hover a landmark to see its name · scroll to zoom';
	}

	// ---------- play ----------
	$('#start-btn').addEventListener('click', () => {
		const st = tset(S.type), pool = shuffle(poolFor(S.type));
		const n = st.count === 'all' ? pool.length : Math.min(+st.count, pool.length);
		S.mode = st.mode; S.isRedo = false;
		startRound(pool.slice(0, n));
	});
	function startRound(list) {
		S.fullSet = list.map(i => i.id); S.queue = S.fullSet.slice(); S.idx = 0; S.results = [];
		show('play'); renderPlay();
	}
	function distractors(it, n) {
		const same = ITEMS.filter(x => x.group === it.group && x.id !== it.id && x.isPoint === it.isPoint);
		const near = shuffle(same.filter(x => x.region === it.region)), far = shuffle(same.filter(x => x.region !== it.region));
		return near.slice(0, Math.min(2, near.length)).concat(far).concat(near.slice(2)).slice(0, n);
	}
	function promptFor(it, revealed, mode) {
		const w = kindWord(it), reg = it.region === 'Oceans' ? '' : ` <span class="muted">· ${esc(it.region)}</span>`;
		if (mode === 'click') return revealed ? `<strong>${esc(it.name)}</strong>${reg}` : `Find the ${esc(w)}: <strong>${esc(it.name)}</strong>`;
		return revealed ? `This ${esc(w)} is <strong>${esc(it.name)}</strong>${reg}${it.elev ? ` <span class="muted">· ${it.elev.toLocaleString()} m</span>` : ''}`
			: `Name this ${esc(w)}${reg}`;
	}
	const answerLine = it => `<span class="answer">${esc(it.name)}</span>${it.elev ? ` <span class="muted">(${it.elev.toLocaleString()} m)</span>` : ''}`;
	// the map for one question: the type's other landmarks faint, this one bright (hidden in Find-it mode until answered)
	function renderQuestionMap(it, revealed, mode, clickCb) {
		const same = S.mapItem === it.id;
		S.mapItem = it.id;
		currentRender = () => { S.mapItem = null; renderQuestionMap(it, revealed, mode, clickCb); };
		baseMap(same);
		const T = TYPE[it.group];
		const others = ofType(it.group).filter(x => x.id !== it.id && (mode === 'click' || x.isPoint === it.isPoint));
		const ctx = drawItems(others, 'ctx', () => mode === 'click' ? 'rgba(220,210,240,0.45)' : 'rgba(200,190,220,0.18)');
		const showTarget = mode !== 'click' || revealed;
		let tgt = null;
		if (showTarget) tgt = drawItems([it], 'target' + (revealed && S.lastOk === false && mode === 'click' ? ' missed' : ''), () => '#ffd23d');
		onZoomCb = rescalePeaks;
		if (mode === 'click' && !revealed) {
			svg.on('click.find', ev => { if (ev.defaultPrevented) return; clickCb && clickCb(d3.pointer(ev, svg.node())); });
			$('#map-help').textContent = 'Click where it is · scroll or pinch to zoom';
			const st = tset(it.group);
			if (st.region !== 'all') zoomTo(ofType(it.group).filter(x => x.region === st.region), 0, 4);
		} else {
			if (!same || mode === 'click') zoomTo([it], 650, it.isPoint ? 6 : 10);
			$('#map-help').textContent = 'Scroll to zoom · drag to pan';
			if (revealed && tgt) {
				const label = it.isPoint ? proj(it.geom.coordinates) : path.centroid(it.feature);
				if (label && isFinite(label[0])) mapG.append('text').attr('class', 'lm-label').attr('x', label[0]).attr('y', label[1] - 10).text(it.name);
			}
		}
		if (S.clickMark && mode === 'click' && revealed) {
			const p = proj(S.clickMark);
			if (p) mapG.append('circle').attr('class', 'click-mark').attr('cx', p[0]).attr('cy', p[1]).attr('r', 5);
		}
		return T;
	}

	function renderPlay() {
		const id = S.queue[S.idx], it = byId[id], mode = S.mode;
		S.answered = false;
		$('#play-label').textContent = `${TYPE[it.group].label} · ${{ learn: 'Learn', test: 'Test', click: 'Find it' }[mode]}${S.isRedo ? ' · redo' : ''}`;
		$('#play-progress').textContent = `${S.idx + 1} / ${S.queue.length}`;
		$('#play-score').textContent = `${S.results.filter(r => r.ok === true).length} right`;
		$('#qbar-fill').style.width = (100 * S.idx / S.queue.length) + '%';
		$('#play-prompt').innerHTML = promptFor(it, S.answered, mode);
		$('#learn-ui').hidden = mode !== 'learn'; $('#test-ui').hidden = mode !== 'test'; $('#click-ui').hidden = mode !== 'click';
		$('#play-feedback').className = 'feedback'; $('#play-feedback').innerHTML = '';
		$('#next-btn').hidden = true;
		S.answered = false; S.clickMark = null; S.lastOk = null;
		if (mode === 'learn') {
			const opts = shuffle([it, ...distractors(it, 3)]);
			$('#mc-options').innerHTML = opts.map((o, i) => `<button class="mc-option" data-id="${o.id}"><span class="num">${i + 1}</span>${esc(o.name)}</button>`).join('');
			$('#mc-options').querySelectorAll('.mc-option').forEach(b => b.addEventListener('click', () => answerMC(b.dataset.id)));
			$('#key-hint').textContent = 'Number keys to answer, Enter for next.';
		} else if (mode === 'test') {
			const inp = $('#test-input'); inp.value = ''; inp.disabled = false; inp.className = '';
			$('#test-submit').disabled = $('#test-giveup').disabled = false;
			setTimeout(() => inp.focus({ preventScroll: true }), 0);
			$('#key-hint').textContent = 'Enter to guess, Enter again for next. “River”, “Lake”, “Mountains”… are optional.';
		} else {
			$('#click-giveup').disabled = false;
			$('#key-hint').textContent = 'Zoom in for small ones — the closer you zoom, the more exact it gets.';
		}
		renderQuestionMap(it, false, mode, answerClick);
	}
	function finish(ok, note, extra) {
		const it = byId[S.queue[S.idx]];
		S.answered = true; S.lastOk = ok;
		S.results.push(Object.assign({ id: it.id, ok }, extra || {}));
		record(it.id, S.mode === 'learn' ? 'learn' : 'test', ok);
		const fb = $('#play-feedback');
		fb.className = 'feedback ' + (Typo.fb(ok));
		fb.innerHTML = (ok === 'near' ? `≈ Almost — it's ${answerLine(it)}` : ok ? `✓ Correct — ${answerLine(it)}` : `✗ It's ${answerLine(it)}`) + (note ? `<span class="note">${note}</span>` : '');
		$('#play-prompt').innerHTML = promptFor(it, true, S.mode);
		$('#play-score').textContent = `${S.results.filter(r => r.ok === true).length} right`;
		const nb = $('#next-btn'); nb.hidden = false; nb.innerHTML = S.idx + 1 < S.queue.length ? 'Next &rarr;' : 'See results &rarr;';
		setTimeout(() => nb.focus({ preventScroll: true }), 0);
		renderQuestionMap(it, true, S.mode);
	}
	function answerMC(pick) {
		if (S.answered) return;
		const it = byId[S.queue[S.idx]], ok = pick === it.id;
		$('#mc-options').querySelectorAll('.mc-option').forEach(b => {
			b.disabled = true;
			if (b.dataset.id === it.id) b.classList.add('correct'); else if (b.dataset.id === pick) b.classList.add('wrong');
		});
		const o = byId[pick];
		finish(ok, ok ? '' : `${esc(o.name)} is ${o.region === 'Oceans' ? 'an ocean' : 'in ' + esc(o.region)} — shown in yellow is ${esc(it.name)}.`, { yours: ok ? '' : o.name });
	}
	function answerTyped(giveUp) {
		if (S.answered) return;
		const inp = $('#test-input'), val = inp.value.trim();
		if (!giveUp && !val) { inp.focus(); return; }
		const it = byId[S.queue[S.idx]], r = giveUp ? { ok: false } : checkTyped(it, val);
		inp.disabled = true; $('#test-submit').disabled = $('#test-giveup').disabled = true;
		inp.className = Typo.fb(r.ok);
		const alsoOk = (it.alts || []).length ? ` Also accepted: ${it.alts.map(esc).join(', ')}.` : '';
		finish(r.ok, (r.ok === 'near' ? Typo.note(val) : !r.ok && !giveUp ? (r.close ? `So close — check the spelling (“${esc(val)}”).` : `You typed “${esc(val)}”.`) : '') + (r.ok ? '' : alsoOk), { yours: giveUp ? '' : val });
	}
	function answerClick(xy, giveUp) {
		if (S.answered) return;
		const it = byId[S.queue[S.idx]];
		if (giveUp) { $('#click-giveup').disabled = true; return finish(false, 'Here it is.', {}); }
		const t = d3.zoomTransform(svg.node()), ll = proj.invert(t.invert(xy));
		if (!ll) return;
		S.clickMark = ll;
		const tol = Math.max(BASE_TOL[it.group] * (it.isPoint ? 1.5 : 1), pxKm(xy, 18));
		const d = distKm(it, ll), ok = d <= tol;
		let note = '';
		if (!ok) {
			const hit = ofType(it.group).filter(x => x.id !== it.id).map(x => [x, distKm(x, ll)]).filter(([x, dd]) => dd <= tol).sort((a, b) => a[1] - b[1])[0];
			note = (hit ? `That's the ${esc(hit[0].name)}. ` : '') + `You were about ${Math.round(d).toLocaleString()} km away.`;
		}
		$('#click-giveup').disabled = true;
		finish(ok, note, { yours: ok ? '' : `${Math.round(d).toLocaleString()} km off` });
	}
	$('#test-submit').addEventListener('click', () => answerTyped(false));
	$('#test-giveup').addEventListener('click', () => answerTyped(true));
	$('#click-giveup').addEventListener('click', () => answerClick(null, true));
	$('#test-input').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); answerTyped(false); } });
	$('#next-btn').addEventListener('click', next);
	window.addSkip($('#next-btn'), () => {
		if (S.answered) return;
		S.queue = S.queue.filter((_, i) => i !== S.idx);
		if (S.idx < S.queue.length) renderPlay(); else if (S.results.length) showSummary(); else openType(S.type);
	});
	function next() {
		if (!S.answered) return;
		S.idx++;
		if (S.idx >= S.queue.length) return showSummary();
		S.answered = false; renderPlay();
	}
	document.addEventListener('keydown', e => {
		if (S.screen !== 'play') return;
		if (e.key === 'Enter' && S.answered && !e.repeat && document.activeElement !== $('#next-btn')) { e.preventDefault(); next(); return; }
		if (S.mode === 'learn' && !S.answered && /^[1-9]$/.test(e.key)) { const b = $('#mc-options').querySelectorAll('.mc-option')[+e.key - 1]; if (b) b.click(); }
	});
	$('#exit-play').addEventListener('click', () => {
		if (!S.results.length) return openType(S.type);
		window.askUser('Leave this round? Answers so far are already saved.').then(y => { if (y) openType(S.type); });
	});

	function showSummary() {
		show('summary');
		const right = S.results.filter(r => r.ok === true).length, n = Typo.counted(S.results);
		$('#summary-score').innerHTML = `${right} / ${n}<small>${Math.round(100 * right / Math.max(n, 1))}%${Typo.tail(S.results)}</small>`;
		const missed = S.results.filter(r => !r.ok);
		$('#redo-btn').hidden = !missed.length;
		$('#summary-list').innerHTML = S.results.map(r => `<li class="${Typo.cls(r.ok)}" data-id="${r.id}"><span>${esc(byId[r.id].name)}${r.yours ? `<span class="yours">${esc(r.yours)}</span>` : ''}</span><span class="res">${Typo.sym(r.ok)}</span></li>`).join('');
		$('#summary-list').querySelectorAll('li').forEach(li => li.addEventListener('click', () => {
			const it = byId[li.dataset.id]; S.lastOk = null; S.clickMark = null; renderQuestionMap(it, true, 'learn');
		}));
		S.mapItem = null;
		currentRender = () => { baseMap(); const { shapes } = drawItems(S.results.map(r => byId[r.id]), 'summary', d => Typo.color(S.results.find(r => r.id === d.id).ok)); onZoomCb = rescalePeaks; shapes.on('mousemove', (ev, d) => showTip(ev, d.name)).on('mouseleave', hideTip); };
		currentRender();
		$('#sidebar').scrollTop = 0;
	}
	$('#redo-btn').addEventListener('click', () => { const m = S.results.filter(r => !r.ok).map(r => byId[r.id]); S.isRedo = true; startRound(shuffle(m)); });
	$('#replay-btn').addEventListener('click', () => { S.isRedo = false; startRound(shuffle(S.fullSet.map(id => byId[id]))); });
	$('#exit-btn').addEventListener('click', () => openType(S.type));

	// ---------- my progress ----------
	function openStats() {
		show('stats');
		const total = ITEMS.length, learned = ITEMS.filter(i => isLearned(i.id)).length, practiced = ITEMS.filter(i => progress[i.id]).length;
		$('#stats-overall').innerHTML = `<strong>${learned}</strong> of ${total} landmarks learned · ${practiced} practiced`;
		$('#stats-types').innerHTML = TYPES.map(T => {
			const all = ofType(T.key), l = all.filter(i => isLearned(i.id)).length;
			return `<div class="type-stat"><span><span class="swatch" style="background:${T.color}"></span>${esc(T.label)}</span><span class="muted">${l} / ${all.length}</span></div>
				<div class="progress-bar"><div style="width:${100 * l / all.length}%;height:100%;background:var(--good)"></div></div>`;
		}).join('');
		$('#stats-list').innerHTML = TYPES.map(T => {
			const rows = ofType(T.key).map(it => {
				const p = progress[it.id];
				const st = p ? `${p.learnRight || 0}/${p.learnN || 0} learn · ${p.testRight || 0}/${p.testN || 0} test` : 'not practiced';
				return `<div class="stat-row" data-id="${it.id}"><span class="stat-name">${isLearned(it.id) ? '✓ ' : ''}${esc(it.name)} <span class="muted">· ${esc(kindWord(it))}</span></span><span class="muted stat-nums">${st}</span></div>`;
			}).join('');
			return `<section class="panel stat-group"><h2 class="stat-head"><span><span class="swatch" style="background:${T.color}"></span>${esc(T.label)}</span></h2>${rows}</section>`;
		}).join('');
		$('#stats-list').querySelectorAll('.stat-row').forEach(r => r.addEventListener('click', () => { S.lastOk = null; S.clickMark = null; renderQuestionMap(byId[r.dataset.id], true, 'learn'); }));
		S.mapItem = null;
		currentRender = () => {
			baseMap();
			const color = d => isLearned(d.id) ? '#3ddc84' : progress[d.id] ? '#4fb3ff' : 'rgba(200,190,220,0.3)';
			const items = ITEMS.filter(i => !i.isPoint && i.kind !== 'Ocean').concat(ITEMS.filter(i => i.isPoint));
			const { shapes, hits } = drawItems(items, 'stats', color);
			onZoomCb = rescalePeaks;
			[shapes, hits].forEach(s => s.on('mousemove', (ev, d) => showTip(ev, `${d.name}${isLearned(d.id) ? ' ✓ learned' : progress[d.id] ? ' · practiced' : ''}`)).on('mouseleave', hideTip)
				.on('click', (ev, d) => { const row = $(`.stat-row[data-id="${d.id}"]`); if (row) { row.scrollIntoView({ block: 'center' }); row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 1200); } }));
			$('#map-help').textContent = 'Click a landmark to find it in the list';
		};
		currentRender();
		$('#sidebar').scrollTop = 0;
	}
	$('#progress-reset').addEventListener('click', () => {
		window.askUser('Reset your Play progress (learned marks and counts)? Quick Learn levels are kept.').then(y => { if (y) { progress = {}; saveProgress(); openStats(); } });
	});

	// ---------- quick learn ----------
	function renderLevelMap(levelOf, upNext, K) {
		currentRender = () => renderLevelMap(levelOf, upNext, K); S.mapItem = null;
		baseMap();
		const items = ITEMS.filter(i => !i.isPoint && i.kind !== 'Ocean').concat(ITEMS.filter(i => i.isPoint));
		const color = d => upNext.has(d.id) ? K.UP_NEXT_COLOR : levelOf(d.id) ? K.LEVEL_COLORS[levelOf(d.id)] : 'rgba(200,190,220,0.25)';
		const { shapes, hits } = drawItems(items, 'levels', color);
		onZoomCb = rescalePeaks;
		const lvl = l => l === 0 ? 'not started' : l >= K.MAX ? 'mastered' : 'level ' + l;
		[shapes, hits].forEach(s => s.on('mousemove', (ev, d) => showTip(ev, `${d.name} — ${upNext.has(d.id) ? 'up next' : lvl(levelOf(d.id))}`)).on('mouseleave', hideTip));
		$('#map-help').textContent = 'Colored by Quick Learn level · pink = up next';
	}
	const QL = window.QuickLearn({
		daily: { noun: 'landmark' },
		root: $('#step-ql'),
		storageKey: 'landmarksTrainer.quicklearn.v1',
		allIds: ITEMS.map(i => i.id),
		exists: id => !!byId[id],
		paths: [
			{ id: 'types', label: 'Type by type', note: 'One landmark type at a time, biggest first, then the next type.',
				options: [{ key: 'start', label: 'Start with', choices: TYPES.map(t => [t.key, t.label]) }] },
			{ id: 'one', label: 'One type', note: 'Only this type, biggest first.',
				options: [{ key: 'type', label: 'Type', choices: TYPES.map(t => [t.key, t.label]) }] },
			{ id: 'mixed', label: 'Biggest overall', note: 'The best-known landmarks of every type, interleaved.' }
		],
		defaultPath: { id: 'types', opts: { start: 'rivers', type: 'rivers' } },
		pathOrder: p => {
			if (p.id === 'one') return ofType(p.opts.type || 'rivers').map(i => i.id);
			if (p.id === 'mixed') {
				const lists = TYPES.map(t => ofType(t.key)), out = [];
				for (let i = 0; out.length < ITEMS.length; i++) lists.forEach(l => { if (l[i]) out.push(l[i].id); });
				return out;
			}
			const i = Math.max(0, TYPES.findIndex(t => t.key === p.opts.start));
			return TYPES.slice(i).concat(TYPES.slice(0, i)).flatMap(t => ofType(t.key).map(x => x.id));
		},
		reviewGroups: { label: 'Types', groups: TYPES.map(t => ({ key: t.key, label: t.label, color: t.color })), of: id => byId[id].group },
		title: id => byId[id].name,
		answerText: id => byId[id].name,
		feedbackAnswer: id => answerLine(byId[id]),
		studyHTML: id => { const it = byId[id]; return `<div class="ql-study-q">This ${esc(kindWord(it))}${it.region === 'Oceans' ? '' : ' in ' + esc(it.region)} is</div><div class="ql-study-a">${esc(it.name)}</div>`
			+ (it.elev ? `<div class="ql-study-extra">${it.elev.toLocaleString()} m high</div>` : '')
			+ ((it.alts || []).length ? `<div class="ql-study-extra">Also accepted: ${it.alts.map(esc).join(', ')}</div>` : ''); },
		promptHTML: (id, revealed) => promptFor(byId[id], revealed, 'learn'),
		mcOptions: id => { const it = byId[id]; return shuffle([it, ...distractors(it, 3)]).map(o => ({ label: o.name, ok: o.id === id, note: o.id === id ? '' : `${esc(o.name)} is ${o.region === 'Oceans' ? 'an ocean' : 'in ' + esc(o.region)}.` })); },
		checkTyped: (id, v) => checkTyped(byId[id], v),
		placeholder: () => 'Type the name',
		record, isLearned,
		getProgress: () => JSON.stringify(progress),
		setProgress: str => { progress = JSON.parse(str); saveProgress(); },
		renderItem: (id, revealed) => { S.lastOk = null; S.clickMark = null; renderQuestionMap(byId[id], revealed, 'learn'); $('#map-help').textContent = 'The highlighted landmark is the question · scroll to zoom'; },
		renderHome: renderLevelMap,
		setTabsVisible: v => { $('#main-tabs').hidden = !v; },
		settingsNote: 'Every type is included; limit reviews to some types with the Types switches.'
	});
	function openQL(page) { show(page); QL.open(page); $('#sidebar').scrollTop = 0; }

	// ---------- start ----------
	openType(TYPE[settings.lastType] ? settings.lastType : 'rivers');
	window.addEventListener('storage', e => { if (e.key === PKEY) { try { progress = JSON.parse(e.newValue) || {}; } catch (x) { } } });
	openQL('daily');
})();
