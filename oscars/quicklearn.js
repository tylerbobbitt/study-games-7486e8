/* Typed answers, shared by every game: right (true), one letter off ('near') or wrong (false).
   'near' is neutral: shown as almost right, but it changes no stats, levels or scores. One letter off means one letter
   missing, added, changed or swapped with its neighbor. If what was typed is another real answer in that game
   (Kingstown for Kingston) it is simply wrong, and a different number (47th for 48th) is never a typo. */
window.Typo = (() => {
	function lev(a, b) {
		const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
		let prev = Array.from({ length: n + 1 }, (_, j) => j);
		for (let i = 1; i <= m; i++) {
			const cur = [i];
			for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
			prev = cur;
		}
		return prev[n];
	}
	const digits = s => s.replace(/\D/g, '');
	function oneOff(a, b) {
		if (Math.abs(a.length - b.length) > 1 || digits(a) !== digits(b)) return false;
		if (lev(a, b) === 1) return true;
		if (a.length !== b.length) return false;
		let i = 0; while (i < a.length && a[i] === b[i]) i++;
		return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
	}
	const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
	const val = r => 'correct' in r ? r.correct : r.ok;
	const nears = rs => rs.filter(r => val(r) === 'near');
	return {
		lazy: fn => { let s; return () => s || (s = new Set(fn())); },
		// forms: the accepted answers; g: what was typed (same clean-up); all: every real answer in the game
		grade(forms, g, all) {
			if (forms.includes(g)) return { ok: true };
			if (all && all().has(g)) return { ok: false, close: false };
			if (forms.some(o => o.length > 2 && oneOff(o, g))) return { ok: 'near' };
			return { ok: false, close: forms.some(o => o.length > 9 && digits(o) === digits(g) && lev(o, g) <= 2) };
		},
		all: oks => oks.some(x => !x) ? false : oks.includes('near') ? 'near' : true,
		note: (v, raw) => `You typed “${raw ? v : esc(v)}”: one letter off, so it doesn't count as right or wrong.`,
		fb: ok => ok === 'near' ? 'near' : ok ? 'good' : 'bad',
		cls: ok => ok === 'near' ? 'near' : ok ? 'right' : 'wrong',
		sym: ok => ok === 'near' ? '≈' : ok ? '✓' : '✗',
		color: ok => ok === 'near' ? '#ffd166' : ok ? '#3ddc84' : '#ff6b6b',
		counted: rs => rs.length - nears(rs).length,
		tail: rs => { const n = nears(rs).length; return n ? ` · ${n} typo${n > 1 ? 's' : ''} not counted` : ''; },
		listHTML: (rs, row) => nears(rs).length ? '<li class="section">One-letter typos (not counted)</li>' + nears(rs).map(row).join('') : ''
	};
})();

/* Quick Learn: short spaced-repetition sessions, shared by the trainer apps. Play as many as you like.
   Levels 1–6 (6 = mastered). A level-n item is due again after INTERVAL[n] days. Answering a DUE item
   right moves it up a level; answering a not-yet-due item right is extra practice (level stays);
   any miss drops it back to level 1. Levels 1–2 are asked as multiple choice; from level 3 you type
   (unless typing is off).
   Session types:
     new    – study new items (answer shown) → multiple choice → retry misses → optional typing
     mixed  – 2 reviews per new one (10 review + 5 new by default): study the new ones first, then their multiple choice (and typing)
              mixed in among the reviews
     review – review only, one chosen level, drawn at random (repeats allowed) (due ones more often)
     typereview – the same, all typed
     smart – Smart type review: typed, drawn with repeats, weighted toward weak spots using each item's answer history
     smartmix – Smart review: the same weighting, half typed and half multiple choice
   Every review type asks an item at most ~10% of the session's questions (20 → 2, 50 → 5), or more only when there are too few items (retries of missed ones come on top of that).
   An app can add a "deep" section (A.deep): the same review types limited to some items, where a right answer
   leads on to bonus typed follow-ups (A.followUps), e.g. Oscars acting awards: the person, then the film, then the role.
   A toggle marked mainFollow turns on a follow-up in the ordinary reviews too (A.followUps gets deep = true/false).
   An app can learn new items in whole batches (A.newBatch: id → { key, label }), e.g. Oscars: one ceremony at a time, and
   can offer extra items behind checkboxes, one at a time (A.extra.choices); levels are kept while a box is off.
   An app can have a Daily page (A.daily): today's set is what Learn new would teach next (1x, 2x or 3x of it) plus whatever
   was already learned today, then multiple choice and typed tests of what was learned today (or in the last few days) and a
   half new, half older typed test. It uses the same levels, and its own display toggles.
     dlearn – Learn new, for what's left of today's set
     dmc / dtest – every item of the chosen days 1x, 2x or 3x; dmix – half from those days, half from everything older
   An app can have a story card (A.story) shown before each new batch's own cards, e.g. how one Oscars year fits together.
   An app can have reverse questions (A.reverse, switched by the toggle with key 'reverse'): about half of a review's questions
   then ask the other way round. They count like any other question; a missed one is retried the same way round.
   Ending a session without saving rolls back everything it changed. */
window.QuickLearn = function (A) {
	'use strict';
	const $ = s => A.root.querySelector(s);
	const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
	const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
	const INTERVAL = [0, 1, 2, 4, 8, 16, 30];
	const MAX = 6;
	const TYPE_FROM = 3;
	const LEVEL_COLORS = ['', '#5b8def', '#4fb0c6', '#4fc48a', '#a6d05a', '#e3c74f', '#ff9f43'];
	const UP_NEXT_COLOR = '#ff6bd6';
	const REVIEW_CAP = 30;
	const REVIEW_PER_NEW = 2;   // Learn + review: 10 reviews with 5 new

	let st;
	try { st = JSON.parse(localStorage.getItem(A.storageKey)) || {}; } catch (e) { st = {}; }
	st.items = st.items || {};
	st.days = st.days || {};
	st.hist = st.hist || {};   // per item: lr / lw = last right / wrong (ms), ty = last typed right, h = recent results '1'/'0'
	st.settings = Object.assign({ newPerDay: 5, typing: true, reviewLevel: 0, typeCount: 20, smartCount: 20, smartMixCount: 20, hardCount: 20, deepCount: 20, groups: {}, path: JSON.parse(JSON.stringify(A.defaultPath)) }, st.settings || {});
	if (!st.settings.reviewAllV) { st.settings.reviewLevel = 0; st.settings.reviewAllV = 1; }   // review-only now defaults to all levels
	if (A.extra) A.extra.set(st.settings.extra || false);   // one of A.extra.choices' values, or false
	// optional display toggles for review sessions (Review only, Type review), e.g. Oscars: show photos / the film
	const TOGGLES = A.reviewToggles || [];
	st.settings.toggles = Object.assign(Object.fromEntries(TOGGLES.map(t => [t.key, t.def])), st.settings.toggles || {});
	// the Daily page's own settings
	const DAILY = A.daily || null, MIX_COUNTS = [10, 20, 30, 50], DAYS_MAX = 7;
	const dset = st.settings.daily = Object.assign({ learnX: 1, testX: 1, mixCount: 20, days: 1 }, st.settings.daily || {});
	dset.toggles = Object.assign(Object.fromEntries(TOGGLES.map(t => [t.key, t.def])), dset.toggles || {});
	let page = 'ql';   // or 'daily'
	const tog = () => (page === 'daily' ? st.settings.daily.toggles : st.settings.toggles);
	const isDaily = type => /^d(learn|mc|test|mix)$/.test(type);
	// which: 'main' (display toggles), 'deep' (follow-up toggles for the deep section) or 'all'
	const togglesHTML = (cls, which) => { const list = TOGGLES.filter(t => which === 'all' || !!t.deep === (which === 'deep'));
		return list.length ? `<div class="ql-toggles ${cls}">${list.map(t =>
		`<label class="check-row" ${t.deep ? 'data-deep-toggle' : t.mainFollow ? 'data-main-follow' : t.key === 'reverse' ? 'data-reverse' : ''}><input type="checkbox" data-toggle="${t.key}" /> ${esc(t.label)}${t.note ? ` <span class="muted">${esc(t.note)}</span>` : ''}</label>`).join('')}</div>` : ''; };
	const DEEP = A.deep || null;
	const followsOn = () => !!(A.followUps && X && (X.deep || (isReviewType(X.type) && TOGGLES.some(t => t.mainFollow && tog()[t.key]))));
	const followsFor = id => A.followUps(id, X.deep);
	const isReviewType = type => type === 'review' || type === 'typereview' || type === 'smart' || type === 'smartmix' || type === 'hard' || type === 'dmc' || type === 'dtest' || type === 'dmix';
	const HARD = A.hardReview !== false;   // Hard type review card (on unless an app turns it off)
	const isSmart = type => type === 'smart' || type === 'smartmix' || type === 'hard';
	const setView = on => { if (A.setView) A.setView(on ? Object.assign({}, tog()) : null); };
	st.settings.path.opts = Object.assign({}, A.defaultPath.opts, st.settings.path.opts || {});
	const save = () => localStorage.setItem(A.storageKey, JSON.stringify(st));
	const today = () => { const d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 864e5); };
	const levelOf = id => (st.items[id] ? st.items[id].box : 0);
	const started = () => Object.keys(st.items).filter(A.exists);
	const dueIds = () => started().filter(id => st.items[id].due <= today())
		.sort((a, b) => st.items[a].due - st.items[b].due || st.items[a].box - st.items[b].box);
	const atLevel = l => started().filter(id => !l || st.items[id].box === l)
		.sort((a, b) => st.items[a].due - st.items[b].due);
	const upNext = n => A.pathOrder(st.settings.path).filter(id => !st.items[id]).slice(0, n);
	// what the next learning session teaches: everything not started yet in the next batch, or the next N
	const batchOf = id => (A.newBatch ? A.newBatch(id, st.settings.path) : null);
	function nextNew() {
		const list = upNext(1e6), b = list.length ? batchOf(list[0]) : null;
		return b ? list.filter(id => batchOf(id).key === b.key) : list.slice(0, st.settings.newPerDay);
	}
	// ---------- today's set ----------
	const introOn = days => started().filter(id => (st.items[id].intro || 0) > today() - days);
	function dailyPlan() {
		const learned = introOn(1), list = upNext(1e6), n = st.settings.daily.learnX;
		const b = list.length || learned.length ? batchOf(list[0] || learned[0]) : null;
		if (!b) return { learned, todo: list.slice(0, Math.max(0, n * st.settings.newPerDay - learned.length)), batches: null };
		const keys = [...new Set(learned.map(id => batchOf(id).key))], batches = [], todo = [];
		list.forEach(id => {
			const x = batchOf(id);
			if (!keys.includes(x.key)) { if (keys.length >= n) return; keys.push(x.key); }
			if (!batches.includes(x.label)) batches.push(x.label);
			todo.push(id);
		});
		return { learned, todo, batches };
	}
	// half from the chosen days, half from everything learned before them. Older ones follow the usual repeat limit; the new ones may come
	// up a few times each to make up their half
	function mixParts() {
		const T = introOn(st.settings.daily.days), O = reviewable(0).filter(id => !T.includes(id)), want = st.settings.daily.mixCount;
		const cap = askLimit(want, T.length + O.length), capT = Math.max(cap, 4);
		const nO = Math.min(Math.floor(want / 2), cap * O.length), nT = Math.min(want - nO, O.length ? capT * T.length : want);
		return { T, O, nT: T.length ? nT : 0, nO };
	}
	const nextReviewN = nNew => Math.max(st.settings.newPerDay, nNew) * REVIEW_PER_NEW;
	const reviewStyle = id => (st.settings.typing && levelOf(id) >= TYPE_FROM ? 'type' : 'mc');
	const lvlName = b => (b >= MAX ? 'Mastered' : 'level ' + b);
	const lvlLabel = b => (b >= MAX ? 'Mastered' : 'Level ' + b);
	const days = n => `${n} day${n === 1 ? '' : 's'}`;
	// optional groups that reviews can be limited to (e.g. Oscars categories)
	const GROUPS = A.reviewGroups || null;
	st.settings.groups = st.settings.groups || {};
	const inGroups = id => !GROUPS || st.settings.groups[GROUPS.of(id)] !== false;
	const reviewable = l => atLevel(l).filter(inGroups);

	// every answer anywhere in the app (Play mode too) lands here, via the app's record()
	function note(id, mode, ok) {
		const h = st.hist[id] || (st.hist[id] = {}), now = Date.now();
		if (ok) { h.lr = now; if (mode === 'test') h.ty = now; } else h.lw = now;
		h.h = ((h.h || '') + (ok ? '1' : '0')).slice(-12);
		save();
	}
	window.QuickLearnNote = note;

	// ---------- smart review weighting ----------
	const DAY = 864e5;
	const readProg = () => { try { return JSON.parse(A.getProgress()) || {}; } catch (e) { return {}; } };
	function smartInfo(id, prog, now, deep) {
		const it = st.items[id], h = st.hist[id] || {}, p = prog[id] || {};
		const n = (p.learnN || 0) + (p.testN || 0), r = Math.min(n, (p.learnRight || 0) + (p.testRight || 0)), w = n - r;
		const err = (w + 1) / (n + 3);                                // all-time miss rate (smoothed: no history ≈ 1/3)
		const s = h.h || '';
		let num = 0, den = 0;                                         // recent results, newest counting most
		for (let k = 0; k < s.length; k++) { const wt = Math.pow(0.6, s.length - 1 - k); den += wt; if (s[k] === '0') num += wt; }
		const miss = 0.4 * err + 0.6 * (den ? num / den : err);
		const sinceRight = Math.max(0, (now - (h.lr || it.last || now)) / DAY);
		const fRight = 1 + 0.25 * Math.log2(1 + sinceRight);           // longer since you got it right → a bit more likely
		let fWrong = 1;
		if (h.lw) {                                                    // a recent miss counts for a lot, fading faster
			const after = s.match(/1*$/)[0].length;                    // the more you've got it right since, and the better
			const tau = 5 / (1 + after) * (0.5 + err);                 // your record overall
			fWrong = 1 + 2 * Math.exp(-((now - h.lw) / DAY) / tau);
		}
		const fLvl = 1 + 0.12 * (MAX - it.box);                        // lower level → more likely
		const over = today() - it.due;
		const fDue = over >= 0 ? 1.3 + 0.05 * Math.min(over, 10) : 1;  // due / overdue → more likely
		const fTyped = h.ty ? 1 : 1.3;                                 // never typed right yet → more likely
		const fs = deep && h.f ? h.f : '', fMiss = fs ? (fs.match(/0/g) || []).length / fs.length : 0;
		const fDeep = 1 + 0.8 * fMiss;                                 // deep section: missed follow-ups (film, character) → more likely
		const weight = (0.1 + miss) * fRight * fWrong * fLvl * fDue * fTyped * fDeep;
		const why = fWrong > 1.8 ? 'missed recently' : fMiss >= 0.5 ? 'missed the follow-ups' : miss > 0.45 ? `${r} right · ${w} wrong` : sinceRight >= 7 ? `not right in ${Math.round(sinceRight)} days`
			: !h.ty ? 'never typed right yet' : over > 0 ? 'overdue' : '';
		return { weight, why };
	}
	// Smart review over a pool. Items you haven't got right many times yet (all time, in any mode) get a guaranteed
	// slice of the questions: up to half of them when several are new, so new ones come up a lot but are still
	// mixed in with ones you know. The boost fades with each right answer and is gone at 10 right.
	const FRESH_SHARE_EACH = 0.2, FRESH_SHARE_MAX = 0.5;
	function smartWeights(ids, prog, now, deep) {
		const info = {};
		let sumF = 0, freshTot = 0, restTot = 0;
		ids.forEach(id => {
			const x = info[id] = smartInfo(id, prog, now, deep), p = prog[id] || {};
			x.right = (p.learnRight || 0) + (p.testRight || 0);
			x.fresh = Math.pow(Math.max(0, 1 - x.right / 10), 2);   // 1 when never right, ¼ at 5 right, 0 from 10 right
			sumF += x.fresh;
			if (x.fresh > 0) freshTot += x.weight; else restTot += x.weight;
		});
		const share = Math.min(FRESH_SHARE_MAX, FRESH_SHARE_EACH * sumF);
		if (sumF > 0 && restTot > 0 && freshTot / (freshTot + restTot) < share) {
			const target = share / (1 - share) * restTot;
			ids.forEach(id => {
				const x = info[id]; if (!x.fresh) return;
				const w = target * x.fresh / sumF;
				if (w > x.weight) { x.weight = w; x.why = x.right ? `still new · right ${x.right}×` : 'new · not right yet'; }
			});
		}
		return info;
	}
	function weightedPick(ids, wfn) {
		const ws = ids.map(wfn), tot = ws.reduce((a, b) => a + b, 0);
		let x = Math.random() * tot;
		for (let i = 0; i < ids.length; i++) { x -= ws[i]; if (x <= 0) return ids[i]; }
		return ids[ids.length - 1];
	}
	// reviews for a mixed session: everything due first, then the closest-to-due lowest levels
	function pickReviews(n) {
		const due = dueIds();
		if (due.length >= n) return due.slice(0, n);
		const rest = started().filter(id => !due.includes(id))
			.sort((a, b) => st.items[a].box - st.items[b].box || st.items[a].due - st.items[b].due);
		return due.concat(rest).slice(0, n);
	}
	function streak() {
		let d = today(), n = 0;
		if (!st.days[d]) d--;            // nothing yet today: the streak can still be alive from yesterday
		while (st.days[d]) { n++; d--; }
		return n;
	}
	function logDay(field, inc = 1) {
		const d = st.days[today()] || (st.days[today()] = { reviewed: 0, reviewRight: 0, learned: 0, sessions: 0 });
		d[field] = (d[field] || 0) + inc;
	}

	// ---------- markup ----------
	A.root.innerHTML = `
	${DAILY ? `<div class="ql-daily" hidden>
		<section class="panel">
			<h2>Daily</h2>
			<div class="ql-modes">
				<div class="ql-mode">
					<div class="ql-mode-head"><b>Today's set</b><span class="ql-mode-tag new qd-tag"></span></div>
					<div class="sub-label">How much to learn today</div>
					<div class="seg qd-learnx">${[1, 2, 3].map(n => `<button class="seg-btn" data-val="${n}">${n}x<span class="seg-note"></span></button>`).join('')}</div>
					<p class="ql-mode-desc qd-learn-desc"></p>
					<ul class="qd-set"></ul>
					<button class="btn-primary qd-go" data-type="dlearn"></button>
				</div>
				<div class="ql-mode">
					<div class="ql-mode-head"><b>Practice today's set</b><span class="ql-mode-tag review qd-window"></span></div>
					<div class="sub-label">Questions</div>
					<div class="seg qd-testx">${[1, 2, 3].map(n => `<button class="seg-btn" data-val="${n}">${n}x<span class="seg-note"></span></button>`).join('')}</div>
					<p class="ql-mode-desc qd-test-desc"></p>
					<div class="qd-two">
						<button class="btn-primary qd-go" data-type="dmc">Learn<span class="seg-note">multiple choice</span></button>
						<button class="btn-primary qd-go" data-type="dtest">Test<span class="seg-note">typed</span></button>
					</div>
				</div>
				<div class="ql-mode">
					<div class="ql-mode-head"><b>Mixed test</b><span class="ql-mode-tag type">typed · half new, half older</span></div>
					<div class="sub-label">Questions</div>
					<div class="seg qd-mixcount">${MIX_COUNTS.map(n => `<button class="seg-btn" data-val="${n}">${n}</button>`).join('')}</div>
					<p class="ql-mode-desc qd-mix-desc"></p>
					<button class="btn-primary qd-go" data-type="dmix">Start mixed test &rarr;</button>
				</div>
				${TOGGLES.some(t => !t.deep) ? `<div class="ql-mode ql-toggle-card"><div class="sub-label" style="margin-top:0">For everything on this tab</div>${togglesHTML('ql-toggles-daily', 'main')}</div>` : ''}
				<div class="ql-mode">
					<label class="ql-level-pick" style="margin-top:0"><span class="qd-days-label"></span>
						<input type="range" class="qd-days" min="1" max="${DAYS_MAX}" step="1" />
						<span class="ql-level-ticks">${d3.range(1, DAYS_MAX + 1).map(n => `<i>${n}</i>`).join('')}</span></label>
					<p class="ql-mode-desc" style="margin-bottom:0">How many days of learning the practice and mixed tests cover.</p>
				</div>
			</div>
		</section>
	</div>` : ''}
	<div class="ql-home">
		<section class="panel">
			<h2>Quick Learn</h2>
			<div class="ql-today"></div>
			${A.extra ? A.extra.choices.map((c, i) => `<label class="check-row ql-extra"><input type="checkbox" class="ql-extra-box" data-i="${i}" /> <span><b>${esc(c.label)}</b><br><span class="muted">${esc(c.note)}</span></span></label>`).join('') : ''}
			<div class="ql-modes">
				<div class="ql-mode">
					<div class="ql-mode-head"><b>Learn new</b><span class="ql-mode-tag new">100% new</span></div>
					<p class="ql-mode-desc ql-desc-new"></p>
					<button class="btn-primary ql-go-new">Start &rarr;</button>
				</div>
				<div class="ql-mode">
					<div class="ql-mode-head"><b>Learn + review</b><span class="ql-mode-tag mixed ql-mixed-tag"></span></div>
					<p class="ql-mode-desc ql-desc-mixed"></p>
					<button class="btn-primary ql-go-mixed">Start &rarr;</button>
				</div>
				<div class="ql-mode">
					<div class="ql-mode-head"><b>Smart type review</b><span class="ql-mode-tag smart">typed · aims at weak spots</span></div>
					<div class="sub-label">Questions</div>
					<div class="seg ql-smartcount-seg">${[10, 20, 30, 50].map(n => `<button class="seg-btn" data-val="${n}">${n}</button>`).join('')}</div>
					<p class="ql-mode-desc ql-desc-smart"></p>
					<details class="ql-why"><summary>Most likely right now</summary><ol class="ql-why-list"></ol>
						<p class="hint" style="margin:0.3rem 0 0">Weighted by how often you've missed it (all time and lately), how long since you last got it right, how recently you missed it and how many times you've got it right since, its level, whether it's due, and whether you've ever typed it right. Once it's been asked in a session it gets less likely: slightly if you missed it, about half as likely if you got it right.</p></details>
					<button class="btn-primary ql-go-smart">Start smart typing &rarr;</button>
				</div>
				${HARD ? `<div class="ql-mode">
					<div class="ql-mode-head"><b>Hard type review</b><span class="ql-mode-tag smart">typed · newest + toughest only</span></div>
					<div class="sub-label">Questions</div>
					<div class="seg ql-hardcount-seg">${[10, 20, 30, 50].map(n => `<button class="seg-btn" data-val="${n}">${n}</button>`).join('')}</div>
					<p class="ql-mode-desc ql-desc-hard"></p>
					<details class="ql-hard-why"><summary>What's in it</summary><ol class="ql-hard-list"></ol></details>
					<button class="btn-primary ql-go-hard">Start hard typing &rarr;</button>
				</div>` : ''}
				<div class="ql-mode">
					<div class="ql-mode-head"><b>Smart review</b><span class="ql-mode-tag smart">mixed · aims at weak spots</span></div>
					<div class="sub-label">Questions</div>
					<div class="seg ql-smartmixcount-seg">${[10, 20, 30, 50].map(n => `<button class="seg-btn" data-val="${n}">${n}</button>`).join('')}</div>
					<p class="ql-mode-desc ql-desc-smartmix"></p>
					<button class="btn-primary ql-go-smartmix">Start smart review &rarr;</button>
				</div>
				<div class="ql-mode">
					<div class="ql-mode-head"><b>Review only</b><span class="ql-mode-tag review">pick a level</span></div>
					<label class="ql-level-pick">
						<span class="ql-level-pick-label"></span>
						<input type="range" class="ql-level-slider" min="0" max="${MAX}" step="1" />
						<span class="ql-level-ticks">${d3.range(0, MAX + 1).map(l => `<i>${l === 0 ? 'All' : l === MAX ? 'M' : 'L' + l}</i>`).join('')}</span>
					</label>
					<p class="ql-mode-desc ql-desc-review"></p>
					<button class="btn-primary ql-go-review">Start review &rarr;</button>
				</div>
				<div class="ql-mode">
					<div class="ql-mode-head"><b>Type review</b><span class="ql-mode-tag type">100% typed</span></div>
					<div class="sub-label">Questions</div>
					<div class="seg ql-typecount-seg">${[10, 20, 30].map(n => `<button class="seg-btn" data-val="${n}">${n}</button>`).join('')}<button class="seg-btn" data-val="0">All</button></div>
					<p class="ql-mode-desc ql-desc-type"></p>
					<button class="btn-primary ql-go-type">Start typing &rarr;</button>
				</div>
				${GROUPS ? `<div class="ql-mode ql-group-card"><div class="sub-label" style="margin-top:0">${esc(GROUPS.label)} in reviews</div><div class="ql-groups"></div><p class="hint" style="margin:0.3rem 0 0">All the reviews only ask the ticked ones.</p></div>` : ''}
				${TOGGLES.some(t => !t.deep) ? `<div class="ql-mode ql-toggle-card"><div class="sub-label" style="margin-top:0">For all the reviews</div>${togglesHTML('ql-toggles-home', 'main')}<p class="hint" style="margin:0.3rem 0 0">You can flip these during a review too.</p></div>` : ''}
			</div>
		</section>
		${DEEP ? `<section class="panel ql-deep">
			<h2>${esc(DEEP.title)}</h2>
			<p class="hint" style="margin:0 0 0.6rem">${esc(DEEP.desc)}</p>
			${togglesHTML('ql-toggles-deep', 'deep') ? `<div class="ql-mode ql-toggle-card">${togglesHTML('ql-toggles-deep', 'deep')}<p class="hint" style="margin:0.3rem 0 0">You can flip these mid-round too.</p></div>` : ''}
			<div class="sub-label">Questions</div>
			<div class="seg ql-deepcount-seg">${[10, 20, 30, 50].map(n => `<button class="seg-btn" data-val="${n}">${n}</button>`).join('')}</div>
			<p class="ql-mode-desc ql-desc-deep"></p>
			<div class="ql-deep-go">
				<button class="btn-primary ql-go-deep" data-type="review">Review<span class="seg-note">half typed</span></button>
				<button class="btn-primary ql-go-deep" data-type="typereview">Type review<span class="seg-note">random</span></button>
				<button class="btn-primary ql-go-deep" data-type="smart">Smart type review<span class="seg-note">weak spots</span></button>
			</div>
		</section>` : ''}
		<section class="panel">
			<h2>Up next</h2>
			<ol class="ql-upnext"></ol>
			<details class="more ql-settings"><summary><span class="more-title">Settings</span><span class="more-sum"></span></summary><div class="more-body">
				<div class="sub-label">Path for new ones</div>
				<div class="seg ql-path-seg"></div>
				<div class="ql-path-opts"></div>
				<div class="ql-new-wrap"><div class="sub-label">New per session</div>
				<div class="seg ql-new-seg">${[3, 5, 8, 10].map(n => `<button class="seg-btn" data-val="${n}" data-sum="${n} new">${n}</button>`).join('')}</div></div>
				<div class="sub-label">Typing</div>
				<div class="seg ql-type-seg">
					<button class="seg-btn" data-val="on" data-sum="typing on">On <span class="seg-note">for new · level ${TYPE_FROM}+ reviews</span></button>
					<button class="seg-btn" data-val="off" data-sum="typing off">Off <span class="seg-note">multiple choice only</span></button>
				</div>
				<p class="hint" style="margin:0.5rem 0 0">${esc(A.settingsNote || '')}</p>
			</div></details>
		</section>
		<section class="panel">
			<h2>Your levels</h2>
			<div class="ql-levels"></div>
			<p class="hint ql-level-hint" style="margin:0.5rem 0 0"></p>
			<button class="btn-link ql-reset" style="margin-top:0.4rem">Reset Quick Learn</button>
		</section>
	</div>
	<section class="panel ql-session" hidden>
		<div class="play-header">
			<h2 class="ql-phase"></h2>
			<button class="btn-link ql-exit">&larr; End session</button>
		</div>
		${togglesHTML('ql-toggles-session', 'all')}
		<div class="ql-exit-box" hidden>
			<div class="ql-exit-title">End this session?</div>
			<div class="mode-actions">
				<button class="btn-primary ql-exit-save">Save &amp; exit</button>
				<button class="btn-secondary ql-exit-discard">Exit without saving</button>
				<button class="btn-link ql-exit-cancel">Keep going</button>
			</div>
			<p class="hint" style="margin:0.3rem 0 0">“Without saving” undoes everything from this session — levels, streak and My Progress stats.</p>
		</div>
		<div class="score-row"><span class="ql-count"></span><span class="ql-steps"></span></div>
		<div class="qbar"><div class="ql-bar"></div></div>
		<div class="ql-card"></div>
		<div class="feedback ql-feedback"></div>
		<div class="mode-actions"><button class="btn-primary ql-next" hidden>Next &rarr;</button></div>
		<p class="hint key-hint ql-keys"></p>
	</section>
	<section class="panel ql-done" hidden>
		<h2>Session complete</h2>
		<div class="big-score ql-done-score"></div>
		<ul class="result-list ql-done-list"></ul>
		<button class="btn-primary ql-done-mistakes" style="margin-top:0.8rem;width:100%" hidden></button>
		<div class="mode-actions summary-actions" style="margin-top:0.8rem">
			<button class="btn-primary ql-done-again">Go again</button>
			<button class="btn-secondary ql-done-home">Done</button>
		</div>
		<button class="btn-link ql-done-discard" style="margin-top:0.5rem">Don't save this session</button>
	</section>`;

	// shows one of: 'ql' (home), 'daily', 'session', 'done'
	function screen(which) {
		$('.ql-home').hidden = which !== 'ql'; $('.ql-session').hidden = which !== 'session'; $('.ql-done').hidden = which !== 'done';
		if (DAILY) $('.ql-daily').hidden = which !== 'daily';
	}

	// games start from buttons far down the page: bring the question (or the results) to the top
	function toTop(sel) { const box = A.root.closest('#sidebar'); if (box) box.scrollTop += $(sel).getBoundingClientRect().top - box.getBoundingClientRect().top - 8; }

	// ---------- daily ----------
	const plural = (n, w) => `${n} ${n === 1 ? w : w.replace(/y$/, 'ie') + 's'}`;
	// some games' titles already say the answer
	const extraAnswer = id => { const a = A.answerText(id); return A.title(id).includes(a) ? '' : a; };
	function renderDaily() {
		const D = st.settings.daily, p = dailyPlan(), nAll = p.learned.length + p.todo.length;
		const seg = (cls, cur, note) => $(cls).querySelectorAll('.seg-btn').forEach(b => { b.classList.toggle('active', +b.dataset.val === cur); const s = b.querySelector('.seg-note'); if (s && note) s.textContent = note(+b.dataset.val); });
		seg('.qd-learnx', D.learnX, n => (p.batches ? plural(n, DAILY.batch) : plural(n * st.settings.newPerDay, DAILY.noun)));
		$('.qd-tag').textContent = `${p.learned.length} of ${nAll} learned`;
		$('.qd-learn-desc').innerHTML = p.todo.length ? `${p.learned.length ? 'Still to learn' : 'Next up'}: ${p.batches ? `<b>${esc(p.batches.join(', '))}</b> (${plural(p.todo.length, DAILY.noun)})` : `<b>${plural(p.todo.length, DAILY.noun)}</b>`}. Same order as Quick Learn: ${A.story && p.batches ? 'the story of the year, then' : 'see'} the answers, then multiple choice.`
			: nAll ? (upNext(1).length && D.learnX < 3 ? 'Today\'s set is learned. Want more? Pick a bigger size above and it adds to it.' : 'Today\'s set is learned.') : 'Everything on this path is started. Pick another path in Quick Learn\'s settings.';
		$('.qd-set').innerHTML = p.learned.map(id => `<li class="done"><span>✓ ${esc(A.title(id))}</span><span class="res">${esc(extraAnswer(id))}</span></li>`).join('') + p.todo.map(id => `<li><span>${esc(A.title(id))}</span></li>`).join('');
		const go = type => A.root.querySelector(`.qd-go[data-type=${type}]`);
		go('dlearn').innerHTML = p.todo.length ? `Learn ${p.learned.length ? 'the other ' : ''}${p.todo.length} &rarr;` : 'Learned ✓'; go('dlearn').disabled = !p.todo.length;
		const win = introOn(D.days), when = D.days === 1 ? 'today' : D.days === 2 ? 'today and yesterday' : `in the last ${D.days} days`;
		$('.qd-window').textContent = D.days === 1 ? 'today' : D.days === 2 ? 'today + yesterday' : `last ${D.days} days`;
		seg('.qd-testx', D.testX, n => (win.length ? plural(n * win.length, 'question') : ''));
		const none = `Nothing learned ${when} yet. ${D.days === 1 ? 'Learn today\'s set first, or include more days below.' : 'Learn today\'s set first.'}`;
		$('.qd-test-desc').textContent = win.length ? `All ${win.length} you learned ${when}, ${D.testX === 1 ? 'once' : D.testX === 2 ? 'twice' : 'three times'} each.` : none;
		go('dmc').disabled = go('dtest').disabled = !win.length;
		seg('.qd-mixcount', D.mixCount);
		const m = mixParts();
		$('.qd-mix-desc').textContent = !win.length ? none : m.O.length ? `${m.nT} from what you learned ${when} and ${m.nO} picked at random from the ${m.O.length} you learned before that.` : `${m.nT} from what you learned ${when}. Nothing older to mix in yet.`;
		go('dmix').disabled = !win.length;
		$('.qd-days').value = D.days;
		$('.qd-days-label').innerHTML = `Days to include: <b>${D.days === 1 ? 'just today' : D.days === 2 ? when : `the last ${D.days} days`}</b>`;
		A.renderHome(levelOf, new Set(p.todo), { LEVEL_COLORS, UP_NEXT_COLOR, MAX });
	}
	if (DAILY) {
		[['.qd-learnx', 'learnX'], ['.qd-testx', 'testX'], ['.qd-mixcount', 'mixCount']].forEach(([cls, key]) => $(cls).addEventListener('click', e => { const b = e.target.closest('.seg-btn'); if (!b) return; st.settings.daily[key] = +b.dataset.val; save(); renderDaily(); }));
		$('.qd-days').addEventListener('input', e => { st.settings.daily.days = +e.target.value; save(); renderDaily(); });
		A.root.querySelectorAll('.qd-go').forEach(b => b.addEventListener('click', () => startSession(b.dataset.type)));
	}

	// ---------- home ----------
	function counts() {
		const next = nextNew(), nNew = next.length, nStarted = started().length;
		const want = nextReviewN(nNew), nRev = Math.min(want, nStarted);
		const b = next.length ? batchOf(next[0]) : null;
		// "2020", or "the rest of 2021" when some of it is already started
		const batch = b ? (A.allIds.some(id => st.items[id] && batchOf(id).key === b.key) ? 'the rest of ' : '') + b.label : '';
		return { want, nNew, nStarted, nRev, batch, due: dueIds().length };
	}
	function renderHome() {
		setView(false); syncToggles();
		screen(page);
		A.setTabsVisible(true);
		if (page === 'daily') return renderDaily();
		const c = counts(), t = today(), d = st.days[t] || {};
		$('.ql-today').innerHTML = `
			<div class="ql-stat-row">
				<div class="ql-stat"><b>${streak()}</b><span>day streak</span></div>
				<div class="ql-stat"><b>${c.due}</b><span>due for review</span></div>
				<div class="ql-stat"><b>${d.learned || 0}</b><span>new today</span></div>
			</div>
			<div class="ql-started">${c.nStarted} of ${A.allIds.length} started · ${A.allIds.filter(id => levelOf(id) >= MAX).length} mastered${d.sessions ? ` · ${d.sessions} session${d.sessions === 1 ? '' : 's'} today` : ''}</div>`;

		$('.ql-desc-new').innerHTML = c.nNew ? `${c.nNew} new${c.batch ? ` — <b>${esc(c.batch)}</b>` : ''}: see the answers, then multiple choice${st.settings.typing ? ', then typing if you like' : ''}.` : 'Everything on this path is started — pick another path in Settings.';
		$('.ql-go-new').disabled = !c.nNew;
		$('.ql-mixed-tag').textContent = `${c.want} review + ${c.nNew} new`;
		$('.ql-desc-mixed').innerHTML = c.nStarted
			? `${c.nNew} new${c.batch ? ` (${esc(c.batch)})` : ''} + ${c.nRev} review${c.nRev === 1 ? '' : 's'} (${c.due ? `${Math.min(c.due, c.nRev)} due` : 'none due — extra practice'}). New ones are studied first, then mixed in.`
			: 'Unlocks once you have learned a few — start with Learn new.';
		$('.ql-go-mixed').disabled = !c.nStarted;

		const sl = $('.ql-level-slider');
		sl.value = st.settings.reviewLevel;
		renderGroups();
		renderReviewPick();
		renderTypePick();
		renderSmartPick(); renderHardPick();
		renderDeepPick();

		if (A.extra) A.root.querySelectorAll('.ql-extra-box').forEach(b => { b.checked = A.extra.choices[+b.dataset.i].value === (st.settings.extra || false); });
		const p = st.settings.path;
		$('.ql-path-seg').innerHTML = A.paths.map(x => `<button class="seg-btn ${x.id === p.id ? 'active' : ''}" data-val="${x.id}">${esc(x.label)}</button>`).join('');
		const def = A.paths.find(x => x.id === p.id) || A.paths[0];
		$('.ql-path-opts').innerHTML = (def.options || []).map(o => `<label class="ql-opt">${esc(o.label)}
			<select data-key="${o.key}" data-sum="1">${o.choices.map(([v, l]) => `<option value="${esc(v)}" ${p.opts[o.key] === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`).join('')
			+ (def.note ? `<p class="hint" style="margin:0.4rem 0 0">${esc(def.note)}</p>` : '');
		$('.ql-path-opts').querySelectorAll('select').forEach(s => s.addEventListener('change', () => { p.opts[s.dataset.key] = s.value; save(); renderHome(); }));
		$('.ql-new-wrap').hidden = !!(A.newBatch && A.allIds.length && batchOf(A.allIds[0]));
		$('.ql-new-seg').querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', +b.dataset.val === st.settings.newPerDay));
		$('.ql-type-seg').querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', (b.dataset.val === 'on') === st.settings.typing));
		const nxt = nextNew();
		$('.ql-upnext').innerHTML = nxt.length ? nxt.map(id => `<li>${esc(A.title(id))}${A.isLearned(id) ? ' <span class="muted">(already known — quick check)</span>' : ''}</li>`).join('')
			: '<li class="muted">Everything on this path is started. Pick another path, or keep reviewing.</li>';

		const cnt = d3.range(0, MAX + 1).map(l => A.allIds.filter(id => levelOf(id) === l).length);
		const total = A.allIds.length;
		$('.ql-levels').innerHTML = `<div class="ql-level-bar">${cnt.slice(1).map((n, i) => n ? `<span style="width:${100 * n / total}%;background:${LEVEL_COLORS[i + 1]}"></span>` : '').join('')}</div>
			<div class="ql-level-legend">${cnt.map((n, l) => `<span><i style="background:${l ? LEVEL_COLORS[l] : 'var(--panel-2)'}"></i>${l === 0 ? 'Not started' : lvlLabel(l)} <b>${n}</b></span>`).join('')}
			<span><i style="background:${UP_NEXT_COLOR}"></i>Up next</span></div>`;
		$('.ql-level-hint').textContent = `Answer a card right when it's due and it moves up a level (back in 1, 2, 4, 8, 16, then 30 days). Right before it's due counts as extra practice — the level stays. A miss drops it to level 1. `
			+ (st.settings.typing ? `Levels 1–2 are multiple choice; from level ${TYPE_FROM} you type.` : 'Typing is off, so every card is multiple choice.');

		A.renderHome(levelOf, new Set(nxt), { LEVEL_COLORS, UP_NEXT_COLOR, MAX });
	}
	function renderGroups() {
		if (!GROUPS) return;
		const learned = started();
		$('.ql-groups').innerHTML = GROUPS.groups.map(g => `<label class="check-row"><input type="checkbox" data-group="${esc(g.key)}" ${st.settings.groups[g.key] !== false ? 'checked' : ''} />
			${g.color ? `<span class="ql-lvl-dot" style="background:${g.color}"></span>` : ''}${esc(g.label)} <span class="muted">${learned.filter(id => GROUPS.of(id) === g.key).length}</span></label>`).join('');
	}
	// most times one item is asked: about 10% of the session, or more only when that many questions can't be filled otherwise
	const askLimit = (want, n) => Math.max(1, Math.round(want * 0.1), Math.ceil(want / Math.max(n, 1)));
	const limitText = (want, n) => { const k = askLimit(want, n); return k === 1 ? 'no repeats' : `each at most ${k === 2 ? 'twice' : k + ' times'}`; };
	const reviewCount = n => Math.min(REVIEW_CAP, Math.max(n, 10));
	const noneText = () => GROUPS && GROUPS.groups.every(g => st.settings.groups[g.key] === false) ? `Tick at least one of the ${GROUPS.label.toLowerCase()} below.`
		: started().length ? `Nothing learned in the ticked ${GROUPS ? GROUPS.label.toLowerCase() : 'ones'} yet.` : 'Nothing learned yet — learn some new ones first.';
	function renderReviewPick() {
		const l = st.settings.reviewLevel, ids = reviewable(l), due = ids.filter(id => st.items[id].due <= today()).length;
		const dot = l ? `<span class="ql-lvl-dot" style="background:${LEVEL_COLORS[l]}"></span>`
			: `<span class="ql-lvl-dot" style="background:linear-gradient(90deg,${LEVEL_COLORS.slice(1).join(',')})"></span>`;
		$('.ql-level-pick-label').innerHTML = `${dot}${l ? lvlLabel(l) : 'All levels'} · <b>${ids.length}</b> card${ids.length === 1 ? '' : 's'}`;
		$('.ql-desc-review').textContent = ids.length
			? `${reviewCount(ids.length)} questions drawn at random from ${ids.length} (${limitText(reviewCount(ids.length), ids.length)}) · ${due} due now, and those come up more. ${reviewStyleText(l)}`
			: l === 0 ? noneText()
			: l === 1 ? 'Nothing at level 1 yet — learn some new ones first.'
			: l === MAX ? 'Nothing mastered yet.' : `Nothing at ${lvlName(l)} yet.`;
		$('.ql-go-review').disabled = !ids.length;
	}
	const reviewStyleText = () => (st.settings.typing ? 'Half typed, half multiple choice.' : 'Multiple choice (typing is off).');
	function renderTypePick() {
		const ids = reviewable(0), due = ids.filter(id => st.items[id].due <= today()).length, n = st.settings.typeCount || ids.length;
		$('.ql-typecount-seg').querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', +b.dataset.val === st.settings.typeCount));
		$('.ql-desc-type').textContent = ids.length
			? `${n} typed questions drawn at random from the ${ids.length} you've learned (${limitText(n, ids.length)}) · ${due} due now, and those come up more.`
			: noneText();
		$('.ql-go-type').disabled = !ids.length;
	}
	function renderSmartPick() {
		const ids = reviewable(0);
		$('.ql-smartcount-seg').querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', +b.dataset.val === st.settings.smartCount));
		$('.ql-desc-smart').textContent = ids.length
			? `${st.settings.smartCount} typed questions from the ${ids.length} you've learned, picked again after every answer so the ones you miss come back more than the ones you get right (${limitText(st.settings.smartCount, ids.length)}).`
			: noneText();
		$('.ql-go-smart').disabled = !ids.length;
		$('.ql-smartmixcount-seg').querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', +b.dataset.val === st.settings.smartMixCount));
		$('.ql-desc-smartmix').textContent = ids.length
			? `${st.settings.smartMixCount} questions, ${st.settings.typing ? 'half typed and half multiple choice' : 'multiple choice (typing is off)'}, picked the same smart way as Smart type review.`
			: noneText();
		$('.ql-go-smartmix').disabled = !ids.length;
		const why = $('.ql-why'); why.hidden = !ids.length;
		if (!ids.length) return;
		const w = smartWeights(ids, readProg(), Date.now()), info = ids.map(id => ({ id, ...w[id] }));
		const tot = info.reduce((a, b) => a + b.weight, 0);
		$('.ql-why-list').innerHTML = info.sort((a, b) => b.weight - a.weight).slice(0, 8).map(x =>
			`<li><span>${esc(A.title(x.id))}${x.why ? ` <span class="muted">· ${esc(x.why)}</span>` : ''}</span><b>${(100 * x.weight / tot).toFixed(x.weight / tot < 0.1 ? 1 : 0)}%</b></li>`).join('');
	}
	// Hard type review: only the ones you learned in the last week and the ones you find hardest
	// (missed recently, missed a lot, never typed right…), everything typed, nothing easy mixed in
	const HARD_RECENT_DAYS = 7, HARD_RECENT_MAX = 12;
	function hardPool() {
		const ids = reviewable(0);
		if (ids.length <= 12) return { ids, recent: ids.filter(id => (st.items[id].intro || 0) >= today() - HARD_RECENT_DAYS), hard: ids };
		const prog = readProg(), now = Date.now();
		const recent = ids.filter(id => (st.items[id].intro || 0) >= today() - HARD_RECENT_DAYS)
			.sort((a, b) => (st.items[b].intro || 0) - (st.items[a].intro || 0) || (st.items[b].last || 0) - (st.items[a].last || 0)).slice(0, HARD_RECENT_MAX);
		const nHard = Math.min(40, Math.max(10, Math.ceil(ids.length * 0.15)));
		const score = {}; ids.forEach(id => { score[id] = smartInfo(id, prog, now).weight; });
		const hard = ids.filter(id => !recent.includes(id)).sort((a, b) => score[b] - score[a]).slice(0, nHard);
		return { ids: recent.concat(hard), recent, hard };
	}
	function renderHardPick() {
		if (!HARD) return;
		const { ids, recent } = hardPool();
		$('.ql-hardcount-seg').querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', +b.dataset.val === st.settings.hardCount));
		$('.ql-desc-hard').textContent = ids.length
			? `${st.settings.hardCount} typed questions from just ${ids.length}: ${recent.length} learned in the last week and ${ids.length - recent.length} you find hardest. The ones you miss come back more than the ones you get right (${limitText(st.settings.hardCount, ids.length)}).`
			: 'Learn some first — this only asks ones you have started.';
		$('.ql-go-hard').disabled = !ids.length;
		const prog = readProg(), now = Date.now();
		$('.ql-hard-list').innerHTML = ids.map(id => {
			const why = recent.includes(id) ? 'new this week' : (smartInfo(id, prog, now).why || 'tough one');
			return `<li><span>${esc(A.title(id))} <span class="muted">· ${esc(why)}</span></span></li>`;
		}).join('');
	}
	const deepPool = () => (DEEP ? reviewable(0).filter(DEEP.filter) : []);
	function renderDeepPick() {
		if (!DEEP) return;
		const ids = deepPool();
		$('.ql-deepcount-seg').querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', +b.dataset.val === st.settings.deepCount));
		$('.ql-desc-deep').textContent = ids.length ? `${st.settings.deepCount} questions drawn from the ${ids.length} ${DEEP.noun} you've learned (${limitText(st.settings.deepCount, ids.length)}).` : noneText();
		A.root.querySelectorAll('.ql-go-deep').forEach(b => { b.disabled = !ids.length; });
	}
	$('.ql-smartmixcount-seg').addEventListener('click', e => { const b = e.target.closest('.seg-btn'); if (!b) return; st.settings.smartMixCount = +b.dataset.val; save(); renderSmartPick(); });
	if (DEEP) $('.ql-deepcount-seg').addEventListener('click', e => { const b = e.target.closest('.seg-btn'); if (!b) return; st.settings.deepCount = +b.dataset.val; save(); renderDeepPick(); });
	if (HARD) $('.ql-hardcount-seg').addEventListener('click', e => { const b = e.target.closest('.seg-btn'); if (!b) return; st.settings.hardCount = +b.dataset.val; save(); renderHardPick(); });
	$('.ql-smartcount-seg').addEventListener('click', e => { const b = e.target.closest('.seg-btn'); if (!b) return; st.settings.smartCount = +b.dataset.val; save(); renderSmartPick(); });
	A.root.addEventListener('change', e => {
		const cb = e.target.closest('[data-group]'); if (!cb) return;
		st.settings.groups[cb.dataset.group] = cb.checked; save(); renderGroups(); renderReviewPick(); renderTypePick(); renderSmartPick(); renderHardPick(); renderDeepPick();
	});
	$('.ql-typecount-seg').addEventListener('click', e => { const b = e.target.closest('.seg-btn'); if (!b) return; st.settings.typeCount = +b.dataset.val; save(); renderTypePick(); });
	$('.ql-level-slider').addEventListener('input', e => { st.settings.reviewLevel = +e.target.value; save(); renderReviewPick(); });
	$('.ql-path-seg').addEventListener('click', e => { const b = e.target.closest('.seg-btn'); if (!b) return; st.settings.path.id = b.dataset.val; save(); renderHome(); });
	// at most one is on: ticking one unticks the other
	if (A.extra) A.root.querySelectorAll('.ql-extra-box').forEach(b => b.addEventListener('change', () => {
		st.settings.extra = b.checked ? A.extra.choices[+b.dataset.i].value : false;
		save(); A.extra.set(st.settings.extra); renderHome();
	}));
	$('.ql-new-seg').addEventListener('click', e => { const b = e.target.closest('.seg-btn'); if (!b) return; st.settings.newPerDay = +b.dataset.val; save(); renderHome(); });
	$('.ql-type-seg').addEventListener('click', e => { const b = e.target.closest('.seg-btn'); if (!b) return; st.settings.typing = b.dataset.val === 'on'; save(); renderHome(); });
	$('.ql-reset').addEventListener('click', async () => {
		if (!(await askUser('Reset Quick Learn levels and streak? (Your Play/My Progress stats are kept.)'))) return;
		st.items = {}; st.days = {}; st.hist = {}; save(); renderHome();
	});

	// ---------- session ----------
	const PHASES = { practice: ['practice'], new: ['place', 'study', 'mc', 'fix', 'offer', 'recall'], mixed: ['study', 'mixed', 'fix'], review: ['review', 'fix'], typereview: ['review', 'fix'], smart: ['review'], smartmix: ['review'], hard: ['review'],
		dlearn: ['place', 'study', 'mc', 'fix', 'offer', 'recall'], dmc: ['review'], dtest: ['review'], dmix: ['review'] };
	const PHASE_LABEL = { place: 'Quick check', review: 'Review', study: 'New · see the answers', mc: 'New · multiple choice', fix: 'Try again',
		offer: 'New · typing?', recall: 'New · type them', mixed: 'Learn + review', practice: 'Mistakes practice' };
	const TYPE_LABEL = { new: 'Learn new', mixed: 'Learn + review', review: 'Review only', typereview: 'Type review', smart: 'Smart type review', smartmix: 'Smart review', hard: 'Hard type review', practice: 'Mistakes practice',
		dlearn: 'Today\'s set', dmc: 'Daily learn', dtest: 'Daily test', dmix: 'Mixed test' };
	let X = null;         // current session
	let snapshot = null;  // state before the session, for "exit without saving"

	function syncToggles() {
		A.root.querySelectorAll('[data-toggle]').forEach(cb => { cb.checked = !!tog()[cb.dataset.toggle]; });
		const box = $('.ql-toggles-session'); if (box) box.hidden = !(X && (X.practice || isReviewType(X.type) || isDaily(X.type)));
		A.root.querySelectorAll('.ql-toggles-session [data-deep-toggle]').forEach(l => { l.hidden = !(X && X.deep); });
		A.root.querySelectorAll('.ql-toggles-session [data-main-follow]').forEach(l => { l.hidden = !X || X.deep || X.practice || X.type === 'dlearn'; });
		A.root.querySelectorAll('.ql-toggles-session [data-reverse]').forEach(l => { l.hidden = !X || X.deep || X.practice || X.type === 'dlearn'; });
	}
	// ---------- the question either way round ----------
	const REV = A.reverse || null;
	// which way a review question goes: an item asked again goes the other way, otherwise it's an even mix
	function pickWay(cur) {
		if (!REV || cur.kind !== 'review' || cur.rev !== undefined) return;
		if (!tog().reverse || X.deep || !REV.can(cur.id)) { cur.rev = false; return; }
		if (!X.ways || !X.ways.length) X.ways = shuffle([true, true, false, false]);
		cur.rev = cur.id in X.way ? !X.way[cur.id] : X.ways.pop();
		X.way[cur.id] = cur.rev;
	}
	const promptOf = (cur, revealed) => (cur.rev ? REV.promptHTML(cur.id, revealed) : A.promptHTML(cur.id, revealed));
	const drawItem = (cur, revealed, hide) => A.renderItem(cur.id, revealed, hide, !!cur.rev);
	// follow-up keys still to come for the current item (their answers stay hidden on the stage)
	function hideNow() {
		if (!followsOn() || !X.cur || !X.cur.id) return [];
		const id = X.cur.id, active = new Set(followsFor(id).map(s => s.key));
		const keys = X.queue.filter(x => x.kind === 'follow' && x.id === id).map(x => x.key);
		if (X.cur.kind === 'follow' && !X.answered) keys.push(X.cur.key);
		return keys.filter(k => active.has(k));
	}
	function redrawCur() {
		if (!X || !X.cur || !X.cur.id) return;
		const pr = $('.ql-card .prompt'); if (pr && X.cur.kind !== 'follow') pr.innerHTML = promptOf(X.cur, X.answered);
		drawItem(X.cur, X.answered || X.cur.kind === 'follow', hideNow());
	}
	A.root.addEventListener('change', e => {
		const cb = e.target.closest('[data-toggle]'); if (!cb) return;
		const tg = tog();
		tg[cb.dataset.toggle] = cb.checked;
		if (cb.checked) (TOGGLES.find(t => t.key === cb.dataset.toggle).excludes || []).forEach(k => { tg[k] = false; });   // e.g. showing the film and guessing it
		save(); syncToggles();
		if (X && (X.practice || isReviewType(X.type) || isDaily(X.type))) {
			setView(true);
			// redraw the current card with the new setting, keeping whatever was already answered
			// a bonus question that was just switched off is skipped
			if (X.cur && X.cur.kind === 'follow' && !X.answered && !followsFor(X.cur.id).some(s => s.key === X.cur.key)) return nextStep();
			// reverse questions switched off while one is waiting: ask it the usual way instead
			if (cb.dataset.toggle === 'reverse' && !cb.checked && X.cur && X.cur.kind === 'review' && X.cur.rev && !X.answered) { X.way[X.cur.id] = false; X.queue.unshift({ ...X.cur, rev: false }); return nextStep(); }
			redrawCur();
			const inp = $('.ql-card .ql-input'); if (inp && !inp.disabled) inp.focus();
		}
	});
	// replay the ones you missed, as many times as it takes; nothing here touches levels, streaks or stats
	function startPractice(list) {
		setView(true);
		snapshot = null;   // "exit without saving" has nothing to undo here
		X = {
			type: 'practice', practice: true, deep: false, phase: null, queue: [], cur: null, answered: false,
			reviews: [], dueAtStart: new Set(), pool: [], drawLeft: 0, drawn: 0, recent: [], asked: {}, skipped: new Set(), styles: null,
			placement: [], newIds: [], fix: [], list,
			stats: { reviewed: 0, reviewRight: 0, learned: [], typed: [], missed: new Set(), near: new Set(), missStyle: {}, missRev: {}, promoted: [], practiced: [], follow: {} },
			way: {}, firstTry: {}, done: 0, total: list.length
		};
		A.setTabsVisible(false);
		screen('session'); toTop('.ql-session'); $('.ql-exit-box').hidden = true;
		syncToggles();
		nextPhase();
	}
	function startSession(type, deep) {
		setView(isReviewType(type) || isDaily(type));
		snapshot = { st: JSON.stringify(st), progress: A.getProgress() };
		const t = today();
		let reviews = [], fresh = [];
		if (type === 'new' || type === 'mixed') fresh = nextNew(); else if (type === 'dlearn') fresh = dailyPlan().todo;
		let fixed = null;   // Daily's games: the whole list of questions is set from the start
		if (type === 'dmc' || type === 'dtest') { const w = introOn(st.settings.daily.days); fixed = Round.spread(Array(st.settings.daily.testX).fill(w).flat()); }
		if (type === 'dmix') { const m = mixParts(); fixed = Round.spread(Round.fill(m.T, m.nT).concat(Round.fill(m.O, m.nO))); }
		if (type === 'mixed') reviews = pickReviews(nextReviewN(fresh.length));
		// review sessions draw one question at a time from this pool; an item can repeat, see askLimit
		deep = !!(deep && DEEP);
		const pool = fixed ? [...new Set(fixed)] : deep ? deepPool() : type === 'hard' ? hardPool().ids : type === 'review' ? reviewable(st.settings.reviewLevel) : isReviewType(type) ? reviewable(0) : [];
		const nDraw = fixed ? 0 : deep ? st.settings.deepCount : type === 'review' ? reviewCount(pool.length) : type === 'typereview' ? (st.settings.typeCount || pool.length)
			: type === 'smart' ? st.settings.smartCount : type === 'hard' ? st.settings.hardCount : type === 'smartmix' ? st.settings.smartMixCount : 0;
		X = {
			type, deep, fixed, phase: null, queue: [], cur: null, answered: false, wantTyping: false,
			reviews: shuffle(reviews), dueAtStart: new Set(reviews.concat(pool).filter(id => st.items[id].due <= t)),
			pool, limit: askLimit(nDraw, pool.length), drawLeft: nDraw, drawn: 0, recent: [], asked: {}, skipped: new Set(),
			styles: type === 'review' || type === 'smartmix' ? shuffle(Array.from({ length: nDraw }, (_, i) => st.settings.typing && i < Math.round(nDraw / 2) ? 'type' : 'mc')) : null,
			placement: fresh.filter(id => A.isLearned(id)), newIds: fresh.filter(id => !A.isLearned(id)), fix: [],
			stats: { reviewed: 0, reviewRight: 0, learned: [], typed: [], missed: new Set(), near: new Set(), missStyle: {}, missRev: {}, promoted: [], practiced: [], follow: {} },
			way: {}, firstTry: {}, done: 0, total: 0
		};
		const typeNew = st.settings.typing ? 1 : 0;
		X.total = fixed ? fixed.length : type === 'new' || type === 'dlearn' ? X.placement.length + X.newIds.length * 2
			: type === 'mixed' ? X.newIds.length * (2 + typeNew) + X.placement.length + X.reviews.length
			: nDraw;
		logDay('sessions');
		A.setTabsVisible(false);
		screen('session'); toTop('.ql-session'); $('.ql-exit-box').hidden = true;
		syncToggles();
		nextPhase();
	}
	const reviewItem = id => ({ id, kind: 'review', style: reviewStyle(id) });
	const placeItem = id => ({ id, kind: 'placement', style: st.settings.typing ? 'type' : 'mc' });
	// mixed queue: reviews shuffled, each new item's multiple choice dropped into the first part and
	// its typing (if on) somewhere after it
	function mixedQueue() {
		const q = shuffle([...X.reviews.map(reviewItem), ...X.placement.map(placeItem)]);
		const news = shuffle(X.newIds);
		news.forEach(id => { q.splice(rnd(0, Math.floor(q.length * 0.55)), 0, { id, kind: 'mc', style: 'mc' }); });
		if (st.settings.typing) news.forEach(id => {
			const at = q.findIndex(x => x.id === id && x.kind === 'mc');
			q.splice(rnd(Math.min(at + 2, q.length), q.length), 0, { id, kind: 'recall', style: 'type' });
		});
		return q;
	}
	function buildQueue(ph) {
		if (ph === 'practice') return shuffle(X.list).map(m => ({ id: m.id, kind: 'practice', style: m.style, rev: m.rev }));
		if (ph === 'place') return shuffle(X.placement.map(placeItem));
		if (ph === 'review' && X.fixed) return X.fixed.map(id => ({ id, kind: 'review', style: X.type === 'dmc' ? 'mc' : 'type' }));
		if (ph === 'review') return X.drawLeft > 0 ? [drawNext()] : [];
		if (ph === 'study') return X.newIds.flatMap((id, i) => {
			const b = A.story && batchOf(id), first = b && (!i || batchOf(X.newIds[i - 1]).key !== b.key);
			return [...(first ? [{ id, kind: 'story' }] : []), { id, kind: 'study' }];
		});
		if (ph === 'mc') return shuffle(X.newIds).map(id => ({ id, kind: 'mc', style: 'mc' }));
		if (ph === 'mixed') return mixedQueue();
		if (ph === 'fix') return shuffle(X.fix).map(f => ({ id: f.id, kind: 'fix', style: f.style, rev: f.rev }));
		if (ph === 'offer') return st.settings.typing && X.newIds.length ? [{ kind: 'offer' }] : [];
		if (ph === 'recall') return X.wantTyping ? shuffle(X.newIds).map(id => ({ id, kind: 'recall', style: 'type' })) : [];
		return [];
	}
	// next review question: never one of the last few asked; Smart review weights by history,
	// Review only / Type review favour due ones; each gets less likely once asked this session
	function drawNext() {
		const times = id => X.asked[id] || 0;
		// each time it's asked it gets less likely: slightly if you've missed it this session, half as likely if not
		const again = id => Math.pow(X.stats.missed.has(id) ? 0.8 : 0.5, times(id));
		let open = X.pool.filter(id => times(id) < X.limit && !X.skipped.has(id));
		if (!open.length) return null;   // everything left was skipped
		// a small pool that barely covers the session: go round it evenly while there are more questions left than items
		// (otherwise the session could end on the same question back to back)
		const spare = open.reduce((n, id) => n + X.limit - times(id), 0) - X.drawLeft;
		if (spare < 4 * X.limit && X.drawLeft > open.length) { const least = Math.min(...open.map(times)); open = open.filter(id => times(id) === least); }
		let ids = [];
		for (let gap = 3; gap >= 0 && !ids.length; gap--) { const recent = gap ? X.recent.slice(-gap) : []; ids = open.filter(id => !recent.includes(id)); }
		let id, why = '';
		if (isSmart(X.type)) {
			const info = smartWeights(X.pool, readProg(), Date.now(), X.deep);
			X.startWeight = X.startWeight || Object.fromEntries(X.pool.map(i => [i, info[i].weight]));
			// never above where it started this session, so a miss can't make it more likely than before it was asked
			id = weightedPick(ids, i => (times(i) ? Math.min(info[i].weight, X.startWeight[i]) : info[i].weight) * again(i)); why = info[id].why;
		} else id = weightedPick(ids, i => (st.items[i].due <= today() ? 3 : 1) * again(i));
		X.recent.push(id); X.asked[id] = (X.asked[id] || 0) + 1;
		const style = X.styles ? X.styles[X.drawn] : 'type';
		X.drawn++; X.drawLeft--;
		return { id, kind: 'review', style, why };
	}
	function nextPhase() {
		const order = PHASES[X.type];
		const i = X.phase ? order.indexOf(X.phase) + 1 : 0;
		for (let k = i; k < order.length; k++) {
			const q = buildQueue(order[k]);
			if (q.length) { X.phase = order[k]; X.queue = q; return nextStep(); }
		}
		finish();
	}
	function nextStep() {
		if (!X.queue.length && X.phase === 'review' && X.drawLeft > 0) { const q = drawNext(); if (q) X.queue.push(q); else { X.total -= X.drawLeft; X.drawLeft = 0; } }
		if (!X.queue.length) return nextPhase();
		X.cur = X.queue.shift(); X.answered = false;
		pickWay(X.cur);
		const { id, kind, style, rev } = X.cur;
		if (kind === 'follow') {   // bonus question after a right answer; skipped if its checkbox was turned off
			const step = followsFor(id).find(s => s.key === X.cur.key);
			if (!step) return nextStep();
			X.cur.step = step;
		}
		$('.ql-phase').textContent = (X.deep ? DEEP.short + ' · ' : '') + (isSmart(X.type) || X.fixed ? TYPE_LABEL[X.type] : PHASE_LABEL[X.phase]);
		$('.ql-count').textContent = kind === 'offer' ? '' : `${X.queue.filter(x => x.kind !== 'follow').length + (kind === 'follow' ? 0 : 1) + (X.phase === 'review' ? X.drawLeft : 0)} left${isSmart(X.type) || X.phase === 'review' ? '' : ' in this step'}`;
		$('.ql-steps').textContent = TYPE_LABEL[X.type];
		$('.ql-bar').style.width = Math.min(100, 100 * X.done / Math.max(1, X.total)) + '%';
		const fb = $('.ql-feedback'); fb.className = 'feedback ql-feedback'; fb.innerHTML = '';
		$('.ql-next').hidden = true;
		const card = $('.ql-card');

		if (kind === 'story') {
			card.innerHTML = A.story.html(id);
			const nb = $('.ql-next'); nb.hidden = false; nb.innerHTML = 'On to the awards &rarr;';
			X.answered = true;
			$('.ql-keys').textContent = 'Read it through, then press Enter.';
			setTimeout(() => { nb.focus({ preventScroll: true }); toTop('.ql-session'); }, 0);   // long card: start reading at the top
			A.story.render(id);
			return;
		}
		if (kind === 'study') {
			card.innerHTML = `<div class="ql-new-badge">New</div>${A.studyHTML(id)}`;
			const nb = $('.ql-next'); nb.hidden = false; nb.innerHTML = 'Got it &rarr;';
			X.answered = true;
			$('.ql-keys').textContent = 'Take a good look, then press Enter.';
			setTimeout(() => nb.focus(), 0);
			A.renderItem(id, true);
			return;
		}
		if (kind === 'offer') {
			const n = X.newIds.length;
			card.innerHTML = `<div class="ql-offer">
				<div class="ql-offer-title">You've learned ${n} new one${n === 1 ? '' : 's'} with multiple choice.</div>
				<p>Want to try typing ${n === 1 ? 'it' : 'them'} too? A new one you type right the first time starts at <b>level 2</b> instead of level 1.</p>
				<div class="mode-actions"><button class="btn-primary ql-offer-yes">Type them &rarr;</button><button class="btn-secondary ql-offer-no">Finish</button></div></div>`;
			card.querySelector('.ql-offer-yes').addEventListener('click', () => { X.wantTyping = true; X.total += X.newIds.length; nextStep(); });
			card.querySelector('.ql-offer-no').addEventListener('click', () => nextStep());
			$('.ql-keys').textContent = '';
			setTimeout(() => card.querySelector('.ql-offer-yes').focus(), 0);
			A.renderHome(levelOf, new Set(), { LEVEL_COLORS, UP_NEXT_COLOR, MAX });
			return;
		}
		const tag = kind === 'follow' ? `<div class="ql-new-badge follow">Bonus · ${esc(X.cur.step.label)}</div>`
			: kind === 'placement' ? '<div class="ql-new-badge known">You know this one? Quick check</div>'
			: kind === 'fix' ? '<div class="ql-new-badge fix">Missed earlier — try again</div>'
			: kind === 'practice' ? '<div class="ql-new-badge fix">Mistakes practice · doesn\'t count</div>'
			: kind === 'review' ? `<div class="ql-new-badge lvl" style="background:${LEVEL_COLORS[levelOf(id)]}">${lvlLabel(levelOf(id))}${X.dueAtStart.has(id) ? '' : ' · extra practice'}${X.cur.why ? ` · ${esc(X.cur.why)}` : ''}</div>`
			: (kind === 'mc' || kind === 'recall') && X.type === 'mixed' ? `<div class="ql-new-badge">New${kind === 'recall' ? ' · type it' : ''}</div>` : '';
		if (style === 'mc') {
			const opts = rev ? REV.mcOptions(id) : A.mcOptions(id);
			card.innerHTML = `${tag}<div class="prompt">${promptOf(X.cur)}</div><div class="mc-options">${opts.map((o, i) =>
				`<button class="mc-option" data-i="${i}"><span class="num">${i + 1}</span>${esc(o.label)}</button>`).join('')}</div>`;
			card.querySelectorAll('.mc-option').forEach(b => b.addEventListener('click', () => answerMC(opts, +b.dataset.i)));
			$('.ql-keys').textContent = 'Number keys to answer, Enter for next.';
		} else {
			card.innerHTML = `${tag}<div class="prompt">${kind === 'follow' ? X.cur.step.prompt : promptOf(X.cur)}</div>
				<div class="input-row"><input type="text" class="ql-input" placeholder="${esc(kind === 'follow' ? X.cur.step.placeholder : rev ? REV.placeholder : A.placeholder(id))}" autocomplete="off" spellcheck="false" /></div>
				<div class="mode-actions"><button class="btn-primary ql-guess">Guess</button><button class="btn-secondary ql-idk">I don't know</button>
				${kind === 'recall' && X.phase === 'recall' ? '<button class="btn-link ql-skip-typing">Skip the rest of the typing</button>' : ''}</div>`;
			const inp = card.querySelector('.ql-input');
			inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); answerTyped(false); } });
			card.querySelector('.ql-guess').addEventListener('click', () => answerTyped(false));
			card.querySelector('.ql-idk').addEventListener('click', () => answerTyped(true));
			const skip = card.querySelector('.ql-skip-typing');
			if (skip) skip.addEventListener('click', () => { X.queue = []; nextPhase(); });
			setTimeout(() => inp.focus(), 0);
			$('.ql-keys').textContent = 'Enter to guess, Enter again for next.';
		}
		drawItem(X.cur, kind === 'follow', hideNow());
	}
	function showFeedback(ok, note) {
		const { id } = X.cur;
		X.answered = true;
		const fb = $('.ql-feedback');
		fb.className = 'feedback ql-feedback ' + Typo.fb(ok);
		const ans = X.cur.kind === 'follow' ? `<span class="answer">${esc(X.cur.step.answer)}</span>`
			: X.cur.rev ? REV.answerHTML(id) : A.feedbackAnswer ? A.feedbackAnswer(id, hideNow()) : `<span class="answer">${esc(A.answerText(id))}</span>`;
		fb.innerHTML = (ok === 'near' ? `≈ Almost — it's ${ans}` : ok ? `✓ Correct — ${ans}` : `✗ It's ${ans}`)
			+ (note ? `<span class="note">${note}</span>` : '');
		const nb = $('.ql-next'); nb.hidden = false; nb.innerHTML = 'Next &rarr;';
		setTimeout(() => nb.focus(), 0);
		const pr = $('.ql-card .prompt'); if (pr && X.cur.kind !== 'follow') pr.innerHTML = promptOf(X.cur, true);
		drawItem(X.cur, true, hideNow());
	}

	// one place that applies a right/wrong answer to the item's level
	function grade(ok, missNote) {
		const { id, kind, style } = X.cur;
		const t = today();
		if (ok === 'near') return gradeNear(id, kind, missNote);
		if (kind === 'follow') {   // bonus: doesn't change the level, but Smart type review in this section remembers it
			const f = X.stats.follow[X.cur.key] || (X.stats.follow[X.cur.key] = { label: X.cur.step.label, right: 0, n: 0 });
			f.n++; if (ok) f.right++;
			const h = st.hist[id] || (st.hist[id] = {}); h.f = ((h.f || '') + (ok ? '1' : '0')).slice(-12);
			X.done++;
			save();
			return showFeedback(ok, missNote || (ok ? 'Bonus point!' : ''));
		}
		if (kind === 'practice') {
			if (!(id in X.firstTry)) { X.firstTry[id] = ok; if (ok) X.stats.reviewRight++; else { X.stats.missed.add(id); X.stats.missStyle[id] = style; X.stats.missRev[id] = X.cur.rev; } }
			if (ok) X.done++; else { X.queue.push(X.cur); X.total++; }
			return showFeedback(ok, missNote || (ok ? 'Got it.' : 'It will come up again.'));
		}
		A.record(id, style === 'type' ? 'test' : 'learn', ok);
		if (!ok && !X.stats.missStyle[id]) { X.stats.missStyle[id] = style; X.stats.missRev[id] = X.cur.rev; }
		let note = missNote || '';
		const add = s => { note += (note ? ' ' : '') + s; };
		if (ok) X.done++;
		if (kind === 'review') {
			const it = st.items[id];
			X.stats.reviewed++; logDay('reviewed');
			if (ok) {
				X.stats.reviewRight++; logDay('reviewRight');
				if (X.dueAtStart.delete(id)) {   // moves up once per session; asked again it's extra practice
					it.box = Math.min(MAX, it.box + 1); it.due = t + INTERVAL[it.box]; X.stats.promoted.push(id);
					add(`Up to ${lvlName(it.box)} — next review in ${days(INTERVAL[it.box])}.`);
				} else {
					X.stats.practiced.push(id);
					add(`Extra practice — stays at ${lvlName(it.box)} (due in ${days(Math.max(0, it.due - t))}).`);
				}
			} else {
				it.box = 1; it.due = t + 1; X.dueAtStart.delete(id); X.stats.missed.add(id);
				if (isSmart(X.type)) add('Back to level 1 — it\'s now more likely to come up again.');
				else if (X.fixed) add('Back to level 1.');
				else {
					if (!X.fix.some(f => f.id === id)) { X.fix.push({ id, style: X.cur.style, rev: X.cur.rev }); X.total++; }
					add('Back to level 1 — you\'ll try it again before the end.');
				}
			}
			it.last = Date.now();
		} else if (kind === 'placement') {
			if (ok) {
				const box = style === 'type' ? 3 : 2;
				st.items[id] = { box, due: t + INTERVAL[box], intro: t, last: Date.now() };
				logDay('learned'); X.stats.learned.push(id);
				add(`Nice — straight to level ${box} (back in ${days(INTERVAL[box])}).`);
			} else {
				X.done++;
				X.stats.missed.add(id);
				if (X.phase === 'mixed') {
					// learn it properly right here: study card, then multiple choice (and typing) later in the queue
					X.newIds.push(id);
					X.queue.unshift({ id, kind: 'study' });
					X.queue.splice(rnd(2, Math.max(2, X.queue.length)), 0, { id, kind: 'mc', style: 'mc' });
					if (st.settings.typing) X.queue.push({ id, kind: 'recall', style: 'type' });
					X.total += 2 + (st.settings.typing ? 1 : 0);
					add('Let\'s learn it properly — it\'s up next.');
				} else { X.newIds.push(id); X.total += 2; add('We\'ll learn it properly in a moment.'); }
			}
		} else if (kind === 'mc') {
			if (ok) {
				if (!st.items[id]) { st.items[id] = { box: 1, due: t + 1, intro: t, last: Date.now() }; logDay('learned'); X.stats.learned.push(id); }
				add(X.stats.missed.has(id) ? 'Got it. It comes back tomorrow.' : 'Learned! It comes back tomorrow.');
			} else {
				X.stats.missed.add(id); X.total++;
				if (X.phase === 'mixed') {
					// retry it later, but always before its own typing card
					const r = X.queue.findIndex(x => x.id === id && x.kind === 'recall');
					const end = r < 0 ? X.queue.length : r;
					X.queue.splice(rnd(Math.min(1, end), end), 0, X.cur);
				} else X.queue.push(X.cur);
				add('It will come up again.');
			}
		} else if (kind === 'fix') {
			if (ok) add('Fixed. It comes back tomorrow.');
			else { X.queue.push(X.cur); X.total++; add('It will come up again.'); }
		} else if (kind === 'recall') {
			const first = !(id in X.firstTry);
			if (first) X.firstTry[id] = ok;
			if (ok && first && st.items[id] && st.items[id].box < 2) {
				st.items[id].box = 2; st.items[id].due = t + INTERVAL[2]; X.stats.typed.push(id);
				add(`Typed it! Starts at level 2 — back in ${days(INTERVAL[2])}.`);
			} else if (ok) add('Got it.');
			else {
				X.total++;
				if (X.phase === 'mixed') X.queue.splice(rnd(1, Math.max(1, X.queue.length)), 0, X.cur); else X.queue.push(X.cur);
				add(X.phase === 'recall' ? 'It will come up again (or skip the rest of the typing).' : 'It will come up again.');
			}
		}
		if (ok && (kind === 'review' || kind === 'fix')) askFollows(id, add);
		save();
		showFeedback(ok, note);
	}
	// one letter off: neither right nor wrong. Nothing is recorded, the level stays, and the session moves on
	function gradeNear(id, kind, note) {
		const t = today(), add = s => { note += ' ' + s; };
		X.done++;
		if (kind !== 'follow' && !(id in X.firstTry)) X.stats.near.add(id);
		if (kind === 'placement') {   // a new one can't stay unlearned: it starts at the first level
			st.items[id] = { box: 1, due: t + 1, intro: t, last: Date.now() }; logDay('learned'); X.stats.learned.push(id);
			add('Starts at level 1, back tomorrow.');
		} else if (kind === 'review' || kind === 'recall' || kind === 'fix') add(`Stays at ${lvlName(levelOf(id))}.`);
		if (kind === 'review' || kind === 'fix') askFollows(id, add);
		save();
		showFeedback('near', note);
	}
	function askFollows(id, add) {
		if (!followsOn() || X.cur.rev) return;   // a reverse question has already given the rest away
		const steps = followsFor(id);
		X.queue.unshift(...steps.map(s => ({ id, kind: 'follow', key: s.key, style: 'type' })));
		X.total += steps.length;
		if (steps.length) add(`Now ${steps.map(s => s.label).join(', then ')}.`);
	}
	function answerMC(opts, i) {
		if (X.answered) return;
		const o = opts[i];
		$('.ql-card').querySelectorAll('.mc-option').forEach((b, k) => { b.disabled = true; if (opts[k].ok) b.classList.add('correct'); else if (k === i) b.classList.add('wrong'); });
		grade(o.ok, o.ok ? '' : (o.note || ''));
	}
	function answerTyped(giveUp) {
		if (X.answered) return;
		const card = $('.ql-card'), inp = card.querySelector('.ql-input');
		const val = inp.value.trim();
		if (!giveUp && !val) { inp.focus(); return; }
		const r = giveUp ? { ok: false } : X.cur.kind === 'follow' ? X.cur.step.check(val) : X.cur.rev ? REV.check(X.cur.id, val) : A.checkTyped(X.cur.id, val);
		inp.disabled = true; card.querySelectorAll('button:not(.ql-skip-typing)').forEach(b => { b.disabled = true; });
		inp.className = 'ql-input ' + Typo.fb(r.ok);
		grade(r.ok, r.ok === 'near' ? Typo.note(val) : !r.ok && !giveUp ? (r.note ? r.note : r.close ? `So close — check the spelling (“${esc(val)}”).` : `You typed “${esc(val)}”.`) : '');
	}
	$('.ql-next').addEventListener('click', () => { if (X && X.answered) nextStep(); });
	// Skip: the question goes away as if it was never asked. A review draws another one in its place
	function skipCur() {
		if (!X || X.answered || !X.cur) return;
		const { id, kind } = X.cur;
		if (kind === 'review' && !X.fixed) { X.asked[id]--; X.recent.pop(); X.drawn--; X.drawLeft++; X.skipped.add(id); }
		else {
			X.total--;
			if (kind === 'mc') {   // a new one you skip stays new, and isn't asked for typing either
				X.newIds = X.newIds.filter(i => i !== id);
				const n = X.queue.length; X.queue = X.queue.filter(q => !(q.id === id && q.kind === 'recall')); X.total -= n - X.queue.length;
			}
			if (kind === 'practice' && !(id in X.firstTry)) X.list = X.list.filter(m => m.id !== id);
		}
		nextStep();
	}
	window.addSkip($('.ql-next'), skipCur, () => !!(X && X.cur && !X.answered && X.cur.kind !== 'offer' && X.cur.kind !== 'study' && X.cur.kind !== 'story'));
	document.addEventListener('keydown', e => {
		if (!X || $('.ql-session').hidden || A.root.hidden || !$('.ql-exit-box').hidden) return;
		if (e.key === 'Enter' && X.answered && !e.repeat && document.activeElement !== $('.ql-next')) { e.preventDefault(); nextStep(); return; }
		if (X.cur && X.cur.style === 'mc' && !X.answered && /^[1-9]$/.test(e.key)) {
			const b = $('.ql-card').querySelectorAll('.mc-option')[+e.key - 1]; if (b) b.click();
		}
	});

	// ---------- ending ----------
	let lastType = 'new', lastDeep = false;
	function discard() {
		if (snapshot) { const tg = st.settings.toggles, dt = st.settings.daily.toggles; st = JSON.parse(snapshot.st); st.settings.toggles = tg; st.settings.daily.toggles = dt; save(); A.setProgress(snapshot.progress); }
		snapshot = null; X = null; renderHome();
	}
	$('.ql-exit').addEventListener('click', () => { $('.ql-exit-box').hidden = false; });
	$('.ql-exit-cancel').addEventListener('click', () => { $('.ql-exit-box').hidden = true; });
	$('.ql-exit-save').addEventListener('click', () => { snapshot = null; X = null; renderHome(); });
	$('.ql-exit-discard').addEventListener('click', discard);
	$('.ql-done-discard').addEventListener('click', async () => {
		if (await askUser('Undo everything from this session? Levels, streak and My Progress stats go back to how they were before it.')) discard();
	});

	let lastMistakes = [];
	function finish() {
		const s = X.stats;
		screen('done'); toTop('.ql-done');
		// missed ones (in a review, or still missed first try in a practice) can be practised again without counting
		const canPractice = X.practice || isReviewType(X.type);
		lastMistakes = canPractice ? [...s.missed].filter(id => s.missStyle[id]).map(id => ({ id, style: s.missStyle[id], rev: s.missRev[id] })) : [];
		const mb = $('.ql-done-mistakes');
		mb.hidden = !lastMistakes.length;
		mb.innerHTML = `${X.practice ? 'Practice the ones I still missed' : 'Play just my mistakes'} (${lastMistakes.length})<span class="seg-note">doesn't count</span>`;
		$('.ql-done-discard').hidden = !!X.practice;
		if (X.practice) {
			const n = X.list.length - s.near.size;
			$('.ql-done-score').innerHTML = `${s.reviewRight} / ${n}<small>right first try · practice only, nothing saved to your stats</small>`;
			$('.ql-done-list').innerHTML = X.list.map(m => `<li class="${s.missed.has(m.id) ? 'wrong' : s.near.has(m.id) ? 'near' : 'right'}"><span>${esc(A.title(m.id))}</span><span class="res">${esc(A.answerText(m.id))}</span></li>`).join('');
			$('.ql-done-again').hidden = true;
			X = null;
			A.renderHome(levelOf, new Set(nextNew()), { LEVEL_COLORS, UP_NEXT_COLOR, MAX });
			A.setTabsVisible(false);
			return;
		}
		lastType = X.type; lastDeep = X.deep;
		const bits = [];
		if (s.reviewed) bits.push(`${s.reviewRight} / ${s.reviewed} reviews right`);
		if (s.near.size) bits.push(`${s.near.size} typo${s.near.size > 1 ? 's' : ''} not counted`);
		if (s.typed.length) bits.push(`${s.typed.length} typed`);
		Object.values(s.follow).forEach(f => bits.push(`${f.label}: ${f.right} / ${f.n}`));
		bits.push(`${streak()} day streak 🔥`);
		$('.ql-done-score').innerHTML = (isReviewType(X.type) ? `${s.reviewRight} / ${s.reviewed}` : `${s.learned.length} new`) + `<small>${bits.join(' · ')}</small>`;
		const li = (id, cls, extra) => `<li class="${cls}"><span>${esc(A.title(id))}</span><span class="res">${esc(A.answerText(id))}${extra ? ` <span class="muted">${extra}</span>` : ''}</span></li>`;
		let html = '';
		if (s.learned.length) html += '<li class="section">Learned</li>' + s.learned.map(id => li(id, 'right', `L${levelOf(id)}`)).join('');
		if (s.promoted.length) html += '<li class="section">Moved up</li>' + [...new Set(s.promoted)].map(id => li(id, 'right', levelOf(id) >= MAX ? 'Mastered' : `L${levelOf(id)}`)).join('');
		const practiced = [...new Set(s.practiced)].filter(id => !s.promoted.includes(id) && !s.missed.has(id));
		if (practiced.length) html += '<li class="section">Extra practice (level kept)</li>' + practiced.map(id => li(id, 'right', `L${levelOf(id)}`)).join('');
		const near = [...s.near].filter(id => !s.missed.has(id) && !s.learned.includes(id) && !s.promoted.includes(id) && !practiced.includes(id));
		if (near.length) html += '<li class="section">One-letter typos (level kept)</li>' + near.map(id => li(id, 'near', `L${levelOf(id)}`)).join('');
		const missed = [...s.missed];
		if (missed.length) html += '<li class="section">Tricky ones (back tomorrow)</li>' + missed.map(id => li(id, 'wrong', '')).join('');
		$('.ql-done-list').innerHTML = html;
		const again = $('.ql-done-again');
		const c = counts();
		if (isDaily(lastType)) { again.textContent = lastType === 'dlearn' ? 'Test these (typed)' : `${TYPE_LABEL[lastType]} again`; again.hidden = !introOn(st.settings.daily.days).length; }
		else again.textContent = `Another ${lastDeep ? DEEP.short.toLowerCase() + ' ' : ''}${TYPE_LABEL[lastType].toLowerCase()} session`;
		if (!isDaily(lastType)) again.hidden = lastDeep ? !deepPool().length : lastType === 'new' ? !c.nNew : lastType === 'mixed' ? !c.nStarted : lastType === 'review' ? !reviewable(st.settings.reviewLevel).length : !reviewable(0).length;
		X = null;
		A.renderHome(levelOf, new Set(nextNew()), { LEVEL_COLORS, UP_NEXT_COLOR, MAX });
		A.setTabsVisible(false);
	}
	$('.ql-done-again').addEventListener('click', () => startSession(lastType === 'dlearn' ? 'dtest' : lastType, lastDeep));
	$('.ql-done-mistakes').addEventListener('click', () => { if (lastMistakes.length) startPractice(lastMistakes); });
	$('.ql-done-home').addEventListener('click', () => { snapshot = null; renderHome(); });
	$('.ql-go-new').addEventListener('click', () => startSession('new'));
	$('.ql-go-mixed').addEventListener('click', () => startSession('mixed'));
	$('.ql-go-review').addEventListener('click', () => startSession('review'));
	$('.ql-go-type').addEventListener('click', () => startSession('typereview'));
	$('.ql-go-smart').addEventListener('click', () => startSession('smart'));
	$('.ql-go-smartmix').addEventListener('click', () => startSession('smartmix'));
	if (HARD) $('.ql-go-hard').addEventListener('click', () => startSession('hard'));
	A.root.querySelectorAll('.ql-go-deep').forEach(b => b.addEventListener('click', () => startSession(b.dataset.type, true)));

	return {
		open(which) {
			if (!X && $('.ql-done').hidden) page = which === 'daily' && DAILY ? 'daily' : 'ql';
			if (X) { screen('session'); A.setTabsVisible(false); redrawCur(); }
			else if (!$('.ql-done').hidden) { A.setTabsVisible(false); A.renderHome(levelOf, new Set(nextNew()), { LEVEL_COLORS, UP_NEXT_COLOR, MAX }); }
			else renderHome();
		},
		inSession: () => !!X,
		levelOf, LEVEL_COLORS, UP_NEXT_COLOR
	};
};
