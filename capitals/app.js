/* World Capitals Trainer */
(function () {
	'use strict';

	// ---------- data ----------
	const ALL = window.COUNTRY_DATA.map(f => ({
		...f,
		feature: { type: 'Feature', id: f.id, properties: {}, geometry: { type: 'MultiPolygon', coordinates: f.geom } }
	}));
	const byId = Object.fromEntries(ALL.map(f => [f.id, f]));
	const PLAYABLE = ALL.filter(f => f.playable).sort((a, b) => a.name.localeCompare(b.name));
	const CONTINENTS = ['Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania'];
	const CONT_COLORS = {
		'Africa': '#c9893f', 'Asia': '#b5525f', 'Europe': '#5b7fd1',
		'North America': '#4f9e74', 'South America': '#9a6fd0', 'Oceania': '#3fa7b5'
	};
	// tiny countries get clickable dots on the world map
	PLAYABLE.forEach(c => {
		c.area = d3.geoArea(c.feature); c.tiny = c.area < 2.5e-5;
		// micro-states: the simplified outline can miss the capital by ~1 km, which is huge when zoomed in
		if (c.area < 1e-6 && !d3.geoContains(c.feature, c.cap)) c.cap = d3.geoCentroid(c.feature);
	});

	// ---------- progress (localStorage) ----------
	const PKEY = 'capitalsTrainer.progress.v1';
	let progress = {};
	try { progress = JSON.parse(localStorage.getItem(PKEY)) || {}; } catch (e) { progress = {}; }
	const saveProgress = () => localStorage.setItem(PKEY, JSON.stringify(progress));
	const isLearned = id => !!(progress[id] && progress[id].learned);
	// upgrade records saved before learn/test were tracked separately
	Object.values(progress).forEach(p => {
		if (p.learnN !== undefined) return;
		p.testN = (p.testRight || 0) + (p.testWrong || 0);
		p.learnN = Math.max(0, (p.seen || 0) - p.testN);
		p.learnRight = Math.max(0, (p.right || 0) - (p.testRight || 0));
		p.lastLearn = p.learnN ? p.last : null;
		p.lastTest = p.testN ? p.last : null;
	});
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
		if (window.QuickLearnNote) window.QuickLearnNote(id, mode, correct);   // feeds Smart review
	}

	// ---------- helpers ----------
	const $ = s => document.querySelector(s);
	const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
	const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	// letters that don't break apart into a plain letter + accent, spelled the way you'd type them
	const TRANSLIT = { 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss', 'ł': 'l', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ı': 'i', 'ħ': 'h', 'ŧ': 't' };
	const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[øæœßłđðþıħŧ]/g, c => TRANSLIT[c]);
	// accents, apostrophes, hyphens, spaces and any other symbol are ignored; only letters and digits count
	function norm(s) {
		return plain(s).replace(/&/g, 'and')
			.replace(/\bsaint\b/g, 'st').replace(/\bste\b/g, 'st')
			.replace(/[^a-z0-9]/g, '');
	}
	const answersFor = c => [c.capital, ...(c.alts || [])];
	const CAP_FORMS = Typo.lazy(() => ALL.filter(c => c.capital).flatMap(c => answersFor(c).map(norm)));   // every real answer: typing another one is wrong, not a typo
	function checkTyped(c, input) {
		const g = norm(input);
		if (!g) return { ok: false, empty: true };
		const opts = answersFor(c).map(norm);
		return Typo.grade(opts, g, CAP_FORMS);
	}

	// ---------- state ----------
	const S = {
		screen: 'setup',
		sel: 'continent',
		continent: null,
		continentCount: 10,
		continentPool: 'all',
		countries: new Set(),
		randomCount: 10,
		randomPool: 'all',
		questions: 10,
		mode: 'learn',
		difficulty: 'easy',
		showName: false,
		showNbNames: false,
		// game
		fullSet: [], queue: [], idx: 0, results: [], answered: false, isRedo: false, roundLabel: ''
	};

	// ---------- map ----------
	const svg = d3.select('#map');
	const tooltip = $('#map-tooltip');
	let zoom = null, mapG = null, currentRender = null;

	function mapSize() { const r = $('#mapcontainer').getBoundingClientRect(); return [Math.max(r.width, 200), Math.max(r.height, 200)]; }

	function setupZoom(minK, maxK, onZoom) {
		zoom = d3.zoom().scaleExtent([minK, maxK]).on('zoom', ev => {
			mapG.attr('transform', ev.transform);
			onZoom && onZoom(ev.transform.k);
		});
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

	// world selection map
	function renderWorld() {
		currentRender = renderWorld;
		const [w, h] = mapSize();
		svg.attr('viewBox', `0 0 ${w} ${h}`).selectAll('*').remove();
		hideTip();
		const proj = d3.geoNaturalEarth1().fitExtent([[10, 10], [w - 10, h - 10]], { type: 'Sphere' });
		const path = d3.geoPath(proj);
		mapG = svg.append('g');
		mapG.append('path').attr('class', 'sphere').attr('d', path({ type: 'Sphere' }));
		mapG.append('path').attr('class', 'graticule').attr('d', path(d3.geoGraticule10()));

		const sel = S.sel;
		const poolSet = sel === 'random' ? new Set(poolFilter(PLAYABLE, S.randomPool).map(c => c.id)) : null;

		function fillFor(c) {
			if (sel === 'continent') {
				if (!CONTINENTS.includes(c.continent)) return '#2a1238';
				const base = CONT_COLORS[c.continent];
				if (S.continent === c.continent) return c.playable ? '#ffd23d' : '#b8962c';
				return S.continent ? d3.color(base).darker(1.2) : d3.color(base).darker(0.4);
			}
			if (!c.playable) return '#2a1238';
			if (sel === 'countries') return S.countries.has(c.id) ? '#ffd23d' : (isLearned(c.id) ? '#2f6b4f' : 'var(--land-2)');
			return poolSet.has(c.id) ? '#ffd23d' : 'var(--land)';
		}

		const paths = mapG.append('g').selectAll('path').data(ALL).join('path')
			.attr('class', c => 'country' + ((sel === 'continent' && CONTINENTS.includes(c.continent)) || (sel === 'countries' && c.playable) ? ' clickable' : ''))
			.attr('d', c => path(c.feature))
			.attr('fill', fillFor);

		const dots = mapG.append('g').selectAll('circle').data(PLAYABLE.filter(c => c.tiny)).join('circle')
			.attr('class', 'tiny-dot')
			.attr('cx', c => proj(c.cap)[0]).attr('cy', c => proj(c.cap)[1])
			.attr('r', 3.2).attr('fill', fillFor);

		function hoverOn(ev, c) {
			if (sel === 'continent') {
				if (!CONTINENTS.includes(c.continent)) return hideTip();
				paths.classed('hover', d => d.continent === c.continent);
				showTip(ev, c.continent);
			} else {
				showTip(ev, c.playable ? c.name + (isLearned(c.id) ? '  ✓ learned' : '') : c.name + ' (not in quiz)');
				if (sel === 'countries' && c.playable) paths.classed('hover', d => d.id === c.id);
			}
		}
		function hoverOff() { paths.classed('hover', false); hideTip(); }
		function click(ev, c) {
			if (ev.defaultPrevented) return;
			if (sel === 'continent' && CONTINENTS.includes(c.continent)) { selectContinent(c.continent); }
			else if (sel === 'countries' && c.playable) { toggleCountry(c.id); }
		}
		paths.on('mousemove', hoverOn).on('mouseleave', hoverOff).on('click', click);
		dots.on('mousemove', hoverOn).on('mouseleave', hoverOff).on('click', click);

		setupZoom(1, 40, k => dots.attr('r', 3.2 / Math.sqrt(k) + 0.6 / k));
	}

	// summary map: world with round results colored
	function renderResultsMap() {
		currentRender = renderResultsMap;
		const [w, h] = mapSize();
		svg.attr('viewBox', `0 0 ${w} ${h}`).selectAll('*').remove();
		hideTip();
		const res = {}; Round.merge(S.results).forEach(r => { res[r.id] = r.correct; });
		const set = [...new Set(S.fullSet)].map(id => byId[id]);
		const fc = { type: 'FeatureCollection', features: set.map(c => ({ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: focusParts(c) } })) };
		const proj = d3.geoNaturalEarth1().fitExtent([[10, 10], [w - 10, h - 10]], { type: 'Sphere' });
		const b = d3.geoPath(proj).bounds(fc);
		const path = d3.geoPath(proj);
		mapG = svg.append('g');
		mapG.append('path').attr('class', 'sphere').attr('d', path({ type: 'Sphere' }));
		mapG.append('path').attr('class', 'graticule').attr('d', path(d3.geoGraticule10()));
		mapG.append('g').selectAll('path').data(ALL).join('path')
			.attr('class', c => 'country' + (c.id in res ? (' res-' + Typo.cls(res[c.id])) : (S.fullSet.includes(c.id) ? ' res-right' : '')))
			.attr('fill', 'var(--land)')
			.attr('d', c => path(c.feature))
			.on('mousemove', (ev, c) => showTip(ev, c.playable ? `${c.name} — ${c.capital}` : c.name))
			.on('mouseleave', hideTip);
		const dots = mapG.append('g').selectAll('circle').data(set.filter(c => c.tiny)).join('circle')
			.attr('class', c => 'tiny-dot ' + (res[c.id] === false ? 'res-wrong' : 'res-right'))
			.attr('cx', c => proj(c.cap)[0]).attr('cy', c => proj(c.cap)[1]).attr('r', 3.5)
			.on('mousemove', (ev, c) => showTip(ev, `${c.name} — ${c.capital}`)).on('mouseleave', hideTip);
		setupZoom(1, 40, k => dots.attr('r', 3.5 / Math.sqrt(k) + 0.6 / k));
		// zoom to the round's countries
		const bw = b[1][0] - b[0][0], bh = b[1][1] - b[0][1];
		const k = Math.max(1, Math.min(8, 0.8 / Math.max(bw / w, bh / h)));
		const tx = w / 2 - k * (b[0][0] + bw / 2), ty = h / 2 - k * (b[0][1] + bh / 2);
		svg.transition().duration(600).call(zoom.transform, d3.zoomIdentity.translate(tx, ty).scale(k));
	}

	// the "main" polygons of a country (drops far-flung overseas bits for framing)
	function focusParts(c) {
		if (c._focus) return c._focus;
		const parts = c.geom.map(p => ({ p, a: d3.geoArea({ type: 'Polygon', coordinates: p }) }));
		parts.forEach(o => { o.c = d3.geoCentroid({ type: 'Polygon', coordinates: o.p }); });
		const main = parts.reduce((m, o) => o.a > m.a ? o : m, parts[0]);
		let keep = parts.filter(o => o === main || o.a >= 0.3 * main.a || d3.geoDistance(o.c, main.c) < 0.12);
		// make sure the part containing (or nearest) the capital is kept
		if (c.cap) {
			const near = parts.reduce((m, o) => d3.geoDistance(o.c, c.cap) < d3.geoDistance(m.c, c.cap) ? o : m, parts[0]);
			if (!keep.includes(near)) keep = parts.filter(o => keep.includes(o) || d3.geoDistance(o.c, near.c) < 0.12);
		}
		return (c._focus = keep.map(o => o.p));
	}

	// play map: one country (plus neighbors on easy)
	const promptFor = (c, revealed) => (S.showName || revealed)
		? `What is the capital of <strong>${esc(c.name)}</strong>?`
		: 'What is the capital of <strong>this country</strong>?';
	const answerLine = c => `<span class="answer">${esc(c.capital)}</span><span class="answer-country">, capital of <b>${esc(c.name)}</b></span>`;
	function renderPlay() {
		currentRender = renderPlay;
		const c = byId[S.queue[S.idx]];
		const [w, h] = mapSize();
		svg.attr('viewBox', `0 0 ${w} ${h}`).selectAll('*').remove();
		hideTip();
		const easy = S.difficulty === 'easy';
		const focus = { type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: focusParts(c) } };
		const center = d3.geoCentroid(focus);
		const fitObj = { type: 'FeatureCollection', features: [focus, { type: 'Feature', geometry: { type: 'Point', coordinates: c.cap } }] };
		const pad = Math.min(w, h) * (easy ? 0.2 : 0.09);
		const proj = d3.geoAzimuthalEqualArea().rotate([-center[0], -center[1]]).clipAngle(90)
			.fitExtent([[pad, pad], [w - pad, h - pad]], fitObj);
		if (easy) {
			// always show at least ~1.2° of surroundings so tiny countries get context
			const minView = d3.geoAzimuthalEqualArea().rotate([-center[0], -center[1]]).clipAngle(90)
				.fitExtent([[pad, pad], [w - pad, h - pad]], d3.geoCircle().center(center).radius(1.2)());
			if (minView.scale() < proj.scale()) proj.scale(minView.scale()).translate(minView.translate());
		}
		proj.clipExtent([[0, 0], [w, h]]);
		const path = d3.geoPath(proj);

		mapG = svg.append('g');
		mapG.append('path').attr('class', 'graticule').attr('d', path(d3.geoGraticule().step([5, 5])()));
		if (easy) {
			const nbIds = (c.nb && c.nb.length ? c.nb : (c.near || [])).filter(id => byId[id]);
			const nbs = nbIds.map(id => byId[id]);
			mapG.append('g').selectAll('path').data(nbs).join('path')
				.attr('class', 'neighbor').attr('d', n => path(n.feature));
			if (S.showNbNames) mapG.append('g').selectAll('text').data(nbs).join('text')
				.attr('class', 'nb-label')
				.each(function (n) {
					const p = path.centroid(n.feature);
					if (!p || isNaN(p[0]) || p[0] < 30 || p[0] > w - 30 || p[1] < 15 || p[1] > h - 10) { d3.select(this).remove(); return; }
					d3.select(this).attr('x', p[0]).attr('y', p[1]).text(n.name);
				});
		}
		mapG.append('path').attr('class', 'target').attr('d', path(c.feature));
		const cp = proj(c.cap);
		const capG = mapG.append('g').attr('class', 'cap').attr('transform', `translate(${cp[0]},${cp[1]})`);
		capG.append('circle').attr('class', 'cap-ring').attr('r', 7);
		capG.append('circle').attr('class', 'cap-dot').attr('r', 7);
		lastPlay = { capG, cp, w, h, c, path };
		if (S.answered) addCapLabel();
		setupZoom(0.5, 30, k => {
			capG.attr('transform', `translate(${cp[0]},${cp[1]}) scale(${1 / k})`);
			mapG.selectAll('.country-label').style('font-size', `${15 / k}px`).style('stroke-width', `${4 / k}px`);   // keep the name readable at any zoom
		});
	}

	let lastPlay = null;
	function addCapLabel() {
		if (!lastPlay) return;
		const { capG, cp, w, h, c, path } = lastPlay;
		capG.selectAll('text').remove();
		// the country's own name, placed over the country (nudged away from the capital dot)
		mapG.selectAll('.country-label').remove();
		let p = path.centroid({ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: focusParts(c) } });
		if (!p || isNaN(p[0])) p = [cp[0], cp[1]];
		if (Math.hypot(p[0] - cp[0], p[1] - cp[1]) < 26) p = [p[0], cp[1] - 26];
		p = [Math.max(60, Math.min(w - 60, p[0])), Math.max(22, Math.min(h - 12, p[1]))];
		mapG.insert('text', '.cap').attr('class', 'country-label').attr('x', p[0]).attr('y', p[1]).attr('text-anchor', 'middle').text(c.name)
			.style('font-size', `${15 / d3.zoomTransform(svg.node()).k}px`).style('stroke-width', `${4 / d3.zoomTransform(svg.node()).k}px`);
		const right = cp[0] < w - 200;
		capG.append('text').attr('class', 'cap-label').attr('x', right ? 13 : -13).attr('y', 5)
			.attr('text-anchor', right ? 'start' : 'end').text(c.capital);
	}

	window.addEventListener('resize', () => { if (currentRender) currentRender(); });

	// ---------- setup UI ----------
	function poolFilter(list, pool) {
		if (pool === 'learned') return list.filter(c => isLearned(c.id));
		if (pool === 'unlearned') return list.filter(c => !isLearned(c.id));
		return list;
	}

	function bindSeg(group, onChange) {
		const box = document.querySelector(`.seg[data-group="${group}"]`);
		box.addEventListener('click', ev => {
			const b = ev.target.closest('.seg-btn'); if (!b) return;
			box.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('active', x === b));
			onChange(b.dataset.val);
		});
	}

	document.querySelectorAll('#select-tabs .tab').forEach(t => t.addEventListener('click', () => {
		document.querySelectorAll('#select-tabs .tab').forEach(x => x.classList.toggle('active', x === t));
		S.sel = t.dataset.sel;
		['continent', 'countries', 'random'].forEach(k => { $('#sel-' + k).hidden = k !== S.sel; });
		renderWorld(); updateSetup();
	}));

	// continent
	const chips = $('#continent-chips');
	CONTINENTS.forEach(ct => {
		const b = document.createElement('button');
		b.className = 'chip'; b.dataset.cont = ct;
		b.innerHTML = `<span class="swatch" style="background:${CONT_COLORS[ct]}"></span>${ct}`;
		b.addEventListener('click', () => selectContinent(ct));
		chips.appendChild(b);
	});
	function continentPool() { return poolFilter(PLAYABLE.filter(c => c.continent === S.continent), S.continentPool); }
	function selectContinent(ct) {
		const prevMax = S.continent ? continentPool().length : 0;
		const wasMax = S.continentCount >= prevMax;
		S.continent = ct;
		chips.querySelectorAll('.chip').forEach(b => b.classList.toggle('active', b.dataset.cont === ct));
		syncContinentSlider(wasMax);
		renderWorld(); updateSetup();
	}
	function syncContinentSlider(forceMax) {
		const max = S.continent ? continentPool().length : 10;
		const sl = $('#continent-count');
		sl.max = Math.max(1, max);
		if (forceMax || S.continentCount > max) S.continentCount = Math.min(S.continentCount || 10, max) || max;
		if (!S.continentCount) S.continentCount = Math.min(10, max);
		sl.value = S.continentCount;
		sl.disabled = !S.continent || max === 0;
		$('#continent-count-value').textContent = S.continent ? Math.min(S.continentCount, max) : '—';
		$('#continent-count-max').textContent = S.continent ? `of ${max}` : '';
	}
	$('#continent-count').addEventListener('input', e => { S.continentCount = +e.target.value; syncContinentSlider(); updateSetup(); });
	bindSeg('continent-pool', v => { S.continentPool = v; syncContinentSlider(); updateSetup(); });

	// countries list
	const listEl = $('#country-list');
	function renderCountryList() {
		const q = norm($('#country-search').value || '');
		listEl.innerHTML = '';
		CONTINENTS.forEach(ct => {
			const items = PLAYABLE.filter(c => c.continent === ct && (!q || norm(c.name).includes(q)));
			if (!items.length) return;
			const head = document.createElement('li'); head.className = 'group-head'; head.textContent = ct; listEl.appendChild(head);
			items.forEach(c => {
				const li = document.createElement('li'); li.dataset.id = c.id;
				li.innerHTML = `<input type="checkbox" ${S.countries.has(c.id) ? 'checked' : ''}/> ${esc(c.name)} ${isLearned(c.id) ? '<span class="learned-mark">✓</span>' : ''}`;
				li.addEventListener('click', () => toggleCountry(c.id));
				listEl.appendChild(li);
			});
		});
	}
	function toggleCountry(id) {
		S.countries.has(id) ? S.countries.delete(id) : S.countries.add(id);
		const li = listEl.querySelector(`li[data-id="${id}"] input`); if (li) li.checked = S.countries.has(id);
		renderWorld(); updateSetup();
	}
	$('#country-search').addEventListener('input', renderCountryList);
	$('#countries-clear').addEventListener('click', () => { S.countries.clear(); renderCountryList(); renderWorld(); updateSetup(); });
	$('#countries-all-visible').addEventListener('click', () => {
		listEl.querySelectorAll('li[data-id]').forEach(li => S.countries.add(li.dataset.id));
		renderCountryList(); renderWorld(); updateSetup();
	});

	// random
	bindSeg('random-count', v => { S.randomCount = +v; updateSetup(); });
	bindSeg('random-pool', v => { S.randomPool = v; renderWorld(); updateSetup(); });

	// options
	bindSeg('play-mode', v => { S.mode = v; });
	bindSeg('questions', v => { S.questions = +v; updateSetup(); });
	bindSeg('difficulty', v => { S.difficulty = v; });
	$('#show-name').addEventListener('change', e => { S.showName = e.target.checked; });
	$('#show-nb-names').addEventListener('change', e => { S.showNbNames = e.target.checked; });

	// the picked countries, asked as many questions as you chose (they come round again when there are fewer of them)
	function buildSet() {
		const r = pickSet(), size = r.ids.length; if (!size) return r;
		const n = size === 1 ? 1 : S.questions;
		return { ids: Round.fill(r.ids, n), label: `${r.label} · ${n} question${n === 1 ? '' : 's'}`, msg: `${r.msg} ${n} question${n === 1 ? '' : 's'}${size > n ? `, a random ${n} of them` : ''}, ${Round.limitText(n, size)}.` };
	}
	function pickSet() {
		if (S.sel === 'continent') {
			if (!S.continent) return { ids: [], msg: 'Click a continent on the map.' };
			const pool = continentPool();
			if (!pool.length) return { ids: [], msg: `No ${S.continentPool === 'learned' ? 'learned' : 'unlearned'} countries in ${S.continent} yet.` };
			const n = Math.min(S.continentCount, pool.length);
			return { ids: shuffle(pool).slice(0, n).map(c => c.id), label: S.continent, msg: `${n} of ${pool.length} ${S.continent} countries.` };
		}
		if (S.sel === 'countries') {
			const ids = [...S.countries];
			if (!ids.length) return { ids: [], msg: 'Select at least one country.' };
			return { ids: shuffle(ids), label: ids.length === 1 ? byId[ids[0]].name : `${ids.length} countries`, msg: `${ids.length} countr${ids.length === 1 ? 'y' : 'ies'} selected.` };
		}
		const pool = poolFilter(PLAYABLE, S.randomPool);
		if (!pool.length) return { ids: [], msg: S.randomPool === 'learned' ? "You haven't learned any countries yet — get some right in Test mode first." : 'You have learned every country!' };
		const n = Math.min(S.randomCount, pool.length);
		const poolName = { all: 'all countries', learned: 'countries you have learned', unlearned: "countries you haven't learned" }[S.randomPool];
		return { ids: shuffle(pool).slice(0, n).map(c => c.id), label: 'Random', msg: `${n} random from ${poolName} (${pool.length}).` };
	}
	function updateSetup() {
		const r = buildSet();
		$('#setup-summary').textContent = r.msg;
		$('#start-btn').disabled = !r.ids.length;
	}
	function updateProgress() {
		const n = PLAYABLE.filter(c => isLearned(c.id)).length;
		$('#progress-fill').style.width = (100 * n / PLAYABLE.length) + '%';
		$('#progress-text').textContent = `${n} / ${PLAYABLE.length} capitals learned`;
	}
	$('#progress-reset').addEventListener('click', async () => {
		if (!(await askUser('Reset all your learned progress? This cannot be undone.'))) return;
		progress = {}; saveProgress(); updateProgress(); renderCountryList(); syncContinentSlider(); renderWorld(); updateSetup();
	});

	// ---------- game ----------
	function show(screen) {
		S.screen = screen;
		$('#step-setup').hidden = screen !== 'setup';
		$('#step-play').hidden = screen !== 'play';
		$('#step-summary').hidden = screen !== 'summary';
		$('#step-stats').hidden = screen !== 'stats';
		$('#step-ql').hidden = screen !== 'ql' && screen !== 'daily';   // Daily is Quick Learn's other page
		$('#step-mini').hidden = screen !== 'mini';
		$('#main-tabs').hidden = !(screen === 'setup' || screen === 'stats' || screen === 'ql' || screen === 'daily' || screen === 'mini');
		if (screen !== 'mini') $('#map').classList.remove('mini-pinning');
		document.querySelectorAll('#main-tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.view === screen));
		$('#map-help').textContent = screen === 'play' ? 'Scroll to zoom · drag to pan' : 'Scroll to zoom · drag to pan · hover for names';
	}

	$('#start-btn').addEventListener('click', () => {
		const r = buildSet(); if (!r.ids.length) return;
		S.fullSet = r.ids; S.roundLabel = r.label;
		startRound(r.ids, false);
	});

	function startRound(ids, isRedo) {
		S.queue = Round.spread(ids); S.idx = 0; S.results = []; S.isRedo = isRedo;
		const modeTxt = S.mode === 'learn' ? 'Learn' : 'Test';
		const diffTxt = S.difficulty === 'easy' ? 'Easy' : 'Hard';
		$('#play-label').textContent = `${S.roundLabel}${isRedo ? ' · Redo' : ''} · ${modeTxt} · ${diffTxt}`;
		$('#learn-ui').hidden = S.mode !== 'learn';
		$('#test-ui').hidden = S.mode !== 'test';
		show('play');
		nextQuestion();
	}

	function nextQuestion() {
		S.answered = false;
		const c = byId[S.queue[S.idx]];
		const total = S.queue.length;
		$('#play-progress').textContent = `Question ${S.idx + 1} of ${total}`;
		$('#play-score').textContent = `${S.results.filter(r => r.correct === true).length} correct`;
		$('#qbar-fill').style.width = (100 * S.idx / total) + '%';
		$('#play-prompt').innerHTML = promptFor(c, false);
		const fb = $('#play-feedback'); fb.className = 'feedback'; fb.innerHTML = '';
		$('#next-btn').hidden = true;

		if (S.mode === 'learn') {
			const opts = shuffle([c, ...pickDistractors(c, 3)]);
			const box = $('#mc-options'); box.innerHTML = '';
			opts.forEach((o, i) => {
				const b = document.createElement('button');
				b.className = 'mc-option'; b.dataset.id = o.id;
				b.innerHTML = `<span class="num">${i + 1}</span>${esc(o.capital)}`;
				b.addEventListener('click', () => answerMC(o.id));
				box.appendChild(b);
			});
			$('#key-hint').textContent = 'Keys: 1–4 to answer, Enter for next.';
		} else {
			const inp = $('#test-input');
			inp.value = ''; inp.disabled = false; inp.className = '';
			$('#test-submit').disabled = false; $('#test-giveup').disabled = false;
			setTimeout(() => inp.focus(), 0);
			$('#key-hint').textContent = 'Enter to guess, Enter again for next. Accents, capitals, spaces and hyphens don’t matter.';
		}
		renderPlay();
	}

	function pickDistractors(c, n) {
		const same = shuffle(PLAYABLE.filter(o => o.id !== c.id && o.continent === c.continent));
		const other = shuffle(PLAYABLE.filter(o => o.id !== c.id && o.continent !== c.continent));
		const out = [];
		for (const o of same.concat(other)) {
			if (out.length >= n) break;
			if (norm(o.capital) !== norm(c.capital) && !out.some(x => norm(x.capital) === norm(o.capital))) out.push(o);
		}
		return out;
	}

	function finishAnswer(c, correct, given, extraNote) {
		S.answered = true;
		S.results.push({ id: c.id, correct, given });
		record(c.id, S.mode, correct);
		const fb = $('#play-feedback');
		fb.className = 'feedback ' + (Typo.fb(correct));
		const alts = (c.alts || []).length ? `<span class="note">Also accepted: ${c.alts.map(esc).join(', ')}</span>` : '';
		fb.innerHTML = (correct === 'near' ? `≈ Almost — it's ${answerLine(c)}` : correct ? `✓ Correct — ${answerLine(c)}` : `✗ It's ${answerLine(c)}`)
			+ (extraNote ? `<span class="note">${extraNote}</span>` : '') + alts;
		$('#play-prompt').innerHTML = promptFor(c, true);
		$('#play-score').textContent = `${S.results.filter(r => r.correct === true).length} correct`;
		const last = S.idx === S.queue.length - 1;
		const nb = $('#next-btn'); nb.hidden = false; nb.innerHTML = last ? 'See results &rarr;' : 'Next &rarr;';
		setTimeout(() => nb.focus(), 0);
		addCapLabel();
	}

	function answerMC(id) {
		if (S.answered) return;
		const c = byId[S.queue[S.idx]];
		const correct = id === c.id;
		document.querySelectorAll('.mc-option').forEach(b => {
			b.disabled = true;
			if (b.dataset.id === c.id) b.classList.add('correct');
			else if (b.dataset.id === id) b.classList.add('wrong');
		});
		const picked = byId[id];
		finishAnswer(c, correct, picked.capital, correct ? '' : `${esc(picked.capital)} is the capital of ${esc(picked.name)}.`);
	}

	function answerTyped(giveUp) {
		if (S.answered) return;
		const c = byId[S.queue[S.idx]];
		const inp = $('#test-input');
		const val = inp.value.trim();
		if (!giveUp && !val) { inp.focus(); return; }
		const r = giveUp ? { ok: false } : checkTyped(c, val);
		inp.disabled = true; $('#test-submit').disabled = true; $('#test-giveup').disabled = true;
		inp.className = Typo.fb(r.ok);
		let note = r.ok === 'near' ? Typo.note(val) : '';
		if (!r.ok && r.close) note = `So close — check the spelling (you typed “${esc(val)}”).`;
		else if (!r.ok && !giveUp) note = `You typed “${esc(val)}”.`;
		finishAnswer(c, r.ok, giveUp ? '' : val, note);
	}
	$('#test-submit').addEventListener('click', () => answerTyped(false));
	$('#test-giveup').addEventListener('click', () => answerTyped(true));
	$('#test-input').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); answerTyped(false); } });

	function advance() {
		if (!S.answered) return;
		if (S.idx < S.queue.length - 1) { S.idx++; nextQuestion(); }
		else showSummary();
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
		if (S.mode === 'learn' && !S.answered && /^[1-4]$/.test(e.key)) {
			const b = document.querySelectorAll('.mc-option')[+e.key - 1]; if (b) b.click();
		}
	});

	$('#exit-play').addEventListener('click', async () => {
		if (S.results.length && !(await askUser('Exit this round? Answers so far are still saved to your progress.'))) return;
		exitToSetup();
	});

	function showSummary() {
		const all = Round.merge(S.results), right = all.filter(r => r.correct === true), wrong = all.filter(r => !r.correct), nRight = S.results.filter(r => r.correct === true).length;
		const total = Typo.counted(S.results);
		$('#summary-title').textContent = S.isRedo ? 'Redo complete' : 'Round complete';
		$('#summary-score').innerHTML = `${nRight} / ${total}<small>${wrong.length ? `${wrong.length} to go` : (!nRight ? '' : S.isRedo ? 'all fixed! 🎉' : 'perfect! 🎉')}${Typo.tail(S.results)}</small>`;
		$('#redo-btn').hidden = !wrong.length;
		$('#redo-btn').textContent = `Redo the ${wrong.length} I missed`;
		$('#replay-btn').className = wrong.length ? 'btn-secondary' : 'btn-primary';
		const list = $('#summary-list'); list.innerHTML = '';
		const row = (r) => {
			const c = byId[r.id];
			const li = document.createElement('li'); li.className = Typo.cls(r.correct);
			const yours = r.correct !== true ? `<span class="yours">${r.given ? 'You said: ' + esc(r.given) : 'Skipped'}</span>` : '';
			li.innerHTML = `<span>${esc(c.name)}${Round.times(r)}${yours}</span><span class="res">${Typo.sym(r.correct)} ${esc(c.capital)}</span>`;
			return li;
		};
		const section = t => { const li = document.createElement('li'); li.className = 'section'; li.textContent = t; return li; };
		if (wrong.length) { list.appendChild(section('Missed')); wrong.forEach(r => list.appendChild(row(r))); }
		const near = all.filter(r => r.correct === 'near');
		if (near.length) { list.appendChild(section('One-letter typos (not counted)')); near.forEach(r => list.appendChild(row(r))); }
		if (right.length) { list.appendChild(section('Got right')); right.forEach(r => list.appendChild(row(r))); }
		$('#qbar-fill').style.width = '100%';
		show('summary');
		renderResultsMap();
	}
	$('#redo-btn').addEventListener('click', () => {
		const missed = Round.merge(S.results).filter(r => !r.correct).map(r => r.id);
		if (missed.length) startRound(missed, true);
	});
	$('#replay-btn').addEventListener('click', () => startRound(S.fullSet, false));
	$('#exit-btn').addEventListener('click', exitToSetup);

	function exitToSetup() {
		show('setup');
		updateProgress(); renderCountryList(); syncContinentSlider(); updateSetup();
		renderWorld();
	}

	// ---------- my progress (stats) ----------
	S.statMetric = 'learn'; S.statSel = null;
	const HEAT = d3.interpolateRgbBasis(['#3b6fd8', '#f2f2f2', '#e0393e']);
	const fmtDate = t => t ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
	function statCount(id, metric) {
		const p = progress[id]; if (!p) return 0;
		if (metric === 'learn') return p.learnN || 0;
		if (metric === 'test') return p.testN || 0;
		return (p.learnN || 0) + (p.testN || 0);
	}
	function heatScale() {
		const max = d3.max(PLAYABLE, c => statCount(c.id, S.statMetric)) || 0;
		return { max, color: n => n <= 0 ? null : HEAT(max > 1 ? (n - 1) / (max - 1) : 0) };
	}
	function updateLegend(max) {
		const lg = $('#heat-legend');
		if (!max) { lg.innerHTML = '<span class="muted">Nothing practiced yet in this mode.</span>'; return; }
		lg.innerHTML = `<div class="heat-bar"></div><div class="heat-ticks"><span>1×</span>${max > 2 ? `<span>${Math.round((1 + max) / 2)}×</span>` : ''}${max > 1 ? `<span>${max}×</span>` : ''}</div>
			<div class="heat-none"><span class="swatch-none"></span> not practiced</div>`;
	}

	function renderStatsList() {
		const box = $('#stats-list'); box.innerHTML = '';
		const learnedAll = PLAYABLE.filter(c => isLearned(c.id)).length;
		const practiced = PLAYABLE.filter(c => statCount(c.id, 'total') > 0).length;
		$('#stats-overall').textContent = `${learnedAll} / ${PLAYABLE.length} learned · ${practiced} practiced at least once`;
		CONTINENTS.forEach(ct => {
			const items = PLAYABLE.filter(c => c.continent === ct);
			const nL = items.filter(c => isLearned(c.id)).length;
			const sec = document.createElement('section'); sec.className = 'panel stat-group';
			sec.innerHTML = `<h2 class="stat-head"><span><span class="swatch" style="background:${CONT_COLORS[ct]}"></span>${ct}</span><span class="muted">${nL} / ${items.length} learned</span></h2>`;
			items.forEach(c => {
				const p = progress[c.id] || {};
				const row = document.createElement('div');
				row.className = 'stat-row' + (S.statSel === c.id ? ' selected' : ''); row.dataset.id = c.id;
				const learnLine = p.learnN ? `<b>Learn</b> ${p.learnN}× · ${p.learnRight || 0} right · last ${fmtDate(p.lastLearn)}` : '<b>Learn</b> not yet';
				const testLine = p.testN ? `<b>Test</b> ${p.testN}× · ${p.testRight || 0} right · last ${fmtDate(p.lastTest)}` : '<b>Test</b> not yet';
				row.innerHTML = `<div class="stat-top"><span class="stat-name">${esc(c.name)}</span>${isLearned(c.id) ? '<span class="badge">✓ learned</span>' : ''}<span class="stat-cap">${esc(c.capital)}</span></div>
					<div class="stat-meta">${learnLine}</div><div class="stat-meta">${testLine}</div>`;
				row.addEventListener('click', () => selectStat(c.id, true));
				sec.appendChild(row);
			});
			box.appendChild(sec);
		});
	}

	let statPaths = null, statDots = null, statProj = null;
	function renderStatsMap() {
		currentRender = renderStatsMap;
		const [w, h] = mapSize();
		svg.attr('viewBox', `0 0 ${w} ${h}`).selectAll('*').remove();
		hideTip();
		statProj = d3.geoNaturalEarth1().fitExtent([[10, 10], [w - 10, h - 10]], { type: 'Sphere' });
		const path = d3.geoPath(statProj);
		const { max, color } = heatScale();
		updateLegend(max);
		const fill = c => (c.playable && color(statCount(c.id, S.statMetric))) || (c.playable ? 'var(--land)' : '#2a1238');
		mapG = svg.append('g');
		mapG.append('path').attr('class', 'sphere').attr('d', path({ type: 'Sphere' }));
		mapG.append('path').attr('class', 'graticule').attr('d', path(d3.geoGraticule10()));
		const tip = (ev, c) => {
			if (!c.playable) return showTip(ev, c.name);
			const p = progress[c.id] || {};
			showTip(ev, `${c.name} — Learn ${p.learnN || 0}× · Test ${p.testN || 0}×`);
		};
		statPaths = mapG.append('g').selectAll('path').data(ALL).join('path')
			.attr('class', c => 'country' + (c.playable ? ' clickable' : '') + (c.id === S.statSel ? ' stat-selected' : ''))
			.attr('d', c => path(c.feature)).attr('fill', fill)
			.on('mousemove', tip).on('mouseleave', hideTip)
			.on('click', (ev, c) => { if (c.playable) selectStat(c.id, false); });
		statDots = mapG.append('g').selectAll('circle').data(PLAYABLE.filter(c => c.tiny)).join('circle')
			.attr('class', c => 'tiny-dot' + (c.id === S.statSel ? ' stat-selected' : ''))
			.attr('cx', c => statProj(c.cap)[0]).attr('cy', c => statProj(c.cap)[1]).attr('r', 3.2).attr('fill', fill)
			.on('mousemove', tip).on('mouseleave', hideTip)
			.on('click', (ev, c) => selectStat(c.id, false));
		setupZoom(1, 40, k => statDots.attr('r', 3.2 / Math.sqrt(k) + 0.6 / k));
	}
	function selectStat(id, zoomTo) {
		S.statSel = id;
		if (statPaths) { statPaths.classed('stat-selected', c => c.id === id); statPaths.filter(c => c.id === id).raise(); }
		if (statDots) statDots.classed('stat-selected', c => c.id === id);
		document.querySelectorAll('.stat-row').forEach(r => r.classList.toggle('selected', r.dataset.id === id));
		const row = document.querySelector(`.stat-row[data-id="${id}"]`);
		if (row) {
			row.scrollIntoView({ behavior: 'smooth', block: 'center' });
			row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash');
		}
		if (zoomTo && statProj) {
			const c = byId[id], [w, h] = mapSize();
			const b = d3.geoPath(statProj).bounds({ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: focusParts(c) } });
			const bw = Math.max(b[1][0] - b[0][0], 1), bh = Math.max(b[1][1] - b[0][1], 1);
			const k = Math.max(1, Math.min(30, 0.35 / Math.max(bw / w, bh / h)));
			const tx = w / 2 - k * (b[0][0] + bw / 2), ty = h / 2 - k * (b[0][1] + bh / 2);
			svg.transition().duration(700).call(zoom.transform, d3.zoomIdentity.translate(tx, ty).scale(k));
		}
	}
	function openStats() {
		show('stats');
		renderStatsList();
		renderStatsMap();
		$('#sidebar').scrollTop = 0;
	}
	bindSeg('stat-metric', v => { S.statMetric = v; renderStatsMap(); });
	document.querySelectorAll('#main-tabs .tab').forEach(t => t.addEventListener('click', () => {
		if (t.dataset.view === 'stats') openStats(); else if (t.dataset.view === 'ql' || t.dataset.view === 'daily') openQL(t.dataset.view); else if (t.dataset.view === 'mini') openMini(); else exitToSetup();
	}));

	// ---------- quick learn ----------
	function renderLevelMap(levelOf, upNext, K) {
		currentRender = () => renderLevelMap(levelOf, upNext, K);
		const [w, h] = mapSize();
		svg.attr('viewBox', `0 0 ${w} ${h}`).selectAll('*').remove();
		hideTip();
		const proj = d3.geoNaturalEarth1().fitExtent([[10, 10], [w - 10, h - 10]], { type: 'Sphere' });
		const path = d3.geoPath(proj);
		const fill = c => !c.playable ? '#2a1238' : upNext.has(c.id) ? K.UP_NEXT_COLOR : (levelOf(c.id) ? K.LEVEL_COLORS[levelOf(c.id)] : 'var(--land)');
		const lvlName = l => l === 0 ? 'not started' : l >= K.MAX ? 'mastered' : 'level ' + l;
		const tip = (ev, c) => showTip(ev, c.playable ? `${c.name} — ${upNext.has(c.id) ? 'up next' : lvlName(levelOf(c.id))}` : c.name);
		mapG = svg.append('g');
		mapG.append('path').attr('class', 'sphere').attr('d', path({ type: 'Sphere' }));
		mapG.append('path').attr('class', 'graticule').attr('d', path(d3.geoGraticule10()));
		mapG.append('g').selectAll('path').data(ALL).join('path').attr('class', 'country')
			.attr('d', c => path(c.feature)).attr('fill', fill).on('mousemove', tip).on('mouseleave', hideTip);
		const dots = mapG.append('g').selectAll('circle').data(PLAYABLE.filter(c => c.tiny)).join('circle').attr('class', 'tiny-dot')
			.attr('cx', c => proj(c.cap)[0]).attr('cy', c => proj(c.cap)[1]).attr('r', 3.2).attr('fill', fill)
			.on('mousemove', tip).on('mouseleave', hideTip);
		setupZoom(1, 40, k => dots.attr('r', 3.2 / Math.sqrt(k) + 0.6 / k));
		$('#map-help').textContent = 'Colored by Quick Learn level · pink = up next';
	}
	// reverse questions show the whole world with nothing marked until you answer
	function renderBlankWorld() {
		currentRender = renderBlankWorld;
		const [w, h] = mapSize();
		svg.attr('viewBox', `0 0 ${w} ${h}`).selectAll('*').remove();
		hideTip();
		const path = d3.geoPath(d3.geoNaturalEarth1().fitExtent([[10, 10], [w - 10, h - 10]], { type: 'Sphere' }));
		mapG = svg.append('g');
		mapG.append('path').attr('class', 'sphere').attr('d', path({ type: 'Sphere' }));
		mapG.append('path').attr('class', 'graticule').attr('d', path(d3.geoGraticule10()));
		mapG.append('g').selectAll('path').data(ALL).join('path').attr('class', 'country').attr('d', c => path(c.feature)).attr('fill', 'var(--land)');
		setupZoom(1, 40);
	}
	const bySize = list => list.slice().sort((a, b) => b.area - a.area).map(c => c.id);
	const QL = window.QuickLearn({
		daily: { noun: 'capital' },
		reviewToggles: [{ key: 'reverse', label: 'Mix in reverse questions', note: '(name the country)', def: false }],
		reverse: {
			can: id => { const a = norm(byId[id].name), b = norm(byId[id].capital); return !a.includes(b) && !b.includes(a); },   // Mexico City would give it away
			promptHTML: id => `<strong>${esc(byId[id].capital)}</strong> is the capital of which country?`,
			mcOptions: id => { const c = byId[id]; return shuffle([c, ...pickDistractors(c, 3)]).map(o => ({ label: o.name, ok: o.id === id, note: o.id === id ? '' : `The capital of ${esc(o.name)} is ${esc(o.capital)}.` })); },
			check: (id, v) => checkName(byId[id], v),
			placeholder: 'Type the country',
			answerHTML: id => `<span class="answer">${esc(byId[id].name)}</span>`
		},
		root: $('#step-ql'),
		storageKey: 'capitalsTrainer.quicklearn.v1',
		allIds: PLAYABLE.map(c => c.id),
		exists: id => !!(byId[id] && byId[id].playable),
		paths: [
			{ id: 'continents', label: 'Continent by continent', note: 'Works through one continent at a time, biggest countries first, then moves to the next.',
				options: [{ key: 'start', label: 'Start with', choices: CONTINENTS.map(c => [c, c]) }] },
			{ id: 'one', label: 'One continent', note: 'Only this continent, biggest countries first.',
				options: [{ key: 'continent', label: 'Continent', choices: CONTINENTS.map(c => [c, c]) }] }
		],
		defaultPath: { id: 'continents', opts: { start: 'Europe', continent: 'Europe' } },
		pathOrder: p => {
			if (p.id === 'one') return bySize(PLAYABLE.filter(c => c.continent === p.opts.continent));
			const i = Math.max(0, CONTINENTS.indexOf(p.opts.start));
			return CONTINENTS.slice(i).concat(CONTINENTS.slice(0, i)).flatMap(ct => bySize(PLAYABLE.filter(c => c.continent === ct)));
		},
		title: id => byId[id].name,
		answerText: id => byId[id].capital,
		feedbackAnswer: id => answerLine(byId[id]),
		studyHTML: id => { const c = byId[id]; return `<div class="ql-study-q">${esc(c.name)} · ${esc(c.continent)}</div><div class="ql-study-a">${esc(c.capital)}</div>`
			+ ((c.alts || []).length ? `<div class="ql-study-extra">Also accepted: ${c.alts.map(esc).join(', ')}</div>` : ''); },
		promptHTML: (id, revealed) => promptFor(byId[id], revealed),
		mcOptions: id => { const c = byId[id]; return shuffle([c, ...pickDistractors(c, 3)]).map(o => ({ label: o.capital, ok: o.id === id, note: o.id === id ? '' : `${esc(o.capital)} is the capital of ${esc(o.name)}.` })); },
		checkTyped: (id, v) => checkTyped(byId[id], v),
		placeholder: () => 'Type the capital',
		record, isLearned,
		getProgress: () => JSON.stringify(progress),
		setProgress: str => { progress = JSON.parse(str); saveProgress(); },
		renderItem: (id, revealed, hide, rev) => { S.queue = [id]; S.idx = 0; S.answered = revealed; if (rev && !revealed) renderBlankWorld(); else renderPlay(); $('#map-help').textContent = 'Scroll to zoom · drag to pan'; },
		renderHome: renderLevelMap,
		setTabsVisible: v => { $('#main-tabs').hidden = !v; },
		settingsNote: 'Uses your Easy/Hard, country-name and neighbor-name settings from the Play tab.'
	});
	function openQL(page) { show(page); QL.open(page); $('#sidebar').scrollTop = 0; }
	$('#open-stats').addEventListener('click', openStats);

	// ---------- mini games ----------
	// flags are emoji built from each country's two-letter code
	const ISO2 = { AFG:'AF',AGO:'AO',ALB:'AL',AND:'AD',ARE:'AE',ARG:'AR',ARM:'AM',ATG:'AG',AUS:'AU',AUT:'AT',AZE:'AZ',BDI:'BI',BEL:'BE',BEN:'BJ',BFA:'BF',BGD:'BD',BGR:'BG',BHR:'BH',BHS:'BS',BIH:'BA',BLR:'BY',BLZ:'BZ',BOL:'BO',BRA:'BR',BRB:'BB',BRN:'BN',BTN:'BT',BWA:'BW',CAF:'CF',CAN:'CA',CHE:'CH',CHL:'CL',CHN:'CN',CIV:'CI',CMR:'CM',COD:'CD',COG:'CG',COL:'CO',COM:'KM',CPV:'CV',CRI:'CR',CUB:'CU',CYP:'CY',CZE:'CZ',DEU:'DE',DJI:'DJ',DMA:'DM',DNK:'DK',DOM:'DO',DZA:'DZ',ECU:'EC',EGY:'EG',ERI:'ER',ESP:'ES',EST:'EE',ETH:'ET',FIN:'FI',FJI:'FJ',FRA:'FR',FSM:'FM',GAB:'GA',GBR:'GB',GEO:'GE',GHA:'GH',GIN:'GN',GMB:'GM',GNB:'GW',GNQ:'GQ',GRC:'GR',GRD:'GD',GTM:'GT',GUY:'GY',HND:'HN',HRV:'HR',HTI:'HT',HUN:'HU',IDN:'ID',IND:'IN',IRL:'IE',IRN:'IR',IRQ:'IQ',ISL:'IS',ISR:'IL',ITA:'IT',JAM:'JM',JOR:'JO',JPN:'JP',KAZ:'KZ',KEN:'KE',KGZ:'KG',KHM:'KH',KIR:'KI',KNA:'KN',KOR:'KR',KOS:'XK',KWT:'KW',LAO:'LA',LBN:'LB',LBR:'LR',LBY:'LY',LCA:'LC',LIE:'LI',LKA:'LK',LSO:'LS',LTU:'LT',LUX:'LU',LVA:'LV',MAR:'MA',MCO:'MC',MDA:'MD',MDG:'MG',MDV:'MV',MEX:'MX',MHL:'MH',MKD:'MK',MLI:'ML',MLT:'MT',MMR:'MM',MNE:'ME',MNG:'MN',MOZ:'MZ',MRT:'MR',MUS:'MU',MWI:'MW',MYS:'MY',NAM:'NA',NER:'NE',NGA:'NG',NIC:'NI',NLD:'NL',NOR:'NO',NPL:'NP',NRU:'NR',NZL:'NZ',OMN:'OM',PAK:'PK',PAN:'PA',PER:'PE',PHL:'PH',PLW:'PW',PNG:'PG',POL:'PL',PRK:'KP',PRT:'PT',PRY:'PY',PSX:'PS',QAT:'QA',ROU:'RO',RUS:'RU',RWA:'RW',SAU:'SA',SDN:'SD',SDS:'SS',SEN:'SN',SGP:'SG',SLB:'SB',SLE:'SL',SLV:'SV',SMR:'SM',SOM:'SO',SRB:'RS',STP:'ST',SUR:'SR',SVK:'SK',SVN:'SI',SWE:'SE',SWZ:'SZ',SYC:'SC',SYR:'SY',TCD:'TD',TGO:'TG',THA:'TH',TJK:'TJ',TKM:'TM',TLS:'TL',TON:'TO',TTO:'TT',TUN:'TN',TUR:'TR',TUV:'TV',TWN:'TW',TZA:'TZ',UGA:'UG',UKR:'UA',URY:'UY',USA:'US',UZB:'UZ',VAT:'VA',VCT:'VC',VEN:'VE',VNM:'VN',VUT:'VU',WSM:'WS',YEM:'YE',ZAF:'ZA',ZMB:'ZM',ZWE:'ZW' };
	// flag images from the flag-icons set (MIT), bundled in flags/
	const flagOf = id => ISO2[id] ? `flags/${ISO2[id].toLowerCase()}.svg` : '';
	const flagImg = (id, cls) => `<img class="${cls}" src="${flagOf(id)}" alt="flag" draggable="false" />`;
	// other names people type for a country (accents, "the", spaces and symbols are ignored anyway)
	const NAME_ALTS = {
		USA: ['United States of America', 'USA', 'US', 'America'], GBR: ['UK', 'Great Britain', 'Britain'],
		CIV: ['Ivory Coast'], COD: ['DR Congo', 'DRC', 'Congo Kinshasa', 'Democratic Republic of Congo'],
		COG: ['Congo', 'Republic of Congo', 'Congo Brazzaville'], CZE: ['Czech Republic'], CPV: ['Cape Verde'],
		SWZ: ['Swaziland'], MKD: ['Macedonia'], MMR: ['Burma'], TLS: ['East Timor'], KOR: ['Korea', 'Republic of Korea'],
		PRK: ['DPRK'], FSM: ['Micronesia'], VAT: ['Vatican City', 'Holy See'], PSX: ['Palestinian Territories', 'State of Palestine'],
		STP: ['Sao Tome'], TUR: ['Turkiye'], NLD: ['Holland'], ARE: ['UAE', 'Emirates'], CAF: ['CAR'], BIH: ['Bosnia'],
		TTO: ['Trinidad'], ATG: ['Antigua'], KNA: ['St Kitts'], VCT: ['St Vincent'], VNM: ['Viet Nam'], LAO: ['Lao'],
		RUS: ['Russian Federation'], BRN: ['Brunei Darussalam'], GNB: ['Guinea Bissau'], PNG: ['Papua'], TWN: ['Republic of China'],
		BHS: ['Bahamas'], GMB: ['Gambia']
	};
	const normName = s => norm(String(s).replace(/^\s*the\s+/i, ''));
	const NAME_FORMS = Typo.lazy(() => ALL.flatMap(c => [c.name, ...(NAME_ALTS[c.id] || [])].map(normName)));
	function checkName(c, input) {
		const g = normName(input);
		if (!g) return { ok: false };
		const opts = [c.name, ...(NAME_ALTS[c.id] || [])].map(normName);
		return Typo.grade(opts, g, NAME_FORMS);
	}
	const KM = 6371;
	const kmBetween = (a, b) => d3.geoDistance(a, b) * KM;
	// how close a pin must be: about 15% of the country's width, between 30 and 300 km
	const pinTolerance = c => Math.max(30, Math.min(300, 0.15 * Math.sqrt(c.area) * KM));
	const fmtKm = d => d < 10 ? d.toFixed(1) + ' km' : Math.round(d).toLocaleString() + ' km';
	const knowsCapital = id => isLearned(id) || QL.levelOf(id) > 0;

	const MKEY = 'capitalsTrainer.mini.v1';
	let MS;
	try { MS = JSON.parse(localStorage.getItem(MKEY)) || {}; } catch (e) { MS = {}; }
	MS = Object.assign({ area: 'all', count: { outline: 10, pin: 10, flag: 10 }, neighbors: true, learnedOnly: true, last: {} }, MS);
	const saveMS = () => localStorage.setItem(MKEY, JSON.stringify(MS));
	const GAME_NAME = { outline: 'Name the outline', pin: 'Pin the capital', flag: 'Name the flag' };
	const M = { game: null, view: 'home', queue: [], idx: 0, results: [], answered: false, pin: null, proj: null, all: [] };

	function miniPool(game) {
		let list = PLAYABLE.filter(c => MS.area === 'all' || c.continent === MS.area);
		if (game === 'pin' && MS.learnedOnly) list = list.filter(c => knowsCapital(c.id));
		if (game === 'flag') list = list.filter(c => flagOf(c.id));
		return list;
	}
	function renderMiniHome() {
		$('#mini-area').innerHTML = ['all', ...CONTINENTS].map(a => `<button class="seg-btn ${MS.area === a ? 'active' : ''}" data-val="${a}">${a === 'all' ? 'Whole world' : a}</button>`).join('');
		$('#mini-neighbors').checked = MS.neighbors;
		$('#mini-learned').checked = MS.learnedOnly;
		document.querySelectorAll('#mini-home [data-game]').forEach(card => {
			const g = card.dataset.game, pool = miniPool(g), n = MS.count[g];
			card.querySelector('.mini-count').innerHTML = [10, 20, 50, 0].map(v => `<button class="seg-btn ${n === v ? 'active' : ''}" data-val="${v}">${v || 'All'}</button>`).join('');
			card.querySelector('.mini-desc').textContent = pool.length
				? `${n ? Math.min(n, pool.length) : pool.length} of ${pool.length} countries${MS.last[g] ? ` · last time ${MS.last[g]}` : ''}`
				: g === 'pin' && MS.learnedOnly ? 'No learned capitals here yet — untick “Only capitals I’ve learned”, or learn some first.' : 'No countries here.';
			card.querySelector('.mini-go').disabled = !pool.length;
		});
	}
	$('#mini-area').addEventListener('click', e => { const b = e.target.closest('.seg-btn'); if (!b) return; MS.area = b.dataset.val; saveMS(); renderMiniHome(); });
	document.querySelectorAll('#mini-home [data-game]').forEach(card => {
		const g = card.dataset.game;
		card.querySelector('.mini-count').addEventListener('click', e => { const b = e.target.closest('.seg-btn'); if (!b) return; MS.count[g] = +b.dataset.val; saveMS(); renderMiniHome(); });
		card.querySelector('.mini-go').addEventListener('click', () => {
			const pool = shuffle(miniPool(g)).map(c => c.id);
			startMini(g, MS.count[g] ? pool.slice(0, MS.count[g]) : pool, false);
		});
	});
	$('#mini-neighbors').addEventListener('change', e => { MS.neighbors = e.target.checked; saveMS(); });
	$('#mini-learned').addEventListener('change', e => { MS.learnedOnly = e.target.checked; saveMS(); renderMiniHome(); });

	// phone, flag game: the blank world map steps aside so the whole flag fits; it's back once you answer
	const flagOnly = on => $('#app').classList.toggle('flag-only', on);
	function miniView(v) {
		M.view = v;
		$('#mini-home').hidden = v !== 'home'; $('#mini-play').hidden = v !== 'play'; $('#mini-done').hidden = v !== 'done';
		$('#main-tabs').hidden = v !== 'home';
		$('#map').classList.toggle('mini-pinning', v === 'play' && M.game === 'pin');
		if (v !== 'play') flagOnly(false);
	}
	function openMini() {
		show('mini');
		miniView('home');
		renderMiniHome();
		renderWorldPlain();
		$('#sidebar').scrollTop = 0;
	}
	function startMini(game, ids, isRedo) {
		M.game = game; M.queue = ids; M.idx = 0; M.results = []; M.isRedo = isRedo;
		if (!isRedo) M.all = ids;
		$('#mini-label').textContent = GAME_NAME[game] + (isRedo ? ' · Redo' : '') + (MS.area === 'all' ? '' : ' · ' + MS.area);
		$('#mini-type-ui').hidden = game === 'pin';
		$('#mini-pin-ui').hidden = game !== 'pin';
		miniView('play');
		miniQuestion();
	}
	function miniQuestion() {
		M.answered = false; M.pin = null;
		const c = byId[M.queue[M.idx]], n = M.queue.length;
		$('#mini-progress').textContent = `Question ${M.idx + 1} of ${n}`;
		$('#mini-score').textContent = `${M.results.filter(r => r.correct === true).length} correct`;
		$('#mini-bar').style.width = (100 * M.idx / n) + '%';
		flagOnly(M.game === 'flag');
		if (M.game === 'flag') $('#sidebar').scrollTop = 0;
		const fl = $('#mini-flag'); fl.hidden = M.game !== 'flag'; fl.className = 'mini-flag'; fl.innerHTML = M.game === 'flag' ? flagImg(c.id, 'mini-flag-img') : '';
		$('#mini-prompt').innerHTML = M.game === 'outline' ? 'Which country is <strong>this</strong>?'
			: M.game === 'flag' ? 'Whose flag is <strong>this</strong>?'
			: `Click where the capital of <strong>${esc(c.name)}</strong> is.`;
		const fb = $('#mini-feedback'); fb.className = 'feedback'; fb.innerHTML = '';
		$('#mini-next').hidden = true;
		if (M.game === 'pin') {
			$('#mini-pin-idk').disabled = false;
			$('#mini-keys').textContent = 'Scroll to zoom, drag to pan, click to drop your pin. Enter for next.';
		} else {
			const inp = $('#mini-input'); inp.value = ''; inp.disabled = false; inp.className = '';
			$('#mini-guess').disabled = false; $('#mini-idk').disabled = false;
			setTimeout(() => inp.focus(), 0);
			$('#mini-keys').textContent = 'Enter to guess, Enter again for next. Accents, spaces and “the” don’t matter.';
		}
		renderMini();
	}

	// map for a mini-game question: the country framed (outline / pin), or the plain world (flag)
	function frameProj(c, w, h, wide) {
		const focus = { type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: focusParts(c) } };
		const center = d3.geoCentroid(focus);
		const pad = Math.min(w, h) * (wide ? 0.2 : 0.09);
		const mk = obj => d3.geoAzimuthalEqualArea().rotate([-center[0], -center[1]]).clipAngle(90).fitExtent([[pad, pad], [w - pad, h - pad]], obj);
		const proj = mk(focus);
		if (wide) { const minView = mk(d3.geoCircle().center(center).radius(1.2)()); if (minView.scale() < proj.scale()) proj.scale(minView.scale()).translate(minView.translate()); }
		return proj.clipExtent([[0, 0], [w, h]]);
	}
	function renderWorldPlain(highlight) {
		const [w, h] = mapSize();
		svg.attr('viewBox', `0 0 ${w} ${h}`).selectAll('*').remove();
		hideTip();
		const proj = d3.geoNaturalEarth1().fitExtent([[10, 10], [w - 10, h - 10]], { type: 'Sphere' });
		const path = d3.geoPath(proj);
		mapG = svg.append('g');
		mapG.append('path').attr('class', 'sphere').attr('d', path({ type: 'Sphere' }));
		mapG.append('path').attr('class', 'graticule').attr('d', path(d3.geoGraticule10()));
		mapG.append('g').selectAll('path').data(ALL).join('path').attr('class', 'country').attr('d', c => path(c.feature))
			.attr('fill', c => c.playable && (MS.area === 'all' || c.continent === MS.area) ? 'var(--land)' : '#2a1238');
		M.proj = proj; M.path = path;
		setupZoom(1, 40, miniZoom);
		currentRender = () => renderWorldPlain(highlight);
		$('#map-help').textContent = 'Scroll to zoom · drag to pan';
	}
	function miniZoom(k) {
		if (!mapG) return;
		mapG.selectAll('.mini-mark').attr('transform', function () { return `translate(${this.dataset.x},${this.dataset.y}) scale(${1 / k})`; });
		mapG.selectAll('.country-label').style('font-size', `${15 / k}px`).style('stroke-width', `${4 / k}px`);
	}
	function renderMini() {
		if (M.view !== 'play' || !M.queue.length) return;
		currentRender = renderMini;
		const c = byId[M.queue[M.idx]];
		if (M.game === 'flag') { renderWorldPlain(); currentRender = renderMini; if (M.answered) miniReveal(false); return; }
		const [w, h] = mapSize();
		svg.attr('viewBox', `0 0 ${w} ${h}`).selectAll('*').remove();
		hideTip();
		const wide = M.game === 'pin' || MS.neighbors;
		const proj = frameProj(c, w, h, wide), path = d3.geoPath(proj);
		mapG = svg.append('g');
		mapG.append('path').attr('class', 'graticule').attr('d', path(d3.geoGraticule().step([5, 5])()));
		if (wide) {
			const nbs = (c.nb && c.nb.length ? c.nb : (c.near || [])).filter(id => byId[id]).map(id => byId[id]);
			mapG.append('g').selectAll('path').data(nbs).join('path').attr('class', 'neighbor').attr('d', n => path(n.feature));
		}
		mapG.append('path').attr('class', 'target').attr('d', path(c.feature));
		M.proj = proj; M.path = path;
		setupZoom(0.5, 30, miniZoom);
		$('#map-help').textContent = M.game === 'pin' ? 'Scroll to zoom · drag to pan · click to pin' : 'Scroll to zoom · drag to pan';
		if (M.pin) miniMark(M.pin, 'mini-pin-dot', '');
		if (M.answered) miniReveal(false);
	}
	// a marker that keeps its size whatever the zoom
	function miniMark(lonlat, cls, label, labelCls) {
		const p = M.proj(lonlat); if (!p) return;
		const k = d3.zoomTransform(svg.node()).k;
		const g = mapG.append('g').attr('class', 'mini-mark').attr('data-x', p[0]).attr('data-y', p[1]).attr('transform', `translate(${p[0]},${p[1]}) scale(${1 / k})`);
		if (cls === 'cap') { g.append('circle').attr('class', 'cap-ring').attr('r', 7); g.append('circle').attr('class', 'cap-dot').attr('r', 7); }
		else g.append('circle').attr('class', cls).attr('r', 6);
		if (label) { const [w] = mapSize(), right = p[0] < w - 200; g.append('text').attr('class', labelCls || 'cap-label').attr('x', right ? 13 : -13).attr('y', 5).attr('text-anchor', right ? 'start' : 'end').text(label); }
	}
	function countryLabel(c) {
		const [w, h] = mapSize(), k = d3.zoomTransform(svg.node()).k;
		let p = M.path.centroid({ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: focusParts(c) } });
		if (!p || isNaN(p[0])) return;
		if (M.game !== 'flag') p = [Math.max(60, Math.min(w - 60, p[0])), Math.max(22, Math.min(h - 12, p[1]))];
		mapG.append('text').attr('class', 'country-label').attr('x', p[0]).attr('y', p[1] - (M.game === 'pin' ? 22 : 0)).attr('text-anchor', 'middle').text(c.name)
			.style('font-size', `${15 / k}px`).style('stroke-width', `${4 / k}px`);
	}
	// show the answer on the map
	function miniReveal(animate) {
		const c = byId[M.queue[M.idx]];
		if (M.game === 'outline') countryLabel(c);
		if (M.game === 'pin') {
			if (M.pin) mapG.insert('path', '.mini-mark').attr('class', 'mini-line').attr('d', M.path({ type: 'LineString', coordinates: [M.pin, c.cap] }));
			mapG.selectAll('.mini-mark').remove();
			if (M.pin) miniMark(M.pin, 'mini-pin-dot', M.res && M.res.km != null ? fmtKm(M.res.km) : '', 'mini-pin-label');
			miniMark(c.cap, 'cap', c.capital);
		}
		if (M.game === 'flag') {
			const f = { type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: c.geom } };
			mapG.append('path').attr('class', 'mini-flag-target').attr('d', M.path(f));
			if (c.tiny) miniMark(c.cap, 'cap', '');
			countryLabel(c);
			if (animate) {
				const [w, h] = mapSize(), b = M.path.bounds({ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: focusParts(c) } });
				const bw = Math.max(b[1][0] - b[0][0], 1), bh = Math.max(b[1][1] - b[0][1], 1);
				const k = Math.max(1, Math.min(24, 0.35 / Math.max(bw / w, bh / h)));
				svg.transition().duration(700).call(zoom.transform, d3.zoomIdentity.translate(w / 2 - k * (b[0][0] + bw / 2), h / 2 - k * (b[0][1] + bh / 2)).scale(k));
			}
		}
	}
	svg.on('click.mini', ev => {
		if (S.screen !== 'mini' || M.view !== 'play' || M.game !== 'pin' || M.answered || ev.defaultPrevented || !M.proj) return;
		const ll = M.proj.invert(d3.pointer(ev, mapG.node()));
		if (!ll || isNaN(ll[0])) return;
		M.pin = ll;
		const c = byId[M.queue[M.idx]], km = kmBetween(ll, c.cap), tol = pinTolerance(c);
		miniAnswer(km <= tol, { km }, km <= tol ? `${fmtKm(km)} from ${esc(c.capital)} — close enough.`
			: `${fmtKm(km)} off${km <= tol * 2 ? ' — close, but not quite' : ''}. Needed within ${fmtKm(tol)}.`);
	});
	function miniAnswer(correct, extra, note) {
		if (M.answered) return;
		const c = byId[M.queue[M.idx]];
		M.answered = true; M.res = extra || {};
		M.results.push(Object.assign({ id: c.id, correct }, extra || {}));
		const fb = $('#mini-feedback');
		fb.className = 'feedback ' + (Typo.fb(correct));
		const ans = M.game === 'pin' ? `<span class="answer">${esc(c.capital)}</span><span class="answer-country">, capital of <b>${esc(c.name)}</b></span>`
			: `<span class="answer">${esc(c.name)}</span>${M.game === 'flag' ? '' : `<span class="answer-country"> · capital ${esc(c.capital)}</span>`}`;
		fb.innerHTML = (correct === 'near' ? `≈ Almost — it's ${ans}` : correct ? `✓ Correct — ${ans}` : `✗ It's ${ans}`) + (note ? `<span class="note">${note}</span>` : '');
		$('#mini-score').textContent = `${M.results.filter(r => r.correct === true).length} correct`;
		if (M.game === 'flag') { $('#mini-flag').classList.add('small'); flagOnly(false); renderWorldPlain(); currentRender = renderMini; }
		$('#mini-pin-idk').disabled = true;
		const last = M.idx === M.queue.length - 1, nb = $('#mini-next');
		nb.hidden = false; nb.innerHTML = last ? 'See results &rarr;' : 'Next &rarr;';
		setTimeout(() => nb.focus(), 0);
		miniReveal(true);
	}
	function miniTyped(giveUp) {
		if (M.answered) return;
		const c = byId[M.queue[M.idx]], inp = $('#mini-input'), val = inp.value.trim();
		if (!giveUp && !val) { inp.focus(); return; }
		const r = giveUp ? { ok: false } : checkName(c, val);
		inp.disabled = true; $('#mini-guess').disabled = true; $('#mini-idk').disabled = true;
		inp.className = Typo.fb(r.ok);
		miniAnswer(r.ok, { given: giveUp ? '' : val },
			r.ok === 'near' ? Typo.note(val) : !r.ok && r.close ? `So close — check the spelling (you typed “${esc(val)}”).` : !r.ok && !giveUp ? `You typed “${esc(val)}”.` : '');
	}
	$('#mini-guess').addEventListener('click', () => miniTyped(false));
	$('#mini-idk').addEventListener('click', () => miniTyped(true));
	$('#mini-input').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); miniTyped(false); } });
	$('#mini-pin-idk').addEventListener('click', () => miniAnswer(false, { km: null }, 'Skipped.'));
	function miniAdvance() {
		if (!M.answered) return;
		if (M.idx < M.queue.length - 1) { M.idx++; miniQuestion(); } else miniDone();
	}
	$('#mini-next').addEventListener('click', miniAdvance);
	window.addSkip($('#mini-next'), () => {
		if (M.answered) return;
		M.queue = M.queue.filter((_, i) => i !== M.idx);
		if (M.idx < M.queue.length) miniQuestion(); else if (M.results.length) miniDone(); else openMini();
	});
	document.addEventListener('keydown', e => {
		if (S.screen !== 'mini' || M.view !== 'play') return;
		if (e.key === 'Enter' && M.answered && !e.repeat && document.activeElement !== $('#mini-next')) { e.preventDefault(); miniAdvance(); }
	});
	$('#mini-exit').addEventListener('click', async () => {
		if (M.results.length && !(await askUser('Exit this round?'))) return;
		openMini();
	});
	function miniDone() {
		const right = M.results.filter(r => r.correct === true), wrong = M.results.filter(r => !r.correct), n = Typo.counted(M.results);
		if (!M.isRedo) { MS.last[M.game] = `${right.length} / ${n}`; saveMS(); }
		$('#mini-done-title').textContent = GAME_NAME[M.game] + (M.isRedo ? ' · redo complete' : ' · round complete');
		const dists = M.results.filter(r => r.km != null).map(r => r.km);
		const extra = M.game === 'pin' && dists.length ? ` · ${fmtKm(d3.median(dists))} off on average (median)` : '';
		$('#mini-done-score').innerHTML = `${right.length} / ${n}<small>${wrong.length ? `${wrong.length} missed` : right.length ? 'perfect! 🎉' : ''}${extra}${Typo.tail(M.results)}</small>`;
		$('#mini-redo').hidden = !wrong.length;
		$('#mini-redo').textContent = `Redo the ${wrong.length} I missed`;
		const row = r => {
			const c = byId[r.id];
			const yours = r.correct === true ? '' : `<span class="yours">${M.game === 'pin' ? (r.km != null ? `${fmtKm(r.km)} off` : 'Skipped') : r.given ? 'You said: ' + esc(r.given) : 'Skipped'}</span>`;
			const left = M.game === 'flag' ? `${flagImg(c.id, 'mini-row-flag')} ` : '';
			return `<li class="${Typo.cls(r.correct)}"><span>${left}${esc(c.name)}${yours}</span><span class="res">${Typo.sym(r.correct)} ${M.game === 'pin' ? esc(c.capital) + (r.correct ? ` <span class="muted">${fmtKm(r.km)}</span>` : '') : ''}</span></li>`;
		};
		$('#mini-done-list').innerHTML = (wrong.length ? '<li class="section">Missed</li>' + wrong.map(row).join('') : '')
			+ Typo.listHTML(M.results, row) + (right.length ? '<li class="section">Got right</li>' + right.map(row).join('') : '');
		$('#mini-bar').style.width = '100%';
		miniView('done');
		// world map with the round's countries colored right / wrong
		renderWorldPlain();
		const res = Object.fromEntries(M.results.map(r => [r.id, r.correct]));
		mapG.selectAll('path.country').attr('class', c => 'country' + (c.id in res ? (' res-' + Typo.cls(res[c.id])) : ''))
			.on('mousemove', (ev, c) => showTip(ev, c.playable ? `${c.name} — ${c.capital}` : c.name)).on('mouseleave', hideTip);
	}
	$('#mini-redo').addEventListener('click', () => { const m = M.results.filter(r => !r.correct).map(r => r.id); if (m.length) startMini(M.game, shuffle(m), true); });
	$('#mini-again').addEventListener('click', () => {
		const pool = shuffle(miniPool(M.game)).map(c => c.id);
		startMini(M.game, MS.count[M.game] ? pool.slice(0, MS.count[M.game]) : pool, false);
	});
	$('#mini-home-btn').addEventListener('click', openMini);

	// ---------- init ----------
	renderCountryList();
	syncContinentSlider();
	updateProgress();
	updateSetup();
	openQL('daily');

	// expose for debugging
	window.__capitals = { S, checkName, ALL, byId, PLAYABLE, norm, checkTyped, focusParts, M, MS, flagOf, pinTolerance };
})();
