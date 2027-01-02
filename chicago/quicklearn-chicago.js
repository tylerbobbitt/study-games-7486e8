/* Quick Learn for the Chicago Street Trainer: plugs the shared quicklearn.js engine into this map.
   Default path = Chicago's 60 major streets, downtown outward. Also: one neighborhood, or every street. */
(function () {
	'use strict';
	const $ = s => document.querySelector(s);
	const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const ALL = Object.keys(streetdata);
	const MAJOR = {};
	majorStreets.forEach(m => { MAJOR[m.key] = m; });

	// ---------- names ----------
	const title = w => w.charAt(0) + w.slice(1).toLowerCase();
	function displayName(key) {
		if (MAJOR[key]) return MAJOR[key].label;
		if (/^\d+(ST|ND|RD|TH)$/.test(key)) return key.replace(/(\d+)(ST|ND|RD|TH)/, (m, n, s) => n + s.toLowerCase()) + ' St.';
		return key.split(' ').map(w => /^(II|III|IV|JR)$/.test(w) ? w : title(w)).join(' ');
	}
	const gridText = key => { const m = MAJOR[key]; if (!m) return ''; return m.addr === 0 ? 'the 0 line (State / Madison)' : `${m.addr} ${m.side}`; };
	const axisText = key => { const m = MAJOR[key]; return m ? (m.axis === 'NS' ? 'runs north–south' : 'runs east–west') : ''; };

	// typed answers: case, punctuation, a street type (Ave, St, Blvd…) and a direction (N, W…) don't matter;
	// "47" works for 47th; the app's own nicknames (King, MLK, Ida B Wells) work too
	const SUFFIX = /\s+(AVE|AVENUE|ST|STREET|BLVD|BOULEVARD|RD|ROAD|DR|DRIVE|PKWY|PARKWAY|PL|PLACE|CT|COURT|LN|LANE|TER|TERRACE|HWY|HIGHWAY|WAY|EXPY|EXPRESSWAY)$/;
	const DIR = /^(N|S|E|W|NORTH|SOUTH|EAST|WEST)\s+(?=\S+)/;
	const ALIAS = { 'MARTIN LUTHER KING JR': 'DR MARTIN LUTHER KING JR', 'MARTIN LUTHER KING': 'DR MARTIN LUTHER KING JR', 'DR MARTIN LUTHER KING': 'DR MARTIN LUTHER KING JR', 'MLK JR': 'DR MARTIN LUTHER KING JR' };
	// every reasonable reading of a typed name, e.g. "W. North Ave" → NORTH; "S Shore Dr" → SSHORE / SHORE
	function variants(raw) {
		let s = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[.,'’`]/g, '').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
		if (!s) return [];
		const out = new Set();
		const add = x => {
			x = specialNames[x] || ALIAS[x] || x;
			if (/^\d+$/.test(x)) { const n = +x, t = n % 100; x = n + (t >= 11 && t <= 13 ? 'TH' : ['TH', 'ST', 'ND', 'RD'][n % 10] || 'TH'); }
			out.add(x.replace(/\s+/g, ''));
		};
		add(s);
		let t = s; for (let i = 0; i < 2; i++) t = t.replace(SUFFIX, '');
		add(t);
		if (t.split(' ').length > 1 && DIR.test(t)) add(t.replace(DIR, ''));
		return [...out];
	}
	const canon = raw => variants(raw).pop() || '';

	const formsCache = {};
	const formsOf = key => formsCache[key] || (formsCache[key] = new Set([...variants(key), ...variants(displayName(key))]));
	const STREET_FORMS = Typo.lazy(() => ALL.flatMap(k => [...formsOf(k)]));
	function checkTyped(key, input) {
		const g = variants(input); if (!g.length) return { ok: false };
		const forms = [...formsOf(key)];
		// best reading of what was typed; naming another real street is wrong, not a typo
		const rs = g.map(x => Typo.grade(forms, x));
		if (rs.some(r => r.ok === true)) return { ok: true };
		if (g.some(x => STREET_FORMS().has(x))) return { ok: false };
		return rs.find(r => r.ok) || { ok: false, close: rs.some(r => r.close) };
	}

	// ---------- geometry ----------
	const lengthOf = {};
	const bboxOf = {};
	ALL.forEach(k => {
		let len = 0, minX = 180, minY = 90, maxX = -180, maxY = -90;
		streetdata[k].features.forEach(f => f.geometry.coordinates.forEach(line => {
			for (let i = 0; i < line.length; i++) {
				const [x, y] = line[i];
				if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
				if (i) { const dx = (x - line[i - 1][0]) * 0.745, dy = y - line[i - 1][1]; len += Math.sqrt(dx * dx + dy * dy); }
			}
		}));
		lengthOf[k] = len * 69;  // miles, roughly
		bboxOf[k] = [[minX, minY], [maxX, maxY]];
	});
	// a point roughly in the middle of the street's longest piece, for the name label
	function midPoint(key) {
		let best = null, bestLen = -1;
		streetdata[key].features.forEach(f => f.geometry.coordinates.forEach(line => { if (line.length > bestLen) { bestLen = line.length; best = line; } }));
		return best[Math.floor(best.length / 2)];
	}
	const HOODS = Object.keys(neighborhoodData.neighborhoodStreets || {}).sort();
	const hoodsOf = {};
	HOODS.forEach(h => (neighborhoodData.neighborhoodStreets[h] || []).forEach(k => { (hoodsOf[k] = hoodsOf[k] || []).push(h); }));
	const byImportance = keys => keys.slice().sort((a, b) => (MAJOR[b] ? 1 : 0) - (MAJOR[a] ? 1 : 0) || lengthOf[b] - lengthOf[a]);
	// majors from downtown outward: State & Madison, then the 400s, 800s, … alternating directions
	const MAJOR_ORDER = majorStreets.slice().sort((a, b) => a.addr - b.addr || (a.axis === b.axis ? 0 : a.axis === 'EW' ? -1 : 1)).map(m => m.key);

	// ---------- progress (same shape as the other trainers) ----------
	const PKEY = 'chicagoTrainer.progress.v1';
	let progress;
	try { progress = JSON.parse(localStorage.getItem(PKEY)) || {}; } catch (e) { progress = {}; }
	const saveProgress = () => localStorage.setItem(PKEY, JSON.stringify(progress));
	function record(id, mode, ok) {
		const p = progress[id] || (progress[id] = { learnN: 0, learnRight: 0, testN: 0, testRight: 0 });
		const d = new Date().toISOString().slice(0, 10);
		if (mode === 'test') { p.testN++; if (ok) p.testRight++; p.lastTest = d; p.learned = ok; }
		else { p.learnN++; if (ok) p.learnRight++; p.lastLearn = d; }
		saveProgress();
		if (window.QuickLearnNote) window.QuickLearnNote(id, mode, ok);   // feeds Smart review
	}
	const isLearned = id => !!(progress[id] && progress[id].learned);

	// ---------- map layers for Quick Learn ----------
	let popup = null;
	let lastFocused = null;
	const PLAY_LAYERS = ['region-streets-line', 'found-streets-line', 'region-boundary-line', 'point-marker-circle', 'hood-fill', 'hood-outline'];
	function ensureLayers() {
		if (!map.getSource('active-street')) return false;   // the play layers exist once the map's style has loaded
		if (!map.getSource('ql-levels')) {
			map.addSource('ql-levels', { type: 'geojson', data: emptyFC });
			map.addLayer({ id: 'ql-levels-line', type: 'line', source: 'ql-levels', layout: { 'line-join': 'round', 'line-cap': 'round' },
				paint: { 'line-color': ['get', 'color'], 'line-width': 2.6, 'line-opacity': 0.95 } }, 'active-street-glow');
		}
		return true;
	}
	function setPlayLayers(visible) {
		PLAY_LAYERS.forEach(id => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none'); });
	}
	function clearQLMap() {
		if (popup) { popup.remove(); popup = null; }
		safeSetData('ql-levels', emptyFC);
		safeSetData('active-street', emptyFC);
		lastFocused = null;
	}
	function showStreet(key, revealed) {
		if (!ensureLayers()) return;
		safeSetData('ql-levels', emptyFC);
		safeSetData('active-street', { type: 'FeatureCollection', features: featuresFor(key) });
		if (lastFocused !== key) {
			lastFocused = key;
			map.fitBounds(bboxOf[key], { padding: { top: 70, bottom: 70, left: 70, right: 70 }, maxZoom: 15.5, duration: 700 });
		}
		if (popup) { popup.remove(); popup = null; }
		if (revealed) {
			popup = new mapboxgl.Popup({ closeButton: false, closeOnClick: false, className: 'ql-pop', offset: 12 })
				.setLngLat(midPoint(key)).setHTML(`<div class="ql-street-label">${esc(displayName(key))}</div>`).addTo(map);
		}
	}
	function showLevels(levelOf, upNext, K) {
		if (!ensureLayers()) return;
		if (popup) { popup.remove(); popup = null; }
		safeSetData('active-street', emptyFC);
		// coming back from a session: zoom back out to the whole city
		if (lastFocused) map.fitBounds([[-88.0093789998174, 41.60657118494672], [-87.4360300144202, 42.08636054196859]], { padding: 24, duration: 700 });
		lastFocused = null;
		const feats = [];
		ALL.forEach(k => {
			const l = levelOf(k), color = upNext.has(k) ? K.UP_NEXT_COLOR : l ? K.LEVEL_COLORS[l] : null;
			if (color) featuresFor(k).forEach(f => { f.properties.color = color; feats.push(f); });
		});
		safeSetData('ql-levels', { type: 'FeatureCollection', features: feats });
	}

	// ---------- tabs ----------
	let view = 'play';
	let lastHome = null;   // [levelOf, upNext, K] so the map can be redrawn once it has loaded
	function setView(v) {
		view = v;
		document.querySelectorAll('#main-tabs .tab').forEach(b => b.classList.toggle('active', b.dataset.view === v));
		const ql = v === 'ql' || v === 'daily';   // Daily is Quick Learn's other page
		$('#step-ql').hidden = !ql;
		if (ql) {
			$('#step-area').hidden = true; $('#step-play').hidden = true;
			if (map.getLayer('region-streets-hit')) map.setLayoutProperty('region-streets-hit', 'visibility', 'none');
			setPlayLayers(false);
			QL.open(v);
		} else {
			clearQLMap();
			setPlayLayers(true);
			// back to whichever Play step was showing (area picker unless a game had started)
			const playing = window.__chicagoPlaying;
			$('#step-area').hidden = !!playing; $('#step-play').hidden = !playing;
			if (playing && typeof setMode === 'function') setMode(currentMode);
		}
		$('#sidebar').scrollTop = 0;
	}
	document.querySelectorAll('#main-tabs .tab').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
	// remember whether a Play game is in progress (step-play visible) so switching tabs comes back to it
	new MutationObserver(() => { if (view === 'play') window.__chicagoPlaying = !$('#step-play').hidden; })
		.observe($('#step-play'), { attributes: true, attributeFilter: ['hidden'] });

	// ---------- the engine ----------
	const MAJ_IDS = MAJOR_ORDER;
	const QL = window.QuickLearn({
		daily: { noun: 'street' },
		root: $('#step-ql'),
		storageKey: 'chicagoTrainer.quicklearn.v1',
		allIds: ALL,
		exists: id => !!streetdata[id],
		paths: [
			{ id: 'majors', label: 'Major streets', note: "Chicago's 60 main grid streets, from downtown outward (State & Madison, then every half mile or mile out)." },
			{ id: 'hood', label: 'One neighborhood', note: 'Major streets first, then the rest from longest to shortest.',
				options: [{ key: 'hood', label: 'Neighborhood', choices: HOODS.map(h => [h, h]) }] },
			{ id: 'all', label: 'All streets', note: 'Every street in the city: major streets first, then the rest from longest to shortest.' }
		],
		defaultPath: { id: 'majors', opts: { hood: HOODS.includes('Loop') ? 'Loop' : HOODS[0] } },
		pathOrder: p => p.id === 'hood' ? byImportance((neighborhoodData.neighborhoodStreets[p.opts.hood] || []).filter(k => streetdata[k]))
			: p.id === 'all' ? MAJ_IDS.concat(byImportance(ALL.filter(k => !MAJOR[k])))
			: MAJ_IDS,
		title: displayName,
		answerText: displayName,
		feedbackAnswer: key => `<span class="answer">${esc(displayName(key))}</span>${MAJOR[key] ? ` <span class="muted">· ${esc(gridText(key))}</span>` : ''}`,
		studyHTML: key => {
			const extra = MAJOR[key] ? `${esc(gridText(key))} · ${axisText(key)}`
				: (hoodsOf[key] || []).length ? 'In ' + esc(hoodsOf[key].slice(0, 3).join(', ')) + (hoodsOf[key].length > 3 ? '…' : '') : '';
			return `<div class="ql-study-q">${MAJOR[key] ? 'Major street' : 'Street'} · about ${lengthOf[key] < 1 ? (lengthOf[key] * 10 | 0) / 10 : Math.round(lengthOf[key])} mi</div>
				<div class="ql-study-a">${esc(displayName(key))}</div>${extra ? `<div class="ql-study-extra">${extra}</div>` : ''}`;
		},
		promptHTML: (key, revealed) => revealed ? `That's <strong>${esc(displayName(key))}</strong>${/\.$/.test(displayName(key)) ? '' : '.'}` : 'Which street is <strong>highlighted</strong>?',
		mcOptions: key => {
			// distractors of the same kind: other majors running the same way, else streets nearby, else anywhere
			let pool;
			if (MAJOR[key]) pool = MAJ_IDS.filter(k => k !== key && MAJOR[k].axis === MAJOR[key].axis);
			else {
				const near = new Set(); (hoodsOf[key] || []).forEach(h => neighborhoodData.neighborhoodStreets[h].forEach(k => near.add(k)));
				near.delete(key);
				pool = [...near].filter(k => streetdata[k] && /^\d/.test(k) === /^\d/.test(key));
				if (pool.length < 3) pool = ALL.filter(k => k !== key && /^\d/.test(k) === /^\d/.test(key));
			}
			return shuffle([key].concat(shuffle(pool).slice(0, 3))).map(k => ({ label: displayName(k), ok: k === key,
				note: k === key ? '' : `${esc(displayName(k))} is elsewhere${MAJOR[k] ? ` (${esc(gridText(k))})` : ''}.` }));
		},
		checkTyped,
		placeholder: () => 'Type the street (e.g. Halsted, 47th)',
		record, isLearned,
		getProgress: () => JSON.stringify(progress),
		setProgress: str => { progress = JSON.parse(str); saveProgress(); },
		renderItem: (key, revealed) => showStreet(key, revealed),
		renderHome: (levelOf, upNext, K) => { lastHome = [levelOf, upNext, K]; showLevels(levelOf, upNext, K); },
		setTabsVisible: v => { $('#main-tabs').hidden = !v; },
		settingsNote: 'Typed answers ignore Ave/St/Blvd, directions and punctuation; "47" works for 47th St., "King" or "MLK" for King Dr.'
	});

	// the map may still be loading the first time Quick Learn opens
	map.on('load', () => { if (view !== 'play') { setPlayLayers(false); if (map.getLayer('region-streets-hit')) map.setLayoutProperty('region-streets-hit', 'visibility', 'none'); if (lastHome) showLevels(...lastHome); if (QL.inSession()) QL.open(); } });
	window.__chicagoQL = { QL, canon, checkTyped, displayName, MAJ_IDS, lengthOf, progress: () => progress };
	setView('daily');
})();
