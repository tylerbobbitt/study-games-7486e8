/* askUser(message) → Promise<boolean>: a yes/no question. Uses the browser's confirm() unless the page
   provides window.webConfirm (the online version, where confirm() is blocked). */
window.askUser = msg => (window.webConfirm ? window.webConfirm(msg) : Promise.resolve(window.confirm(msg)));
/* addSkip(nextButton, skip, can): a Skip button beside a game's Next button, there while a question is waiting for an
   answer (Next hidden). Skipping drops the question as if it was never asked: no score, no stats. */
window.addSkip = (next, skip, can) => {
	if (!next) return;
	const b = document.createElement('button');
	b.type = 'button'; b.className = 'btn-secondary skip-btn'; b.textContent = 'Skip'; b.title = "Drop this question. It doesn't count.";
	next.after(b);
	const sync = () => { b.hidden = !next.hidden || !!(can && !can()); };
	b.addEventListener('click', () => { if (!b.hidden) { skip(); sync(); } });
	new MutationObserver(sync).observe(next, { attributes: true, attributeFilter: ['hidden'] });
	sync();
};
/* Round: rounds longer than what was picked. fill: n questions from ids, going round them evenly (nothing repeats until
   everything has come up). spread: shuffles a list with repeats so the same one is never close together if it can be helped.
   merge: one line per item for a results list (a miss beats a typo beats a right answer), with how often it was asked. */
window.Round = (() => {
	const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
	const fill = (ids, n) => { const out = []; while (ids.length && out.length < n) out.push(...shuffle(ids).slice(0, n - out.length)); return out; };
	function attempt(list) {
		const left = new Map(), out = []; let worst = 9;
		list.forEach(id => left.set(id, (left.get(id) || 0) + 1));
		while (out.length < list.length) {
			let gap = 4, open = [];
			while (!open.length && gap > 0) { gap--; const near = gap ? out.slice(-gap) : []; open = [...left.keys()].filter(id => !near.includes(id)); }
			worst = Math.min(worst, gap);
			let x = Math.random() * open.reduce((t, id) => t + left.get(id) ** 2, 0), id = open[open.length - 1];
			for (const o of open) { x -= left.get(o) ** 2; if (x <= 0) { id = o; break; } }
			out.push(id); if (left.get(id) > 1) left.set(id, left.get(id) - 1); else left.delete(id);
		}
		return { out, worst };
	}
	function spread(list) {
		if (new Set(list).size === list.length) return shuffle(list);
		let best = null;
		for (let i = 0; i < 25 && !(best && best.worst === 3); i++) { const a = attempt(list); if (!best || a.worst > best.worst) best = a; }
		return best.out;
	}
	// each item's copies in the given order, one pass after another
	const passes = (list, sort) => { const n = {}, by = []; list.forEach(id => { const k = n[id] = (n[id] || 0) + 1; (by[k - 1] = by[k - 1] || []).push(id); }); return by.flatMap(p => sort(p)); };
	const rank = r => (r.correct === true ? 2 : r.correct === 'near' ? 1 : 0);
	function merge(results) {
		const by = new Map();
		results.forEach(r => { const o = by.get(r.id); if (!o) by.set(r.id, { ...r, n: 1, right: r.correct === true ? 1 : 0 }); else { const n = o.n + 1, right = o.right + (r.correct === true ? 1 : 0); by.set(r.id, { ...(rank(r) < rank(o) ? r : o), n, right }); } });
		return [...by.values()];
	}
	const times = r => (r.n > 1 ? ` <span class="muted">${r.right} of ${r.n}</span>` : '');
	const limitText = (n, size) => { const k = Math.ceil(n / size); return k < 2 ? 'no repeats' : k === 2 ? 'each at most twice' : `each at most ${k} times`; };
	return { fill, spread, passes, merge, times, limitText };
})();
/* Collapsible "More options" sections (<details class="more">). The closed summary line shows the
   current choices inside it, so you can see the defaults without opening it.
   Inside a section: every .seg contributes its active button's label (or data-sum on the button);
   a checkbox with data-sum contributes that text when checked (data-sum-off when not). */
(function () {
	'use strict';
	const label = b => b.dataset.sum || (b.childNodes[0] ? b.childNodes[0].textContent.trim() : b.textContent.trim());
	function update() {
		document.querySelectorAll('details.more').forEach(d => {
			const parts = [];
			d.querySelectorAll('.more-body .seg, .more-body input[type=checkbox][data-sum], .more-body select[data-sum]').forEach(el => {
				if (el.closest('[hidden]')) return;
				if (el.classList.contains('seg')) { const a = el.querySelector('.seg-btn.active'); if (a) parts.push(label(a)); }
				else if (el.tagName === 'SELECT') parts.push(el.selectedOptions[0] ? el.selectedOptions[0].textContent : '');
				else if (el.checked) parts.push(el.dataset.sum);
				else if (el.dataset.sumOff) parts.push(el.dataset.sumOff);
			});
			const s = d.querySelector('.more-sum');
			if (s) s.textContent = parts.filter(Boolean).join(' · ');
		});
	}
	window.updateMoreSummaries = update;
	['click', 'change', 'input'].forEach(t => document.addEventListener(t, () => setTimeout(update, 0)));
	window.addEventListener('load', () => setTimeout(update, 0));
	// sections built later (Quick Learn) or re-rendered: watch for class changes on seg buttons
	new MutationObserver(() => { clearTimeout(update.t); update.t = setTimeout(update, 30); })
		.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden'] });
})();
