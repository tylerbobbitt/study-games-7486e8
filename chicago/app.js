// a dark base map drawn from the app's own data: land from the neighborhood shapes, the lake as background
function webMapStyle() {
	var land = { type: 'FeatureCollection', features: Object.keys(neighborhoodData.neighborhoodGeometry).map(function (n) {
		return { type: 'Feature', properties: {}, geometry: neighborhoodData.neighborhoodGeometry[n] }; }) };
	return { version: 8, sources: { land: { type: 'geojson', data: land } }, layers: [
		{ id: 'water', type: 'background', paint: { 'background-color': '#14082a' } },
		{ id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': '#26103a' } }
	] };
}

/* ===================================================================
   Chicago Street Trainer
   Extends the original "Chicago street name guesser" (Willow Sokora)
   with selectable play areas (box / point+radius / neighborhoods) and
   four practice modes (quiz / learn / cycle / multiple choice).
   =================================================================== */


var map = new mapboxgl.Map({
	container: 'map',
	style: webMapStyle(),
	dragRotate: false,
	maxPitch: 60,
	minZoom: 9,
	center: [-87.63309727047887, 41.86328162863115],
	bounds: [-88.0093789998174, 41.60657118494672, -87.4360300144202, 42.08636054196859],
	fitBoundsOptions: { padding: 24 }
});

// Streets that guesses are allowed to resolve through (colloquial / alternate names)
var specialNames = {
	'KING': 'DR MARTIN LUTHER KING JR',
	'MLK': 'DR MARTIN LUTHER KING JR',
	'IDA B WELLS': 'CONGRESS',
	'I-57': 'I57'
};

function resolveName(raw) {
	var name = raw.trim().toUpperCase();
	return specialNames[name] || name;
}

/* ---------------------------------------------------------------
   Small geo helpers (no turf dependency needed in the browser)
   --------------------------------------------------------------- */

function haversineMiles(lat1, lon1, lat2, lon2) {
	var R = 3958.8;
	var dLat = (lat2 - lat1) * Math.PI / 180;
	var dLon = (lon2 - lon1) * Math.PI / 180;
	var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
		Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
		Math.sin(dLon / 2) * Math.sin(dLon / 2);
	return 2 * R * Math.asin(Math.sqrt(a));
}

function destinationPoint(lat, lon, distanceMiles, bearingDeg) {
	var R = 3958.8;
	var brng = bearingDeg * Math.PI / 180;
	var lat1 = lat * Math.PI / 180, lon1 = lon * Math.PI / 180;
	var lat2 = Math.asin(Math.sin(lat1) * Math.cos(distanceMiles / R) +
		Math.cos(lat1) * Math.sin(distanceMiles / R) * Math.cos(brng));
	var lon2 = lon1 + Math.atan2(
		Math.sin(brng) * Math.sin(distanceMiles / R) * Math.cos(lat1),
		Math.cos(distanceMiles / R) - Math.sin(lat1) * Math.sin(lat2)
	);
	return [lon2 * 180 / Math.PI, lat2 * 180 / Math.PI];
}

function makeCirclePolygon(center, radiusMiles, steps) {
	steps = steps || 64;
	var coords = [];
	for (var i = 0; i <= steps; i++) {
		var bearing = (360 / steps) * i;
		coords.push(destinationPoint(center[1], center[0], radiusMiles, bearing));
	}
	return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [coords] } };
}

function streetPoints(name) {
	// returns array of [lng, lat] for every vertex of a street
	var pts = [];
	var feats = streetdata[name].features;
	for (var i = 0; i < feats.length; i++) {
		var lines = feats[i].geometry.coordinates;
		for (var j = 0; j < lines.length; j++) {
			var line = lines[j];
			for (var k = 0; k < line.length; k++) pts.push(line[k]);
		}
	}
	return pts;
}

function streetInBox(name, minLng, maxLng, minLat, maxLat) {
	var feats = streetdata[name].features;
	for (var i = 0; i < feats.length; i++) {
		var lines = feats[i].geometry.coordinates;
		for (var j = 0; j < lines.length; j++) {
			var line = lines[j];
			for (var k = 0; k < line.length; k++) {
				var lng = line[k][0], lat = line[k][1];
				if (lng >= minLng && lng <= maxLng && lat >= minLat && lat <= maxLat) return true;
			}
		}
	}
	return false;
}

function streetInRadius(name, center, radiusMiles) {
	var feats = streetdata[name].features;
	for (var i = 0; i < feats.length; i++) {
		var lines = feats[i].geometry.coordinates;
		for (var j = 0; j < lines.length; j++) {
			var line = lines[j];
			for (var k = 0; k < line.length; k++) {
				var d = haversineMiles(center[1], center[0], line[k][1], line[k][0]);
				if (d <= radiusMiles) return true;
			}
		}
	}
	return false;
}

function shuffle(arr) {
	var a = arr.slice();
	for (var i = a.length - 1; i > 0; i--) {
		var j = Math.floor(Math.random() * (i + 1));
		var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
	}
	return a;
}

function sample(arr, n) {
	return shuffle(arr).slice(0, n);
}

function featuresFor(name) {
	return streetdata[name].features.map(function (f) {
		return { type: 'Feature', geometry: f.geometry, properties: { street: name } };
	});
}

function collectionFor(names) {
	var features = [];
	for (var i = 0; i < names.length; i++) features = features.concat(featuresFor(names[i]));
	return { type: 'FeatureCollection', features: features };
}

var emptyFC = { type: 'FeatureCollection', features: [] };

function safeSetData(sourceId, data) {
	var src = map.getSource(sourceId);
	if (src) src.setData(data);
}

/* ---------------------------------------------------------------
   Global state
   --------------------------------------------------------------- */

var areaMethod = 'box';
var areaParams = {
	box: null,       // { minLng, maxLng, minLat, maxLat }
	point: { center: null, radiusMiles: 0.5 },
	hoods: new Set()
};

var regionStreets = [];   // street names in the confirmed play area
var regionLabel = '';

var currentMode = 'quiz';

var quizState = { queue: [], index: 0, found: new Set() };
var cycleState = { order: [], index: 0 };
var mcState = { queue: [], index: 0, found: new Set(), answered: false };

/* ---------------------------------------------------------------
   Map setup
   --------------------------------------------------------------- */

var canvas = map.getCanvasContainer();

map.on('load', function () {
	map.addSource('all-streets', { type: 'geojson', data: buildAllStreetsFC() });
	map.addLayer({
		id: 'all-streets-line', type: 'line', source: 'all-streets',
		layout: { 'line-join': 'round', 'line-cap': 'round' },
		paint: { 'line-color': '#4d4d4d', 'line-width': 1, 'line-opacity': 0.35 }
	});

	map.addSource('hood-polys', { type: 'geojson', data: buildHoodFC() });
	map.addLayer({
		id: 'hood-fill', type: 'fill', source: 'hood-polys',
		paint: {
			'fill-color': ['case', ['boolean', ['feature-state', 'selected'], false], '#8fd6ff', '#ffffff'],
			'fill-opacity': ['case', ['boolean', ['feature-state', 'selected'], false], 0.35, 0.04]
		}
	});
	map.addLayer({
		id: 'hood-outline', type: 'line', source: 'hood-polys',
		paint: {
			'line-color': ['case', ['boolean', ['feature-state', 'selected'], false], '#8fd6ff', 'rgba(255,255,255,0.25)'],
			'line-width': ['case', ['boolean', ['feature-state', 'selected'], false], 2, 1]
		}
	});

	map.addSource('region-boundary', { type: 'geojson', data: emptyFC });
	map.addLayer({
		id: 'region-boundary-line', type: 'line', source: 'region-boundary',
		paint: { 'line-color': '#ffd23d', 'line-width': 2, 'line-dasharray': [2, 1] }
	});

	map.addSource('region-streets', { type: 'geojson', data: emptyFC });
	map.addLayer({
		id: 'region-streets-line', type: 'line', source: 'region-streets',
		layout: { 'line-join': 'round', 'line-cap': 'round' },
		paint: { 'line-color': '#c9c9c9', 'line-width': 1.4, 'line-opacity': 0.9 }
	});
	map.addLayer({
		id: 'region-streets-hit', type: 'line', source: 'region-streets',
		layout: { visibility: 'none' },
		paint: { 'line-color': '#000000', 'line-width': 14, 'line-opacity': 0.001 }
	});

	map.addSource('found-streets', { type: 'geojson', data: emptyFC });
	map.addLayer({
		id: 'found-streets-line', type: 'line', source: 'found-streets',
		layout: { 'line-join': 'round', 'line-cap': 'round' },
		paint: { 'line-color': '#3ddc84', 'line-width': 2.5 }
	});

	map.addSource('active-street', { type: 'geojson', data: emptyFC });
	map.addLayer({
		id: 'active-street-glow', type: 'line', source: 'active-street',
		layout: { 'line-join': 'round', 'line-cap': 'round' },
		paint: { 'line-color': '#ffd23d', 'line-width': 10, 'line-opacity': 0.25 }
	});
	map.addLayer({
		id: 'active-street-line', type: 'line', source: 'active-street',
		layout: { 'line-join': 'round', 'line-cap': 'round' },
		paint: { 'line-color': '#ffd23d', 'line-width': 4 }
	});

	map.addSource('point-marker', { type: 'geojson', data: emptyFC });
	map.addLayer({
		id: 'point-marker-circle', type: 'circle', source: 'point-marker',
		paint: { 'circle-color': '#ffd23d', 'circle-radius': 5 }
	});

	wireHoodMapInteractions();
	wireBoxDrawing();
	wirePointPicking();
});

function wireBuildingsToggle() {
	var checkbox = document.getElementById('buildings-toggle');
	checkbox.addEventListener('change', function () {
		if (checkbox.checked) {
			map.setLayoutProperty('3d-buildings', 'visibility', 'visible');
			map.easeTo({ pitch: 50, duration: 800 });
		} else {
			map.setLayoutProperty('3d-buildings', 'visibility', 'none');
			map.easeTo({ pitch: 0, duration: 800 });
		}
	});
}

function buildAllStreetsFC() {
	var features = [];
	for (var name in streetdata) features = features.concat(featuresFor(name));
	return { type: 'FeatureCollection', features: features };
}

function buildHoodFC() {
	var names = Object.keys(neighborhoodData.neighborhoodGeometry);
	var features = names.map(function (name, i) {
		return { type: 'Feature', id: i, properties: { name: name }, geometry: neighborhoodData.neighborhoodGeometry[name] };
	});
	return { type: 'FeatureCollection', features: features };
}
var hoodNameToId = (function () {
	var names = Object.keys(neighborhoodData.neighborhoodGeometry);
	var m = {};
	names.forEach(function (n, i) { m[n] = i; });
	return m;
})();

/* ---------------------------------------------------------------
   AREA METHOD: tabs
   --------------------------------------------------------------- */

var areaTabs = document.querySelectorAll('#area-tabs .tab');
var majorStreetKeys = new Set(majorStreets.map(function (m) { return m.key; }));
var majorStreetLabel = {};
majorStreets.forEach(function (m) {
	majorStreetLabel[m.key] = m.addr + ' ' + m.side;
});

function formatStreetLabel(name) {
	return majorStreetLabel[name] ? name + ' (' + majorStreetLabel[name] + ')' : name;
}

areaTabs.forEach(function (btn) {
	btn.addEventListener('click', function () {
		areaTabs.forEach(function (b) { b.classList.remove('active'); });
		btn.classList.add('active');
		areaMethod = btn.dataset.method;
		document.getElementById('panel-box').hidden = areaMethod !== 'box';
		document.getElementById('panel-point').hidden = areaMethod !== 'point';
		document.getElementById('panel-hoods').hidden = areaMethod !== 'hoods';
		document.getElementById('panel-majors').hidden = areaMethod !== 'majors';
		document.getElementById('majors-only-row').hidden = areaMethod === 'majors';
		if (areaMethod === 'majors') {
			safeSetData('region-streets', collectionFor(Array.from(majorStreetKeys)));
		} else {
			safeSetData('region-streets', emptyFC);
		}
		updateAreaPreview();
	});
});

function updateAreaPreview() {
	var names = currentRegionStreets();
	var countEl = document.getElementById('area-count');
	var confirmBtn = document.getElementById('confirm-area');
	if (names.length > 0) {
		countEl.textContent = names.length + ' street' + (names.length === 1 ? '' : 's') + ' in this area.';
		confirmBtn.disabled = false;
	} else {
		countEl.textContent = 'Draw or select an area to begin.';
		confirmBtn.disabled = true;
	}
	return names;
}

var majorsOnlyCheckbox = document.getElementById('majors-only');
majorsOnlyCheckbox.addEventListener('change', updateAreaPreview);

function currentRegionStreets() {
	var names = computeRegionStreetsFor(areaMethod);
	if (majorsOnlyCheckbox.checked) {
		names = names.filter(function (n) { return majorStreetKeys.has(n); });
	}
	return names;
}

function computeRegionStreetsFor(method) {
	var set = new Set();
	if (method === 'box' && areaParams.box) {
		var b = areaParams.box;
		for (var name in streetdata) {
			if (streetInBox(name, b.minLng, b.maxLng, b.minLat, b.maxLat)) set.add(name);
		}
	} else if (method === 'point' && areaParams.point.center) {
		var p = areaParams.point;
		for (var name2 in streetdata) {
			if (streetInRadius(name2, p.center, p.radiusMiles)) set.add(name2);
		}
	} else if (method === 'hoods' && areaParams.hoods.size > 0) {
		areaParams.hoods.forEach(function (hood) {
			(neighborhoodData.neighborhoodStreets[hood] || []).forEach(function (s) { set.add(s); });
		});
	} else if (method === 'majors') {
		majorStreetKeys.forEach(function (s) { set.add(s); });
	}
	return Array.from(set);
}

/* ---------------------------------------------------------------
   AREA METHOD: draw-a-box (rubber band square)
   --------------------------------------------------------------- */

function mousePos(e) {
	var rect = canvas.getBoundingClientRect();
	return new mapboxgl.Point(
		e.clientX - rect.left - canvas.clientLeft,
		e.clientY - rect.top - canvas.clientTop
	);
}

function wireBoxDrawing() {
	var start = null;
	var box = null;

	document.addEventListener('keydown', function (e) {
		if (e.key === 'Shift' && areaMethod === 'box' && !document.getElementById('step-area').hidden) {
			map.getCanvas().style.cursor = 'crosshair';
		}
	});
	document.addEventListener('keyup', function (e) {
		if (e.key === 'Shift') map.getCanvas().style.cursor = '';
	});

	canvas.addEventListener('mousedown', function (e) {
		if (areaMethod !== 'box' || document.getElementById('step-area').hidden) return;
		if (!e.shiftKey || e.button !== 0) return; // plain drag pans; Shift+drag draws the box
		start = mousePos(e);
		map.dragPan.disable();
		map.doubleClickZoom.disable();
		document.addEventListener('mousemove', onMove);
		document.addEventListener('mouseup', onUp);
	});

	function onMove(e) {
		if (!start) return;
		var current = mousePos(e);
		var dx = current.x - start.x;
		var dy = current.y - start.y;
		var side = Math.max(Math.abs(dx), Math.abs(dy));
		var x0 = dx < 0 ? start.x - side : start.x;
		var y0 = dy < 0 ? start.y - side : start.y;

		if (!box) {
			box = document.createElement('div');
			box.className = 'draw-rect';
			canvas.appendChild(box);
		}
		box.style.left = x0 + 'px';
		box.style.top = y0 + 'px';
		box.style.width = side + 'px';
		box.style.height = side + 'px';
	}

	function onUp(e) {
		if (!start) return;
		var end = mousePos(e);
		var dx = end.x - start.x, dy = end.y - start.y;
		var side = Math.max(Math.abs(dx), Math.abs(dy));
		var x0 = dx < 0 ? start.x - side : start.x;
		var y0 = dy < 0 ? start.y - side : start.y;
		var x1 = x0 + side, y1 = y0 + side;

		document.removeEventListener('mousemove', onMove);
		document.removeEventListener('mouseup', onUp);
		map.dragPan.enable();
		map.doubleClickZoom.enable();
		if (box) { box.parentNode.removeChild(box); box = null; }
		start = null;

		if (side < 4) return; // treat as a click, not a drag

		var c0 = map.unproject([x0, y0]);
		var c1 = map.unproject([x1, y1]);
		var minLng = Math.min(c0.lng, c1.lng), maxLng = Math.max(c0.lng, c1.lng);
		var minLat = Math.min(c0.lat, c1.lat), maxLat = Math.max(c0.lat, c1.lat);
		areaParams.box = { minLng: minLng, maxLng: maxLng, minLat: minLat, maxLat: maxLat };

		var ring = [[minLng, minLat], [maxLng, minLat], [maxLng, maxLat], [minLng, maxLat], [minLng, minLat]];
		safeSetData('region-boundary', {
			type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] }
		});

		if (areaMethod === 'box') updateAreaPreview();
	}
}

document.getElementById('box-clear').addEventListener('click', function () {
	areaParams.box = null;
	map.getSource('region-boundary') && map.getSource('region-boundary').setData(emptyFC);
	updateAreaPreview();
});

/* ---------------------------------------------------------------
   AREA METHOD: point + radius
   --------------------------------------------------------------- */

function wirePointPicking() {
	map.on('click', function (e) {
		if (areaMethod !== 'point' || document.getElementById('step-area').hidden) return;
		areaParams.point.center = [e.lngLat.lng, e.lngLat.lat];
		refreshCircle();
		updateAreaPreview();
	});
}

function refreshCircle() {
	if (!areaParams.point.center) return;
	var circle = makeCirclePolygon(areaParams.point.center, areaParams.point.radiusMiles);
	safeSetData('region-boundary', circle);
	safeSetData('point-marker', {
		type: 'FeatureCollection',
		features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: areaParams.point.center } }]
	});
}

var radiusSlider = document.getElementById('radius-slider');
radiusSlider.addEventListener('input', function () {
	areaParams.point.radiusMiles = parseFloat(radiusSlider.value);
	document.getElementById('radius-value').textContent = areaParams.point.radiusMiles.toFixed(1);
	refreshCircle();
	if (areaMethod === 'point') updateAreaPreview();
});

/* ---------------------------------------------------------------
   AREA METHOD: neighborhoods
   --------------------------------------------------------------- */

var hoodListEl = document.getElementById('hood-list');
(function buildHoodList() {
	var names = Object.keys(neighborhoodData.neighborhoodGeometry).sort();
	names.forEach(function (name) {
		var li = document.createElement('li');
		var checkbox = document.createElement('input');
		checkbox.type = 'checkbox';
		checkbox.id = 'hood-cb-' + hoodNameToId[name];
		var label = document.createElement('label');
		label.setAttribute('for', checkbox.id);
		label.textContent = name;
		li.appendChild(checkbox);
		li.appendChild(label);
		li.addEventListener('click', function () { toggleHood(name); });
		hoodListEl.appendChild(li);
	});
})();

function toggleHood(name) {
	var id = hoodNameToId[name];
	var selected;
	if (areaParams.hoods.has(name)) {
		areaParams.hoods.delete(name);
		selected = false;
	} else {
		areaParams.hoods.add(name);
		selected = true;
	}
	if (map.getLayer('hood-fill')) map.setFeatureState({ source: 'hood-polys', id: id }, { selected: selected });
	var cb = document.getElementById('hood-cb-' + id);
	if (cb) cb.checked = selected;
	if (areaMethod === 'hoods') updateAreaPreview();
}

function wireHoodMapInteractions() {
	map.on('click', 'hood-fill', function (e) {
		if (areaMethod !== 'hoods' || document.getElementById('step-area').hidden) return;
		var name = e.features[0].properties.name;
		toggleHood(name);
	});
	map.on('mouseenter', 'hood-fill', function () {
		if (areaMethod === 'hoods') map.getCanvas().style.cursor = 'pointer';
	});
	map.on('mouseleave', 'hood-fill', function () {
		map.getCanvas().style.cursor = '';
	});
}

document.getElementById('hoods-clear').addEventListener('click', function () {
	areaParams.hoods.forEach(function (name) { toggleHood(name); });
	updateAreaPreview();
});

/* ---------------------------------------------------------------
   Confirm area -> move to Step 2 (play)
   --------------------------------------------------------------- */

document.getElementById('confirm-area').addEventListener('click', function () {
	regionStreets = currentRegionStreets();
	if (regionStreets.length === 0) return;

	regionLabel = describeArea();
	document.getElementById('play-area-label').textContent = regionStreets.length + ' street' +
		(regionStreets.length === 1 ? '' : 's') + ' · ' + regionLabel;

	map.getSource('region-streets').setData(collectionFor(regionStreets));
	map.getSource('found-streets').setData(emptyFC);
	map.getSource('active-street').setData(emptyFC);

	if (areaMethod !== 'hoods') {
		// keep the drawn box / circle visible as the area outline
	}

	document.getElementById('step-area').hidden = true;
	document.getElementById('step-play').hidden = false;

	setMode('quiz');
});

function describeArea() {
	var base;
	if (areaMethod === 'box') base = 'custom box';
	else if (areaMethod === 'point') base = areaParams.point.radiusMiles.toFixed(1) + ' mi radius';
	else if (areaMethod === 'hoods') base = Array.from(areaParams.hoods).join(', ');
	else if (areaMethod === 'majors') base = "Chicago's major streets";
	else base = '';
	if (areaMethod !== 'majors' && majorsOnlyCheckbox.checked) base += ' · major streets only';
	return base;
}

document.getElementById('change-area').addEventListener('click', function () {
	document.getElementById('step-play').hidden = true;
	document.getElementById('step-area').hidden = false;
	map.getSource('region-streets').setData(emptyFC);
	map.getSource('found-streets').setData(emptyFC);
	map.getSource('active-street').setData(emptyFC);
	map.setLayoutProperty('region-streets-hit', 'visibility', 'none');
});

/* ---------------------------------------------------------------
   MODE switching
   --------------------------------------------------------------- */

var modeTabs = document.querySelectorAll('#mode-tabs .tab');
modeTabs.forEach(function (btn) {
	btn.addEventListener('click', function () {
		setMode(btn.dataset.mode);
	});
});

function setMode(mode) {
	currentMode = mode;
	modeTabs.forEach(function (b) { b.classList.toggle('active', b.dataset.mode === mode); });
	['quiz', 'learn', 'cycle', 'mc'].forEach(function (m) {
		document.getElementById('mode-' + m).hidden = m !== mode;
	});
	map.setLayoutProperty('region-streets-hit', 'visibility', mode === 'learn' ? 'visible' : 'none');
	map.getSource('active-street').setData(emptyFC);

	if (mode === 'quiz') startQuiz();
	else if (mode === 'learn') startLearn();
	else if (mode === 'cycle') startCycle();
	else if (mode === 'mc') startMC();
}

function highlightActive(name) {
	map.getSource('active-street').setData({ type: 'FeatureCollection', features: featuresFor(name) });
}

/* ---------------------------------------------------------------
   MODE: Quiz (highlight a street, type the name)
   --------------------------------------------------------------- */

function startQuiz() {
	quizState.queue = shuffle(regionStreets);
	quizState.index = 0;
	quizState.found = new Set();
	quizState.waiting = false;
	document.getElementById('quiz-found').innerHTML = '';
	updateQuizScore();
	nextQuizTarget();
}

function updateQuizScore() {
	document.getElementById('quiz-score').textContent = quizState.found.size + ' / ' + quizState.queue.length + ' found';
}

function currentQuizTarget() {
	return quizState.queue[quizState.index];
}

function nextQuizTarget() {
	quizState.waiting = false;
	var input = document.getElementById('quiz-input');
	var feedback = document.getElementById('quiz-feedback');
	feedback.textContent = '';
	feedback.className = 'feedback';
	input.value = '';
	input.focus();

	if (quizState.index >= quizState.queue.length) {
		map.getSource('active-street').setData(emptyFC);
		document.querySelector('#mode-quiz .prompt').textContent =
			'Done! You named ' + quizState.found.size + ' of ' + quizState.queue.length + ' streets.';
		return;
	}
	document.querySelector('#mode-quiz .prompt').textContent = 'Name the highlighted street:';
	highlightActive(currentQuizTarget());
}

function submitQuizGuess() {
	var input = document.getElementById('quiz-input');
	var feedback = document.getElementById('quiz-feedback');
	var target = currentQuizTarget();
	if (!target || quizState.waiting || !input.value.trim()) return;
	var guess = resolveName(input.value);

	if (guess === target) {
		quizState.found.add(target);
		var li = document.createElement('li');
		li.textContent = target;
		document.getElementById('quiz-found').appendChild(li);
		var fc = map.getSource('found-streets')._data;
		fc.features = fc.features.concat(featuresFor(target));
		map.getSource('found-streets').setData(fc);
		updateQuizScore();
		feedback.textContent = 'Correct — ' + formatStreetLabel(target);
		feedback.className = 'feedback good';
		quizState.index++;
		quizState.waiting = true;
		setTimeout(nextQuizTarget, 500);
	} else {
		var near = Typo.grade([target], guess, function () { return new Set(Object.keys(streetdata)); }).ok === 'near';
		feedback.textContent = near ? 'Almost, one letter off. Try again' : 'Not quite, try again';
		feedback.className = near ? 'feedback near' : 'feedback bad';
	}
}

document.getElementById('quiz-submit').addEventListener('click', submitQuizGuess);
document.getElementById('quiz-input').addEventListener('keypress', function (e) {
	if (e.key === 'Enter') submitQuizGuess();
});
document.getElementById('quiz-skip').addEventListener('click', function () {
	// a skipped street is dropped: it doesn't count in the total
	if (quizState.waiting || quizState.index >= quizState.queue.length) return;
	quizState.queue.splice(quizState.index, 1);
	updateQuizScore();
	nextQuizTarget();
});
document.getElementById('quiz-reveal').addEventListener('click', function () {
	var target = currentQuizTarget();
	if (!target) return;
	var feedback = document.getElementById('quiz-feedback');
	feedback.textContent = 'Answer: ' + formatStreetLabel(target);
	feedback.className = 'feedback';
});
document.getElementById('quiz-restart').addEventListener('click', startQuiz);

/* ---------------------------------------------------------------
   MODE: Learn (click a street on the map, see its name)
   --------------------------------------------------------------- */

function startLearn() {
	document.getElementById('learn-reveal').textContent = 'Click a street…';
}

map.on('click', 'region-streets-hit', function (e) {
	if (currentMode !== 'learn') return;
	var name = e.features[0].properties.street;
	document.getElementById('learn-reveal').textContent = formatStreetLabel(name);
	highlightActive(name);
});
map.on('mouseenter', 'region-streets-hit', function () {
	if (currentMode === 'learn') map.getCanvas().style.cursor = 'pointer';
});
map.on('mouseleave', 'region-streets-hit', function () {
	map.getCanvas().style.cursor = '';
});

document.getElementById('learn-random').addEventListener('click', function () {
	if (regionStreets.length === 0) return;
	var name = sample(regionStreets, 1)[0];
	document.getElementById('learn-reveal').textContent = formatStreetLabel(name);
	highlightActive(name);
});

/* ---------------------------------------------------------------
   MODE: Cycle (step through streets, name shown)
   --------------------------------------------------------------- */

function startCycle() {
	var shuffleOn = document.getElementById('cycle-shuffle').checked;
	cycleState.order = shuffleOn ? shuffle(regionStreets) : regionStreets.slice().sort();
	cycleState.index = 0;
	showCycleCurrent();
}

function showCycleCurrent() {
	if (cycleState.order.length === 0) return;
	var name = cycleState.order[cycleState.index];
	document.getElementById('cycle-name').textContent = formatStreetLabel(name);
	document.getElementById('cycle-index').textContent = (cycleState.index + 1) + ' / ' + cycleState.order.length;
	highlightActive(name);
}

document.getElementById('cycle-prev').addEventListener('click', function () {
	if (cycleState.order.length === 0) return;
	cycleState.index = (cycleState.index - 1 + cycleState.order.length) % cycleState.order.length;
	showCycleCurrent();
});
document.getElementById('cycle-next').addEventListener('click', function () {
	if (cycleState.order.length === 0) return;
	cycleState.index = (cycleState.index + 1) % cycleState.order.length;
	showCycleCurrent();
});
document.getElementById('cycle-shuffle').addEventListener('change', function () {
	if (currentMode === 'cycle') startCycle();
});
document.addEventListener('keydown', function (e) {
	if (currentMode !== 'cycle' || document.getElementById('step-play').hidden) return;
	if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
	if (e.key === 'ArrowRight') document.getElementById('cycle-next').click();
	if (e.key === 'ArrowLeft') document.getElementById('cycle-prev').click();
});

/* ---------------------------------------------------------------
   MODE: Multiple choice
   --------------------------------------------------------------- */

function startMC() {
	mcState.queue = shuffle(regionStreets);
	mcState.index = 0;
	mcState.found = new Set();
	mcState.answered = false;
	updateMCScore();
	nextMCQuestion();
}

function updateMCScore() {
	document.getElementById('mc-score').textContent = mcState.found.size + ' / ' + mcState.queue.length;
}

function nextMCQuestion() {
	document.getElementById('mc-next').hidden = true;
	mcState.answered = false;

	if (mcState.index >= mcState.queue.length) {
		map.getSource('active-street').setData(emptyFC);
		document.getElementById('mc-options').innerHTML = '';
		document.querySelector('#mode-mc .prompt').textContent =
			'Done! ' + mcState.found.size + ' / ' + mcState.queue.length + ' correct.';
		return;
	}
	document.querySelector('#mode-mc .prompt').textContent = 'Which street is highlighted?';

	var target = mcState.queue[mcState.index];
	highlightActive(target);

	var pool = regionStreets.filter(function (n) { return n !== target; });
	var distractorPool = pool.length >= 3 ? pool : Object.keys(streetdata).filter(function (n) { return n !== target; });
	var distractors = sample(distractorPool, Math.min(3, distractorPool.length));
	var options = shuffle([target].concat(distractors));

	var container = document.getElementById('mc-options');
	container.innerHTML = '';
	options.forEach(function (name) {
		var btn = document.createElement('button');
		btn.className = 'mc-option';
		btn.textContent = name;
		btn.addEventListener('click', function () { answerMC(name, target, btn, container); });
		container.appendChild(btn);
	});
}

function answerMC(choice, target, btn, container) {
	if (mcState.answered) return;
	mcState.answered = true;
	var buttons = container.querySelectorAll('.mc-option');
	buttons.forEach(function (b) {
		b.disabled = true;
		if (b.textContent === target) b.classList.add('correct');
		else if (b === btn) b.classList.add('wrong');
	});
	if (choice === target) {
		mcState.found.add(target);
		var fc = map.getSource('found-streets')._data;
		fc.features = fc.features.concat(featuresFor(target));
		map.getSource('found-streets').setData(fc);
		updateMCScore();
	}
	mcState.index++;
	document.getElementById('mc-next').hidden = false;
}

document.getElementById('mc-next').addEventListener('click', nextMCQuestion);
window.addSkip(document.getElementById('mc-next'), function () {
	if (mcState.answered) return;
	mcState.queue.splice(mcState.index, 1);
	updateMCScore();
	nextMCQuestion();
}, function () { return !!mcState.queue && mcState.index < mcState.queue.length; });
document.getElementById('mc-restart').addEventListener('click', startMC);
