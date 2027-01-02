/* World Cities Trainer — built on the World Capitals Trainer engine */
(function () {
	'use strict';

	// ---------- data ----------
	const ALL = window.COUNTRY_DATA.map(f => ({
		...f,
		feature: { type: 'Feature', id: f.id, properties: {}, geometry: { type: 'MultiPolygon', coordinates: f.geom } }
	}));
	const byId = Object.fromEntries(ALL.map(f => [f.id, f]));
	ALL.forEach(c => { c.area = d3.geoArea(c.feature); c.tiny = c.area < 2.5e-5; });
	const CITIES = window.CITY_DATA.filter(x => byId[x.country]);
	const byCity = Object.fromEntries(CITIES.map(x => [x.id, x]));
	const byCountry = {};
	CITIES.forEach(x => { x.ll = [x.lon, x.lat]; x.continent = byId[x.country].continent; (byCountry[x.country] = byCountry[x.country] || []).push(x); });
	Object.values(byCountry).forEach(l => l.sort((a, b) => a.rank - b.rank));
	const PLAYABLE = ALL.filter(c => c.playable && byCountry[c.id]).sort((a, b) => a.name.localeCompare(b.name));
	const CONTINENTS = ['Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania'];
	const CONT_COLORS = {
		'Africa': '#c9893f', 'Asia': '#b5525f', 'Europe': '#5b7fd1',
		'North America': '#4f9e74', 'South America': '#9a6fd0', 'Oceania': '#3fa7b5'
	};
	const cname = x => byId[x.country].name;
	const km = (a, b) => d3.geoDistance(a, b) * 6371;
	// a country's main landmass, plus any of its pieces that hold one of its cities (leaves out far-off islands)
	function homeShape(cid) {
		const c = byId[cid], cities = byCountry[cid] || [];
		const polys = c.geom.map(p => ({ type: 'Polygon', coordinates: p }));
		let best = polys[0], ba = -1;
		polys.forEach(p => { const a = d3.geoArea(p); if (a > ba) { ba = a; best = p; } });
		const keep = polys.filter(p => p === best || cities.some(x => d3.geoContains(p, x.ll)));
		return { type: 'MultiPolygon', coordinates: keep.map(p => p.coordinates) };
	}
	const HOME = {};
	const home = cid => HOME[cid] || (HOME[cid] = homeShape(cid));
	// how close a click must be in "Find it": grows with the size of the country
	function pinTolerance(cid) {
		const b = d3.geoBounds(home(cid));
		const diag = km(b[0], b[1]);
		return Math.round(Math.min(120, Math.max(20, diag * 0.035)));
	}
	const fmtPop = p => !p ? 'unknown' : p >= 1e6 ? (p / 1e6).toFixed(p >= 1e7 ? 0 : 1) + ' million' : Math.round(p / 1000) * 1000 >= 1000 ? (Math.round(p / 1000) * 1000).toLocaleString() : p.toLocaleString();
	const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
	const rankLine = x => (byCountry[x.country].length === 1 ? 'Biggest city' : x.rank === 1 ? 'Biggest city' : `${ordinal(x.rank)} biggest city`) + ` of ${cname(x)}`;

	// ---------- progress (localStorage) ----------
	const PKEY = 'citiesTrainer.progress.v1';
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
	const TRANSLIT = { 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss', 'ł': 'l', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ı': 'i', 'ħ': 'h', 'ŧ': 't' };
	const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[øæœßłđðþıħŧ]/g, c => TRANSLIT[c]);
	function norm(s) {
		return plain(s).replace(/&/g, 'and')
			.replace(/\bsaint\b/g, 'st').replace(/\bste\b/g, 'st').replace(/\bsankt\b/g, 'st')
			.replace(/[^a-z0-9]/g, '');
	}
	const CITY_FORMS = Typo.lazy(() => CITIES.flatMap(x => [x.name, ...(x.alts || [])].map(norm)));
	const COUNTRY_FORMS = Typo.lazy(() => ALL.flatMap(c => [c.name, ...(NAME_ALTS[c.id] || [])].map(s => norm(s.replace(/^the\s+/i, '')))));
	function matchAny(opts, input, all) {
		const g = norm(input);
		if (!g) return { ok: false, empty: true };
		const o = opts.map(norm);
		return Typo.grade(o, g, all);
	}
	// "City", "City, Country" and the city's other names all count
	function checkCity(x, input) {
		const cleaned = String(input).replace(new RegExp(',?\\s*' + cname(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$', 'i'), '');
		return matchAny([x.name, ...(x.alts || [])], cleaned, CITY_FORMS);
	}
	const NAME_ALTS = {
		USA: ['United States of America', 'USA', 'US', 'America'], GBR: ['UK', 'Great Britain', 'Britain', 'England'],
		CIV: ['Ivory Coast'], COD: ['DR Congo', 'DRC', 'Congo Kinshasa', 'Democratic Republic of Congo'],
		COG: ['Congo', 'Republic of Congo', 'Congo Brazzaville'], CZE: ['Czech Republic'], CPV: ['Cape Verde'],
		SWZ: ['Swaziland'], MKD: ['Macedonia'], MMR: ['Burma'], TLS: ['East Timor'], KOR: ['Korea', 'Republic of Korea'],
		PRK: ['DPRK'], FSM: ['Micronesia'], VAT: ['Vatican City', 'Holy See'], PSX: ['Palestinian Territories', 'State of Palestine'],
		STP: ['Sao Tome'], TUR: ['Turkiye'], NLD: ['Holland'], ARE: ['UAE', 'Emirates'], CAF: ['CAR'], BIH: ['Bosnia'],
		TTO: ['Trinidad'], ATG: ['Antigua'], KNA: ['St Kitts'], VCT: ['St Vincent'], VNM: ['Viet Nam'], LAO: ['Lao'],
		RUS: ['Russian Federation'], BRN: ['Brunei Darussalam'], GNB: ['Guinea Bissau'], PNG: ['Papua'], TWN: ['Republic of China'],
		BHS: ['Bahamas'], GMB: ['Gambia'], CHN: ["People's Republic of China", 'PRC']
	};
	const checkCountry = (cid, input) => matchAny([byId[cid].name, ...(NAME_ALTS[cid] || [])].map(s => s.replace(/^the\s+/i, '')),
		String(input).replace(/^\s*the\s+/i, ''), COUNTRY_FORMS);
	const segVal = g => { const b = document.querySelector(`.seg[data-group="${g}"] .seg-btn.active`); return b ? b.dataset.val : null; };

	// ---------- settings ----------
	const SKEY = 'citiesTrainer.settings.v1';
	const S = Object.assign({ sel: 'continent', continent: null, countries: [], randomCount: '10', perCountry: '6', pool: 'all', question: 'name', mode: 'learn' },
		(() => { try { return JSON.parse(localStorage.getItem(SKEY)) || {}; } catch (e) { return {}; } })());
	S.countries = new Set(S.countries || []);
	const saveSettings = () => localStorage.setItem(SKEY, JSON.stringify({ sel: S.sel, continent: S.continent, countries: [...S.countries],
		randomCount: S.randomCount, perCountry: S.perCountry, pool: S.pool, question: S.question, mode: S.mode }));
	const G = { screen: 'setup', fullSet: [], queue: [], idx: 0, results: [], answered: false, roundLabel: '', opts: [] };

	// ---------- map ----------
	const svg = d3.select('#map');
	const tooltip = $('#map-tooltip');
	let zoom = null, mapG = null, currentRender = null, zoomK = 1;
	const dotSizers = [];
	function mapSize() { const r = $('#mapcontainer').getBoundingClientRect(); return [Math.max(r.width, 200), Math.max(r.height, 200)]; }
	function setupZoom(minK, maxK) {
		zoom = d3.zoom().scaleExtent([minK, maxK]).on('zoom', ev => {
			mapG.attr('transform', ev.transform); zoomK = ev.transform.k;
			dotSizers.forEach(f => f(zoomK));
		});
		svg.call(zoom).on('dblclick.zoom', null);
		zoomK = 1;
		svg.call(zoom.transform, d3.zoomIdentity);
	}
	function showTip(ev, text) {
		const r = $('#mapcontainer').getBoundingClientRect();
		tooltip.hidden = false; tooltip.textContent = text;
		tooltip.style.left = (ev.clientX - r.left + 12) + 'px';
		tooltip.style.top = (ev.clientY - r.top + 12) + 'px';
	}
	const hideTip = () => { tooltip.hidden = true; };
	function startMap(proj) {
		const [w, h] = mapSize();
		svg.attr('viewBox', `0 0 ${w} ${h}`).selectAll('*').remove();
		svg.on('click.pin', null).classed('pinning', false);
		hideTip(); dotSizers.length = 0;
		const path = d3.geoPath(proj);
		mapG = svg.append('g');
		mapG.append('path').attr('class', 'sphere').attr('d', path({ type: 'Sphere' }));
		mapG.append('path').attr('class', 'graticule').attr('d', path(d3.geoGraticule10()));
		return path;
	}
	// dots keep the same size on screen as you zoom
	function dots(sel, r) {
		const f = k => sel.attr('r', d => (typeof r === 'function' ? r(d) : r) / Math.sqrt(k) + 0.4 / k);
		dotSizers.push(f); f(zoomK); return sel;
	}
	const worldProj = () => { const [w, h] = mapSize(); return d3.geoNaturalEarth1().fitExtent([[10, 10], [w - 10, h - 10]], { type: 'Sphere' }); };

	// world map for choosing what to study
	function renderSetupMap() {
		currentRender = renderSetupMap;
		const proj = worldProj(), path = startMap(proj);
		const chosen = new Set(buildSet().ids.map(id => byCity[id].country));
		const fill = c => !c.playable || !byCountry[c.id] ? '#2a1238'
			: chosen.has(c.id) ? CONT_COLORS[c.continent] : S.sel === 'continent' && !S.continent ? CONT_COLORS[c.continent] : 'var(--land)';
		const click = (ev, c) => {
			if (!c.playable || !byCountry[c.id]) return;
			if (S.sel === 'countries') { S.countries.has(c.id) ? S.countries.delete(c.id) : S.countries.add(c.id); renderCountryList(); }
			else { S.sel = 'continent'; S.continent = c.continent; showSel(); }
			saveSettings(); updateSetup();
		};
		mapG.append('g').selectAll('path').data(ALL).join('path').attr('class', c => 'country' + (c.playable ? ' clickable' : ''))
			.attr('d', c => path(c.feature)).attr('fill', fill).attr('opacity', c => S.sel === 'continent' && !S.continent ? 0.75 : 1)
			.on('mousemove', (ev, c) => showTip(ev, c.playable ? `${c.name}${byCountry[c.id] ? ` — ${byCountry[c.id].length} cit${byCountry[c.id].length === 1 ? 'y' : 'ies'}` : ''}` : c.name))
			.on('mouseleave', hideTip).on('click', click);
		const shown = CITIES.filter(x => x.rank <= +S.perCountry);
		dots(mapG.append('g').selectAll('circle').data(shown).join('circle').attr('class', 'city-dot')
			.attr('cx', x => proj(x.ll)[0]).attr('cy', x => proj(x.ll)[1])
			.classed('dim', x => chosen.size && !chosen.has(x.country))
			.on('mousemove', (ev, x) => showTip(ev, `${x.name}, ${cname(x)}`)).on('mouseleave', hideTip)
			.on('click', (ev, x) => click(ev, byId[x.country])), x => x.rank === 1 ? 2.6 : 1.8);
		setupZoom(1, 60);
		$('#map-help').textContent = 'Scroll to zoom · drag to pan · hover for names';
	}

	// zoomed view of one city's country. opts: { revealed, question: 'name'|'pin'|'country', pinned: [lon,lat] }
	function renderCity(x, o = {}) {
		currentRender = () => renderCity(x, o);
		const [w, h] = mapSize();
		const worldView = o.question === 'country' && !o.revealed;
		let proj;
		if (worldView) proj = d3.geoNaturalEarth1().rotate([-x.lon, 0]).fitExtent([[10, 10], [w - 10, h - 10]], { type: 'Sphere' });
		else {
			const pad = Math.min(60, Math.min(w, h) * 0.12);
			const fit = { type: 'GeometryCollection', geometries: [home(x.country), { type: 'MultiPoint', coordinates: byCountry[x.country].map(c => c.ll) },
				d3.geoCircle().center(x.ll).radius(byId[x.country].tiny ? 1.2 : 0.5)()] };
			if (o.pinned) fit.geometries.push({ type: 'Point', coordinates: o.pinned });
			proj = d3.geoNaturalEarth1().rotate([-x.lon, 0]).fitExtent([[pad, pad], [w - pad, h - pad]], fit);
		}
		const path = startMap(proj);
		const target = byId[x.country];
		const showTarget = o.revealed || o.question === 'name';
		const outline = !worldView;
		mapG.append('g').selectAll('path').data(ALL).join('path').attr('class', 'country')
			.attr('d', c => path(c.feature))
			.attr('fill', c => c.id === x.country && outline ? 'var(--land-2)' : worldView ? 'var(--land)' : '#2a1238')
			.classed('target-country', c => c.id === x.country && outline)
			.on('mousemove', (ev, c) => { if (o.revealed || o.question !== 'country') showTip(ev, c.name); })
			.on('mouseleave', hideTip);
		if (outline) {
			// the country's other cities, faintly, for bearings (hidden while you're placing a city)
			const others = byCountry[x.country].filter(c => c.id !== x.id && (o.question !== 'pin' || o.revealed));
			dots(mapG.append('g').selectAll('circle').data(others).join('circle').attr('class', 'city-dot faint')
				.attr('cx', c => proj(c.ll)[0]).attr('cy', c => proj(c.ll)[1])
				.on('mousemove', (ev, c) => { if (o.revealed) showTip(ev, c.name); }).on('mouseleave', hideTip), 3);
			if (o.revealed) mapG.append('g').selectAll('text').data(others).join('text').attr('class', 'city-label faint')
				.attr('x', c => proj(c.ll)[0] + 6).attr('y', c => proj(c.ll)[1] + 4).text(c => c.name);
		}
		if (o.pinned) {
			const a = proj(o.pinned), b = proj(x.ll);
			mapG.append('line').attr('class', 'mini-line').attr('x1', a[0]).attr('y1', a[1]).attr('x2', b[0]).attr('y2', b[1]);
			dots(mapG.append('circle').attr('class', 'mini-pin-dot').attr('cx', a[0]).attr('cy', a[1]), 5);
		}
		if (showTarget) {
			const [cx, cy] = proj(x.ll);
			dots(mapG.append('circle').attr('class', 'cap-ring').attr('cx', cx).attr('cy', cy), 11);
			dots(mapG.append('circle').attr('class', 'cap-dot').attr('cx', cx).attr('cy', cy), 6);
			if (o.revealed) mapG.append('text').attr('class', 'city-label').attr('x', cx + 9).attr('y', cy - 8).text(x.name);
		}
		if (o.question === 'pin' && !o.revealed && o.onPin) {
			svg.classed('pinning', true);
			svg.on('click.pin', ev => {
				const ll = proj.invert(d3.pointer(ev, mapG.node()));
				if (ll && isFinite(ll[0])) o.onPin(ll);
			});
		}
		setupZoom(worldView ? 1 : 0.5, 60);
		$('#map-help').textContent = o.question === 'pin' && !o.revealed ? 'Click where the city is · scroll to zoom · drag to pan' : 'Scroll to zoom · drag to pan';
	}

	window.addEventListener('resize', () => { clearTimeout(window.__rz); window.__rz = setTimeout(() => currentRender && currentRender(), 150); });

	// ---------- setup ----------
	const chipsEl = $('#continent-chips');
	CONTINENTS.forEach(ct => {
		const b = document.createElement('button');
		b.className = 'chip'; b.dataset.cont = ct;
		b.innerHTML = `<span class="swatch" style="background:${CONT_COLORS[ct]}"></span>${ct}`;
		b.addEventListener('click', () => { S.continent = ct; saveSettings(); updateSetup(); });
		chipsEl.appendChild(b);
	});
	function showSel() {
		document.querySelectorAll('#select-tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.sel === S.sel));
		['continent', 'countries', 'random'].forEach(k => { $('#sel-' + k).hidden = S.sel !== k; });
	}
	$('#select-tabs').addEventListener('click', e => {
		const t = e.target.closest('.tab'); if (!t) return;
		S.sel = t.dataset.sel; showSel(); saveSettings(); updateSetup();
	});
	const listEl = $('#country-list');
	function renderCountryList() {
		const q = norm($('#country-search').value || '');
		listEl.innerHTML = '';
		CONTINENTS.forEach(ct => {
			const items = PLAYABLE.filter(c => c.continent === ct && (!q || norm(c.name).includes(q) || byCountry[c.id].some(x => norm(x.name).includes(q))));
			if (!items.length) return;
			const head = document.createElement('li'); head.className = 'group-head'; head.textContent = ct; listEl.appendChild(head);
			items.forEach(c => {
				const li = document.createElement('li');
				const n = byCountry[c.id].length, done = byCountry[c.id].filter(x => isLearned(x.id)).length;
				li.innerHTML = `<input type="checkbox" ${S.countries.has(c.id) ? 'checked' : ''} /> <span>${esc(c.name)}</span>
					<span class="cont">${done ? `<span class="learned-mark">${done}/</span>` : ''}${n} cit${n === 1 ? 'y' : 'ies'}</span>`;
				li.addEventListener('click', e => {
					if (e.target.tagName !== 'INPUT') li.querySelector('input').checked = !li.querySelector('input').checked;
					li.querySelector('input').checked ? S.countries.add(c.id) : S.countries.delete(c.id);
					saveSettings(); updateSetup();
				});
				listEl.appendChild(li);
			});
		});
	}
	$('#country-search').addEventListener('input', renderCountryList);
	$('#countries-clear').addEventListener('click', () => { S.countries.clear(); saveSettings(); renderCountryList(); updateSetup(); });
	$('#countries-all-visible').addEventListener('click', () => {
		listEl.querySelectorAll('li:not(.group-head)').forEach(li => { li.querySelector('input').checked = true; });
		const q = norm($('#country-search').value || '');
		PLAYABLE.filter(c => !q || norm(c.name).includes(q) || byCountry[c.id].some(x => norm(x.name).includes(q))).forEach(c => S.countries.add(c.id));
		saveSettings(); updateSetup();
	});
	// segmented buttons
	const SEG_KEYS = { 'random-count': 'randomCount', 'per-country': 'perCountry', pool: 'pool', question: 'question', 'play-mode': 'mode' };
	document.querySelectorAll('.seg[data-group]').forEach(box => {
		const key = SEG_KEYS[box.dataset.group]; if (!key) return;
		box.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === String(S[key])));
		box.addEventListener('click', ev => {
			const b = ev.target.closest('.seg-btn'); if (!b) return;
			box.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('active', x === b));
			S[key] = b.dataset.val; saveSettings(); updateSetup();
		});
	});

	function buildSet() {
		const per = +S.perCountry;
		let pool = CITIES.filter(x => x.rank <= per);
		if (S.pool === 'learned') pool = pool.filter(x => isLearned(x.id));
		if (S.pool === 'unlearned') pool = pool.filter(x => !isLearned(x.id));
		const perTxt = per === 1 ? 'biggest cities' : per === 3 ? 'top 3 cities' : 'all cities';
		if (S.sel === 'continent') {
			if (!S.continent) return { ids: [], label: '' };
			return { ids: pool.filter(x => x.continent === S.continent).map(x => x.id), label: `${S.continent} · ${perTxt}` };
		}
		if (S.sel === 'countries') {
			const ids = pool.filter(x => S.countries.has(x.country)).map(x => x.id);
			const names = [...S.countries].map(id => byId[id].name);
			return { ids, label: names.length === 1 ? names[0] : `${names.length} countries` };
		}
		return { ids: shuffle(pool).slice(0, +S.randomCount).map(x => x.id), label: `Random ${S.randomCount}` };
	}
	function updateSetup() {
		chipsEl.querySelectorAll('.chip').forEach(b => b.classList.toggle('active', b.dataset.cont === S.continent));
		$('#answer-row').hidden = S.question === 'pin';
		$('#pin-hint').hidden = S.question !== 'pin';
		const r = buildSet();
		const n = S.sel === 'random' ? Math.min(+S.randomCount, r.ids.length) : r.ids.length;
		$('#setup-summary').textContent = n ? `${n} cit${n === 1 ? 'y' : 'ies'} · ${r.label}` : S.sel === 'continent' && !S.continent ? 'Pick a continent.'
			: S.sel === 'countries' && !S.countries.size ? 'Pick some countries.' : 'No cities match — try "Pull from: All".';
		$('#start-btn').disabled = !n;
		updateProgress();
		if (G.screen === 'setup') renderSetupMap();
	}
	function updateProgress() {
		const n = CITIES.length, l = CITIES.filter(x => isLearned(x.id)).length;
		$('#progress-fill').style.width = (100 * l / n) + '%';
		$('#progress-text').textContent = `${l} of ${n} cities learned`;
	}
	$('#progress-reset').addEventListener('click', async () => {
		if (!(await askUser('Reset all your learned progress? This cannot be undone.'))) return;
		progress = {}; saveProgress(); updateSetup();
	});

	// ---------- screens ----------
	function show(screen) {
		G.screen = screen;
		['setup', 'play', 'summary', 'stats', 'ql', 'mini'].forEach(s => { $('#step-' + s).hidden = s !== (screen === 'daily' ? 'ql' : screen); });   // Daily is Quick Learn's other page
		$('#main-tabs').hidden = !['setup', 'stats', 'ql', 'daily', 'mini'].includes(screen);
		document.querySelectorAll('#main-tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.view === screen));
	}
	$('#main-tabs').addEventListener('click', e => {
		const t = e.target.closest('.tab'); if (!t) return;
		const v = t.dataset.view;
		if (v === 'setup') { show('setup'); updateSetup(); }
		else if (v === 'ql' || v === 'daily') openQL(v);
		else if (v === 'stats') openStats();
		else if (v === 'mini') openMini();
	});

	// ---------- play ----------
	$('#start-btn').addEventListener('click', () => {
		const r = buildSet(); if (!r.ids.length) return;
		G.fullSet = r.ids; G.roundLabel = r.label;
		startRound(r.ids, false);
	});
	const isTyped = () => S.question !== 'pin' && S.mode === 'test';
	function startRound(ids, isRedo) {
		G.queue = shuffle(ids); G.idx = 0; G.results = []; G.isRedo = isRedo;
		const qTxt = { name: 'Name the dot', pin: 'Find it', country: 'Which country?' }[S.question];
		$('#play-label').textContent = `${G.roundLabel}${isRedo ? ' · Redo' : ''} · ${qTxt}${S.question === 'pin' ? '' : isTyped() ? ' · Test' : ' · Learn'}`;
		$('#learn-ui').hidden = S.question === 'pin' || isTyped();
		$('#test-ui').hidden = !isTyped();
		$('#pin-ui').hidden = S.question !== 'pin';
		$('#test-input').placeholder = S.question === 'country' ? 'Type the country' : 'Type the city';
		show('play');
		nextQuestion();
	}
	function promptFor(x, revealed) {
		if (S.question === 'country') return revealed ? `<strong>${esc(x.name)}</strong> is in <strong>${esc(cname(x))}</strong>.`
			: `Which country is <strong>${esc(x.name)}</strong> in?`;
		if (S.question === 'pin') return `Find <strong>${esc(x.name)}</strong> <span class="muted">(${esc(cname(x))})</span>`;
		return revealed ? `<strong>${esc(x.name)}</strong>, ${esc(cname(x))}` : `Which city is this? <span class="muted">(${esc(cname(x))})</span>`;
	}
	// wrong choices: a couple from the same country, then the nearest big cities elsewhere
	function cityDistractors(x, n) {
		const same = shuffle(byCountry[x.country].filter(c => c.id !== x.id)).slice(0, Math.min(2, n));
		const near = CITIES.filter(c => c.country !== x.country).map(c => [c, km(c.ll, x.ll)]).sort((a, b) => a[1] - b[1]).slice(0, 12).map(a => a[0]);
		const out = [];
		for (const c of same.concat(shuffle(near))) {
			if (out.length >= n) break;
			if (norm(c.name) !== norm(x.name) && !out.some(o => norm(o.name) === norm(c.name))) out.push(c);
		}
		return out;
	}
	// countries that have a city of this name (Valencia: Spain and Venezuela), any of them counts
	const homesOf = x => new Set(CITIES.filter(c => norm(c.name) === norm(x.name)).map(c => c.country));
	function countryDistractors(cid, n, skip) {
		const c = byId[cid];
		const same = shuffle(PLAYABLE.filter(o => o.id !== cid && !skip.has(o.id) && o.continent === c.continent));
		const other = shuffle(PLAYABLE.filter(o => o.id !== cid && !skip.has(o.id) && o.continent !== c.continent));
		return same.concat(other).slice(0, n);
	}
	function nextQuestion() {
		G.answered = false;
		const id = G.queue[G.idx], x = byCity[id];
		$('#play-progress').textContent = `${G.idx + 1} / ${G.queue.length}`;
		const right = G.results.filter(r => r.ok === true).length;
		$('#play-score').textContent = G.results.length ? `${right} right` : '';
		$('#qbar-fill').style.width = (100 * G.idx / G.queue.length) + '%';
		$('#play-prompt').innerHTML = promptFor(x, false);
		$('#play-feedback').innerHTML = ''; $('#play-feedback').className = 'feedback';
		$('#next-btn').hidden = true;
		if (S.question === 'pin') {
			$('#pin-giveup').hidden = false;
			$('#key-hint').textContent = 'Click the map. Enter for next.';
			renderCity(x, { question: 'pin', onPin: ll => answerPin(x, ll) });
			return;
		}
		renderCity(x, { question: S.question });
		if (isTyped()) {
			const inp = $('#test-input'); inp.value = ''; inp.className = ''; inp.disabled = false;
			$('#test-submit').disabled = false; $('#test-giveup').disabled = false;
			setTimeout(() => inp.focus(), 0);
			$('#key-hint').textContent = 'Enter to guess, Enter again for next.';
		} else {
			G.opts = S.question === 'country'
				? shuffle([byId[x.country], ...countryDistractors(x.country, 3, homesOf(x))]).map(c => ({ label: c.name, ok: c.id === x.country,
					note: c.id === x.country ? '' : '' }))
				: shuffle([x, ...cityDistractors(x, 3)]).map(c => ({ label: c.name, ok: c.id === x.id,
					note: c.id === x.id ? '' : `${esc(c.name)} is in ${esc(cname(c))}.` }));
			const box = $('#mc-options'); box.innerHTML = '';
			G.opts.forEach((o, i) => {
				const b = document.createElement('button');
				b.className = 'mc-option'; b.innerHTML = `<span class="num">${i + 1}</span>${esc(o.label)}`;
				b.addEventListener('click', () => answerMC(i));
				box.appendChild(b);
			});
			$('#key-hint').textContent = 'Number keys to answer, Enter for next.';
		}
	}
	function answerLine(x) {
		return `<span class="answer">${esc(x.name)}</span> <span class="answer-country">· ${esc(cname(x))}</span>`
			+ `<span class="note">${esc(rankLine(x))} · about ${fmtPop(x.pop)} people${x.cap ? ' · capital' : ''}</span>`;
	}
	function finish(x, ok, given, note, mode) {
		G.answered = true;
		record(x.id, mode, ok);
		G.results.push({ id: x.id, ok, given });
		const fb = $('#play-feedback');
		fb.className = 'feedback ' + (Typo.fb(ok));
		fb.innerHTML = (ok === 'near' ? '≈ Almost — it\'s ' : ok ? '✓ Correct — ' : '✗ It\'s ') + answerLine(x) + (note ? `<span class="note">${note}</span>` : '');
		$('#play-prompt').innerHTML = promptFor(x, true);
		const nb = $('#next-btn'); nb.hidden = false;
		nb.innerHTML = G.idx + 1 >= G.queue.length ? 'Finish &rarr;' : 'Next &rarr;';
		setTimeout(() => nb.focus(), 0);
	}
	function answerMC(i) {
		if (G.answered) return;
		const x = byCity[G.queue[G.idx]], o = G.opts[i];
		document.querySelectorAll('#mc-options .mc-option').forEach((b, j) => {
			b.disabled = true;
			if (G.opts[j].ok) b.classList.add('correct'); else if (j === i) b.classList.add('wrong');
		});
		finish(x, o.ok, o.label, o.ok ? '' : o.note, 'learn');
		renderCity(x, { question: S.question, revealed: true });
	}
	function answerTyped(giveUp) {
		if (G.answered) return;
		const x = byCity[G.queue[G.idx]], inp = $('#test-input'), val = inp.value;
		const r = giveUp ? { ok: false } : S.question === 'country' ? [...homesOf(x)].map(cid => checkCountry(cid, val)).reduce((a, b) => a.ok === true ? a : b.ok === true ? b : a.ok ? a : b.ok ? b : { ok: false, empty: a.empty && b.empty, close: a.close || b.close }) : checkCity(x, val);
		if (r.empty) return;
		inp.className = Typo.fb(r.ok); inp.disabled = true;
		$('#test-submit').disabled = true; $('#test-giveup').disabled = true;
		let note = r.ok === 'near' ? Typo.note(val) : '';
		if (!r.ok && r.close) note = `So close — check the spelling (you typed “${esc(val)}”).`;
		else if (!r.ok && !giveUp) note = `You typed “${esc(val)}”.`;
		else if (r.ok === true && S.question !== 'country' && (x.alts || []).length) note = `Also accepted: ${x.alts.map(esc).join(', ')}`;
		finish(x, r.ok, giveUp ? '' : val, note, 'test');
		renderCity(x, { question: S.question, revealed: true });
	}
	function answerPin(x, ll) {
		if (G.answered) return;
		const d = Math.round(km(ll, x.ll)), tol = pinTolerance(x.country);
		const ok = d <= tol;
		$('#pin-giveup').hidden = true;
		finish(x, ok, `${d.toLocaleString()} km away`, `Your click was ${d.toLocaleString()} km away (within ${tol} km counts here).`, 'test');
		renderCity(x, { question: 'pin', revealed: true, pinned: ll });
	}
	$('#test-submit').addEventListener('click', () => answerTyped(false));
	$('#test-giveup').addEventListener('click', () => answerTyped(true));
	$('#test-input').addEventListener('keydown', e => { if (e.key === 'Enter' && !G.answered) { e.preventDefault(); e.stopPropagation(); answerTyped(false); } });
	$('#pin-giveup').addEventListener('click', () => {
		if (G.answered) return;
		const x = byCity[G.queue[G.idx]];
		$('#pin-giveup').hidden = true;
		finish(x, false, '', '', 'test');
		renderCity(x, { question: 'pin', revealed: true });
	});
	$('#next-btn').addEventListener('click', () => {
		G.idx++;
		if (G.idx >= G.queue.length) showSummary(); else nextQuestion();
	});
	window.addSkip($('#next-btn'), () => {
		if (G.answered) return;
		G.queue = G.queue.filter((_, i) => i !== G.idx);
		if (G.idx < G.queue.length) nextQuestion(); else if (G.results.length) showSummary(); else { show('setup'); updateSetup(); }
	});
	document.addEventListener('keydown', e => {
		if (G.screen !== 'play') return;
		if (e.key === 'Enter' && G.answered && !$('#next-btn').hidden && document.activeElement !== $('#next-btn')) { e.preventDefault(); $('#next-btn').click(); }
		else if (!G.answered && /^[1-4]$/.test(e.key) && !$('#learn-ui').hidden && document.activeElement.tagName !== 'INPUT') answerMC(+e.key - 1);
	});
	$('#exit-play').addEventListener('click', async () => {
		if (G.results.length && !(await askUser('Exit this round? Answers so far are still saved to your progress.'))) return;
		show('setup'); updateSetup();
	});
	function showSummary() {
		show('summary');
		const right = G.results.filter(r => r.ok === true).length, n = Typo.counted(G.results);
		$('#summary-score').innerHTML = `${right} / ${n}` + (Typo.tail(G.results) ? `<small>${Typo.tail(G.results).slice(3)}</small>` : '');
		$('#summary-title').textContent = right && right === n ? 'Perfect round!' : 'Round complete';
		$('#redo-btn').hidden = right === n;
		$('#summary-list').innerHTML = G.results.map(r => {
			const x = byCity[r.id];
			return `<li class="${Typo.cls(r.ok)}"><span>${esc(x.name)} <span class="muted">· ${esc(cname(x))}</span>
				${r.ok !== true && r.given ? `<span class="yours">You: ${esc(r.given)}</span>` : ''}</span><span class="res">${Typo.sym(r.ok)}</span></li>`;
		}).join('');
		currentRender = renderSummaryMap; renderSummaryMap();
	}
	function renderSummaryMap() {
		const ids = G.results.map(r => r.id), xs = ids.map(id => byCity[id]);
		const [w, h] = mapSize();
		const proj = d3.geoNaturalEarth1().fitExtent([[30, 30], [w - 30, h - 30]], { type: 'MultiPoint', coordinates: xs.map(x => x.ll).concat(xs.length < 3 ? xs.map(x => [x.lon + 4, x.lat + 3]).concat(xs.map(x => [x.lon - 4, x.lat - 3])) : []) });
		const path = startMap(proj);
		mapG.append('g').selectAll('path').data(ALL).join('path').attr('class', 'country').attr('d', c => path(c.feature)).attr('fill', 'var(--land)');
		const ok = Object.fromEntries(G.results.map(r => [r.id, r.ok]));
		dots(mapG.append('g').selectAll('circle').data(xs).join('circle').attr('class', x => 'city-dot ' + Typo.fb(ok[x.id]))
			.attr('cx', x => proj(x.ll)[0]).attr('cy', x => proj(x.ll)[1])
			.on('mousemove', (ev, x) => showTip(ev, `${x.name}, ${cname(x)}`)).on('mouseleave', hideTip), 4.5);
		setupZoom(0.5, 60);
	}
	$('#redo-btn').addEventListener('click', () => startRound(G.results.filter(r => !r.ok).map(r => r.id), true));
	$('#replay-btn').addEventListener('click', () => startRound(G.fullSet, false));
	$('#exit-btn').addEventListener('click', () => { show('setup'); updateSetup(); });

	// ---------- my progress ----------
	function openStats() {
		show('stats');
		const n = CITIES.length, l = CITIES.filter(x => isLearned(x.id)).length;
		const practiced = CITIES.filter(x => progress[x.id]).length;
		$('#stats-overall').textContent = `${l} of ${n} cities learned · ${practiced} practiced at least once.`;
		const lvl = id => QL.levelOf(id);
		$('#stats-list').innerHTML = CONTINENTS.map(ct => {
			const cs = PLAYABLE.filter(c => c.continent === ct);
			const all = cs.flatMap(c => byCountry[c.id]);
			return `<section class="panel stats-group"><h2>${ct} <span class="muted">${all.filter(x => isLearned(x.id)).length} / ${all.length}</span></h2>`
				+ cs.map(c => `<div class="stats-country">${esc(c.name)}</div>` + byCountry[c.id].map(x => {
					const p = progress[x.id];
					const bits = p ? [p.learnN ? `learn ${p.learnRight}/${p.learnN}` : '', p.testN ? `test ${p.testRight}/${p.testN}` : ''].filter(Boolean).join(' · ') : 'not yet';
					return `<div class="stat-row" data-id="${x.id}"><span>${isLearned(x.id) ? '<span class="learned-mark">✓</span> ' : ''}${esc(x.name)}
						<span class="muted">· ${fmtPop(x.pop)}${x.cap ? ' · capital' : ''}</span></span>
						<span class="stat-bits muted">${bits}${lvl(x.id) ? ` · QL ${lvl(x.id) >= 6 ? 'mastered' : 'lvl ' + lvl(x.id)}` : ''}</span></div>`;
				}).join('')).join('') + '</section>';
		}).join('');
		renderStatsMap();
	}
	function renderStatsMap() {
		currentRender = renderStatsMap;
		const proj = worldProj(), path = startMap(proj);
		mapG.append('g').selectAll('path').data(ALL).join('path').attr('class', 'country').attr('d', c => path(c.feature))
			.attr('fill', c => c.playable ? 'var(--land)' : '#2a1238').on('mousemove', (ev, c) => showTip(ev, c.name)).on('mouseleave', hideTip);
		dots(mapG.append('g').selectAll('circle').data(CITIES).join('circle')
			.attr('class', x => 'city-dot ' + (isLearned(x.id) ? 'good' : progress[x.id] ? 'tried' : 'none'))
			.attr('cx', x => proj(x.ll)[0]).attr('cy', x => proj(x.ll)[1])
			.on('mousemove', (ev, x) => showTip(ev, `${x.name}, ${cname(x)}`)).on('mouseleave', hideTip)
			.on('click', (ev, x) => { const row = document.querySelector(`.stat-row[data-id="${x.id}"]`); if (row) { row.scrollIntoView({ block: 'center' }); row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 1300); } }), 2.4);
		setupZoom(1, 60);
		$('#map-help').textContent = 'Scroll to zoom · drag to pan · click a dot to find it in the list';
	}
	$('#stats-list').addEventListener('click', e => {
		const row = e.target.closest('.stat-row'); if (!row) return;
		document.querySelectorAll('.stat-row.selected').forEach(r => r.classList.remove('selected'));
		row.classList.add('selected');
		const x = byCity[row.dataset.id];
		renderCity(x, { question: 'name', revealed: true });
	});
	$('#open-stats').addEventListener('click', openStats);

	// ---------- Quick Learn ----------
	function renderLevelMap(levelOf, upNext, K) {
		currentRender = () => renderLevelMap(levelOf, upNext, K);
		const proj = worldProj(), path = startMap(proj);
		mapG.append('g').selectAll('path').data(ALL).join('path').attr('class', 'country').attr('d', c => path(c.feature))
			.attr('fill', c => c.playable ? 'var(--land)' : '#2a1238').on('mousemove', (ev, c) => showTip(ev, c.name)).on('mouseleave', hideTip);
		const lvlName = l => l === 0 ? 'not started' : l >= K.MAX ? 'mastered' : 'level ' + l;
		const xs = CITIES.slice().sort((a, b) => (upNext.has(a.id) - upNext.has(b.id)) || (levelOf(a.id) - levelOf(b.id)));
		dots(mapG.append('g').selectAll('circle').data(xs).join('circle').attr('class', 'city-dot level')
			.style('fill', x => upNext.has(x.id) ? K.UP_NEXT_COLOR : levelOf(x.id) ? K.LEVEL_COLORS[levelOf(x.id)] : '#7d6a8c')
			.attr('cx', x => proj(x.ll)[0]).attr('cy', x => proj(x.ll)[1])
			.on('mousemove', (ev, x) => showTip(ev, `${x.name}, ${cname(x)} — ${upNext.has(x.id) ? 'up next' : lvlName(levelOf(x.id))}`))
			.on('mouseleave', hideTip), x => upNext.has(x.id) ? 4 : levelOf(x.id) ? 3 : 1.8);
		setupZoom(1, 60);
		$('#map-help').textContent = 'Dots colored by Quick Learn level · pink = up next';
	}
	const inArea = (x, a) => a === 'all' || x.continent === a;
	const AREA_CHOICES = [['all', 'Whole world'], ...CONTINENTS.map(c => [c, c])];
	const QL = window.QuickLearn({
		daily: { noun: 'city' },
		root: $('#step-ql'),
		storageKey: 'citiesTrainer.quicklearn.v1',
		allIds: CITIES.map(x => x.id),
		exists: id => !!byCity[id],
		paths: [
			{ id: 'biggest', label: 'Biggest cities first', note: 'The biggest city of every country first (most populous first), then every country\'s 2nd city, and so on.',
				options: [{ key: 'area', label: 'Cities from', choices: AREA_CHOICES }] },
			{ id: 'country', label: 'Country by country', note: 'All of a country\'s cities together, countries in order of their biggest city.',
				options: [{ key: 'area', label: 'Cities from', choices: AREA_CHOICES }] }
		],
		defaultPath: { id: 'biggest', opts: { area: 'all' } },
		pathOrder: p => {
			const xs = CITIES.filter(x => inArea(x, p.opts.area));
			if (p.id === 'country') {
				const top = cid => byCountry[cid][0].pop;
				return xs.slice().sort((a, b) => top(b.country) - top(a.country) || a.country.localeCompare(b.country) || a.rank - b.rank).map(x => x.id);
			}
			return xs.slice().sort((a, b) => a.rank - b.rank || b.pop - a.pop).map(x => x.id);
		},
		title: id => `${byCity[id].name} (${cname(byCity[id])})`,
		answerText: id => byCity[id].name,
		feedbackAnswer: id => answerLine(byCity[id]),
		studyHTML: id => { const x = byCity[id];
			return `<div class="ql-study-q">${esc(cname(x))} · ${esc(x.continent)}</div><div class="ql-study-a">${esc(x.name)}</div>`
				+ `<div class="ql-study-extra">${esc(rankLine(x))} · about ${fmtPop(x.pop)} people${x.cap ? ' · capital' : ''}</div>`
				+ ((x.alts || []).length ? `<div class="ql-study-extra">Also accepted: ${x.alts.map(esc).join(', ')}</div>` : ''); },
		promptHTML: (id, revealed) => { const x = byCity[id];
			return revealed ? `<strong>${esc(x.name)}</strong>, ${esc(cname(x))}` : `Which city is this? <span class="muted">(${esc(cname(x))})</span>`; },
		mcOptions: id => { const x = byCity[id];
			return shuffle([x, ...cityDistractors(x, 3)]).map(c => ({ label: c.name, ok: c.id === id, note: c.id === id ? '' : `${esc(c.name)} is in ${esc(cname(c))}.` })); },
		checkTyped: (id, v) => checkCity(byCity[id], v),
		placeholder: () => 'Type the city',
		record, isLearned,
		getProgress: () => JSON.stringify(progress),
		setProgress: str => { progress = JSON.parse(str); saveProgress(); },
		renderItem: (id, revealed) => renderCity(byCity[id], { question: 'name', revealed }),
		renderHome: renderLevelMap,
		setTabsVisible: v => { $('#main-tabs').hidden = !v; },
		settingsNote: 'Quick Learn shows a city\'s dot on the map; you name it.'
	});
	function openQL(page) { show(page); QL.open(page); $('#sidebar').scrollTop = 0; }

	// ---------- mini game: bigger city ----------
	const MKEY = 'citiesTrainer.mini.v1';
	const MS = Object.assign({ area: 'all', kind: 'any' }, (() => { try { return JSON.parse(localStorage.getItem(MKEY)) || {}; } catch (e) { return {}; } })());
	const M = { pairs: [], idx: 0, right: 0, answered: false };
	function openMini() {
		show('mini');
		$('#mini-home').hidden = false; $('#mini-play').hidden = true; $('#mini-done').hidden = true;
		$('#mini-area').innerHTML = AREA_CHOICES.map(([v, l]) => `<button class="seg-btn ${MS.area === v ? 'active' : ''}" data-val="${v}">${l}</button>`).join('');
		document.querySelectorAll('#mini-kind .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === MS.kind));
		renderSetupMapPlain();
	}
	function renderSetupMapPlain() {
		currentRender = renderSetupMapPlain;
		const proj = worldProj(), path = startMap(proj);
		mapG.append('g').selectAll('path').data(ALL).join('path').attr('class', 'country').attr('d', c => path(c.feature))
			.attr('fill', c => c.playable && (MS.area === 'all' || c.continent === MS.area) ? CONT_COLORS[c.continent] : 'var(--land)').attr('opacity', 0.7);
		setupZoom(1, 60);
		$('#map-help').textContent = 'Scroll to zoom · drag to pan';
	}
	$('#mini-area').addEventListener('click', e => { const b = e.target.closest('.seg-btn'); if (!b) return; MS.area = b.dataset.val; localStorage.setItem(MKEY, JSON.stringify(MS)); openMini(); });
	$('#mini-kind').addEventListener('click', e => { const b = e.target.closest('.seg-btn'); if (!b) return; MS.kind = b.dataset.val; localStorage.setItem(MKEY, JSON.stringify(MS)); openMini(); });
	function makePairs(n) {
		const pool = CITIES.filter(x => inArea(x, MS.area) && x.pop > 0);
		const out = [], used = new Set();
		for (let tries = 0; out.length < n && tries < 2000; tries++) {
			const a = pool[Math.floor(Math.random() * pool.length)];
			const cands = MS.kind === 'same' ? pool.filter(c => c.country === a.country && c.id !== a.id) : pool.filter(c => c.id !== a.id);
			if (!cands.length) continue;
			const b = cands[Math.floor(Math.random() * cands.length)];
			const key = [a.id, b.id].sort().join('|');
			if (used.has(key) || Math.max(a.pop, b.pop) / Math.min(a.pop, b.pop) < 1.15) continue;   // skip near-ties
			used.add(key); out.push(shuffle([a, b]));
		}
		return out;
	}
	function startMini() {
		M.pairs = makePairs(10); M.idx = 0; M.right = 0;
		if (!M.pairs.length) return;
		$('#mini-home').hidden = true; $('#mini-done').hidden = true; $('#mini-play').hidden = false;
		$('#main-tabs').hidden = true;
		miniQuestion();
	}
	function miniQuestion() {
		M.answered = false;
		const pair = M.pairs[M.idx];
		$('#mini-progress').textContent = `${M.idx + 1} / ${M.pairs.length}`;
		$('#mini-score').textContent = M.idx ? `${M.right} right` : '';
		$('#mini-bar').style.width = (100 * M.idx / M.pairs.length) + '%';
		$('#mini-feedback').innerHTML = ''; $('#mini-feedback').className = 'feedback';
		$('#mini-next').hidden = true;
		$('#mini-options').innerHTML = pair.map((x, i) => `<button class="mc-option" data-i="${i}"><span class="num">${i + 1}</span>${esc(x.name)} <span class="muted">· ${esc(cname(x))}</span></button>`).join('');
		$('#mini-options').querySelectorAll('.mc-option').forEach(b => b.addEventListener('click', () => miniAnswer(+b.dataset.i)));
		renderPair(pair, false);
	}
	function renderPair(pair, revealed) {
		currentRender = () => renderPair(pair, revealed);
		const [w, h] = mapSize();
		const pad = Math.min(70, Math.min(w, h) * 0.15);
		const fit = { type: 'GeometryCollection', geometries: pair.map(x => d3.geoCircle().center(x.ll).radius(2)()) };
		const proj = d3.geoNaturalEarth1().rotate([-pair[0].lon, 0]).fitExtent([[pad, pad], [w - pad, h - pad]], fit);
		const path = startMap(proj);
		mapG.append('g').selectAll('path').data(ALL).join('path').attr('class', 'country').attr('d', c => path(c.feature)).attr('fill', 'var(--land)')
			.on('mousemove', (ev, c) => showTip(ev, c.name)).on('mouseleave', hideTip);
		const big = pair[0].pop > pair[1].pop ? 0 : 1;
		pair.forEach((x, i) => {
			const [cx, cy] = proj(x.ll);
			dots(mapG.append('circle').attr('class', 'city-dot ' + (revealed ? (i === big ? 'good' : 'bad') : 'pair')).attr('cx', cx).attr('cy', cy), 6);
			mapG.append('text').attr('class', 'city-label').attr('x', cx + 9).attr('y', cy - 8).text(revealed ? `${x.name} · ${fmtPop(x.pop)}` : x.name);
		});
		setupZoom(0.5, 60);
	}
	function miniAnswer(i) {
		if (M.answered) return;
		M.answered = true;
		const pair = M.pairs[M.idx], big = pair[0].pop > pair[1].pop ? 0 : 1, ok = i === big;
		if (ok) M.right++;
		$('#mini-options').querySelectorAll('.mc-option').forEach((b, j) => { b.disabled = true; if (j === big) b.classList.add('correct'); else if (j === i) b.classList.add('wrong'); });
		const fb = $('#mini-feedback'); fb.className = 'feedback ' + (Typo.fb(ok));
		fb.innerHTML = (ok ? '✓ Right — ' : '✗ No — ') + pair.map(x => `<span class="answer">${esc(x.name)}</span> about ${fmtPop(x.pop)}`).join(', ')
			+ '<span class="note">Natural Earth estimates; many are whole metro areas.</span>';
		$('#mini-next').hidden = false; $('#mini-next').innerHTML = M.idx + 1 >= M.pairs.length ? 'Finish &rarr;' : 'Next &rarr;';
		setTimeout(() => $('#mini-next').focus(), 0);
		renderPair(pair, true);
	}
	$('#mini-go').addEventListener('click', startMini);
	$('#mini-next').addEventListener('click', () => {
		M.idx++;
		if (M.idx < M.pairs.length) return miniQuestion();
		$('#mini-play').hidden = true; $('#mini-done').hidden = false; $('#main-tabs').hidden = false;
		$('#mini-done-score').textContent = `${M.right} / ${M.pairs.length}`;
	});
	window.addSkip($('#mini-next'), () => {
		if (M.answered) return;
		M.pairs = M.pairs.filter((_, i) => i !== M.idx);
		if (M.idx < M.pairs.length) return miniQuestion();
		$('#main-tabs').hidden = false;
		if (!M.pairs.length) return openMini();
		$('#mini-play').hidden = true; $('#mini-done').hidden = false;
		$('#mini-done-score').textContent = `${M.right} / ${M.pairs.length}`;
	});
	$('#mini-exit').addEventListener('click', () => { $('#main-tabs').hidden = false; openMini(); });
	$('#mini-again').addEventListener('click', startMini);
	$('#mini-home-btn').addEventListener('click', openMini);
	document.addEventListener('keydown', e => {
		if (G.screen !== 'mini' || $('#mini-play').hidden) return;
		if (e.key === 'Enter' && M.answered && document.activeElement !== $('#mini-next')) { e.preventDefault(); $('#mini-next').click(); }
		else if (!M.answered && (e.key === '1' || e.key === '2')) miniAnswer(+e.key - 1);
	});

	// ---------- start ----------
	showSel();
	renderCountryList();
	show('setup');
	updateSetup();
	openQL('daily');
})();
