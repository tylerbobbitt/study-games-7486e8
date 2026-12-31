/* Online (phone) version of the trainers: window.webConfirm, an in-page yes/no dialog that looks
   right on a phone (used by askUser in more.js instead of the browser's confirm box). */
(function () {
	'use strict';
	// ---------- yes/no dialog ----------
	window.webConfirm = msg => new Promise(res => {
		const box = document.createElement('div');
		box.className = 'web-dialog';
		box.innerHTML = '<div class="web-dialog-card" role="dialog" aria-modal="true"><p></p><div class="web-dialog-actions">'
			+ '<button class="btn-secondary" data-v="0">Cancel</button><button class="btn-primary" data-v="1">OK</button></div></div>';
		box.querySelector('p').textContent = msg;
		const key = e => {
			if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(e.key === 'Enter'); }
		};
		const done = v => { window.removeEventListener('keydown', key, true); box.remove(); res(v); };
		box.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) done(b.dataset.v === '1'); else if (e.target === box) done(false); });
		window.addEventListener('keydown', key, true);
		document.body.appendChild(box);
		box.querySelector('[data-v="1"]').focus();
	});

	// ---------- no autocorrect in answer boxes ----------
	// iPhone "fixes" names (Kidman → Kidnap). Turn off autocorrect, auto-capitals and spell check on every text box,
	// including ones the games add later.
	const noFix = el => {
		if (!(el instanceof HTMLInputElement) || (el.type !== 'text' && el.type !== 'search') || el.dataset.noFix) return;
		el.dataset.noFix = '1';
		el.setAttribute('autocorrect', 'off'); el.setAttribute('autocapitalize', 'off');
		el.setAttribute('autocomplete', 'off'); el.spellcheck = false;
	};
	const noFixAll = root => { if (root.querySelectorAll) { noFix(root); root.querySelectorAll('input').forEach(noFix); } };
	const startNoFix = () => {
		noFixAll(document.body);
		new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(noFixAll))).observe(document.body, { childList: true, subtree: true });
	};
	if (document.body) startNoFix(); else document.addEventListener('DOMContentLoaded', startNoFix);

	// ---------- keep the keyboard up between typed questions ----------
	// A phone only opens its keyboard when a text box is focused during a tap or key press, and it closes it as soon
	// as the box is disabled (after you answer) or the page focuses the Next button. So while you're typing answers,
	// an invisible box holds the keyboard in between questions, and each new answer box takes the focus straight away.
	if (window.matchMedia('(pointer: coarse)').matches) {
		const keeper = document.createElement('input');
		keeper.type = 'text'; keeper.className = 'kb-keeper'; keeper.tabIndex = -1;
		keeper.setAttribute('aria-hidden', 'true'); keeper.setAttribute('autocomplete', 'off');
		keeper.setAttribute('autocorrect', 'off'); keeper.setAttribute('autocapitalize', 'off'); keeper.spellcheck = false;
		keeper.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;border:0;padding:0;font-size:16px;pointer-events:none;z-index:-1';
		const realFocus = HTMLElement.prototype.focus;
		const isAnswer = el => el instanceof HTMLInputElement && el !== keeper && el.type === 'text'
			&& !/search|filter/i.test(el.placeholder || '') && !el.closest('[class*="xfer"],[class*="sync"],.web-dialog');
		const shown = el => el.offsetParent !== null && el.getBoundingClientRect().height > 0;
		const answerBoxes = (openOnly) => [...document.querySelectorAll('input')].filter(el => isAnswer(el) && shown(el) && (!openOnly || (!el.disabled && !el.readOnly)));
		const kbUp = () => { const a = document.activeElement; return a === keeper || isAnswer(a); };
		const KEEP = /^\s*(next|check|guess|answer|submit|enter|ok|go|skip|continue|reveal|give up|show|hint|i don.?t know|don.?t know|see answer)/i;
		const keepBtn = el => { const b = el && el.closest && el.closest('button, [role="button"]'); return b && (KEEP.test(b.textContent) || /next|submit|idk|dont-know/i.test(b.id + ' ' + b.className)) ? b : null; };
		let typing = false, leaving = false, pendingBtn = null;
		const hold = () => {
			if (!keeper.isConnected) document.body.appendChild(keeper);
			keeper.value = '';
			if (document.activeElement !== keeper) realFocus.call(keeper, { preventScroll: true });
		};
		document.addEventListener('focusin', e => { if (isAnswer(e.target)) { typing = true; leaving = false; pendingBtn = null; } }, true);
		// the answer box is being disabled or replaced: hand the keyboard to the invisible box instead of letting it close
		document.addEventListener('focusout', e => {
			if (!typing || leaving || !isAnswer(e.target)) return;
			if (isAnswer(e.relatedTarget)) return;
			hold();
		}, true);
		// a tap on anything other than the answer box / Next-type buttons means you're done typing for now
		const down = e => {
			const t = e.target;
			if (t === keeper || isAnswer(t)) { leaving = false; return; }
			if (keepBtn(t)) { if (kbUp() && e.type === 'mousedown') e.preventDefault(); return; }   // keeps focus where it is
			leaving = true; typing = false; pendingBtn = null;
			if (document.activeElement === keeper) keeper.blur();
		};
		document.addEventListener('touchstart', down, { capture: true, passive: true });
		document.addEventListener('mousedown', down, true);
		// the page asks to focus its Next button: keep the keyboard, and let Return press that button
		HTMLElement.prototype.focus = function (opts) {
			if (this !== keeper && !isAnswer(this) && typing && kbUp() && keepBtn(this)) { pendingBtn = this; hold(); return; }
			return realFocus.call(this, opts);
		};
		window.addEventListener('keydown', e => {
			if (e.target !== keeper || e.key !== 'Enter' || e.defaultPrevented) return;
			e.preventDefault();
			if (pendingBtn && pendingBtn.isConnected && !pendingBtn.disabled) pendingBtn.click();
		});
		keeper.addEventListener('input', () => { keeper.value = ''; });
		// a tap or key press that puts a new answer box on screen (Start, Next…): focus it right then, so the keyboard opens
		let before = null;
		const snap = () => { before = new Set(answerBoxes(true)); };
		const after = () => {
			const prev = before; before = null;
			const fresh = answerBoxes(true).find(el => !prev || !prev.has(el));
			const target = fresh || (document.activeElement === keeper ? answerBoxes(true)[0] : null);
			if (target && document.activeElement !== target) { typing = true; leaving = false; realFocus.call(target, { preventScroll: true }); }
			setTimeout(() => {   // nothing left to type into (end of a round): let the keyboard go
				if (document.activeElement === keeper && !answerBoxes(false).length) { keeper.blur(); typing = false; }
			}, 450);
		};
		window.addEventListener('click', snap, true);
		window.addEventListener('click', after);
		window.addEventListener('keydown', e => { if (e.key === 'Enter') snap(); }, true);
		window.addEventListener('keydown', e => { if (e.key === 'Enter') after(); });
	}

	// ---------- phone keyboard ----------
	// When the on-screen keyboard opens, the browser normally slides the whole page up to show the text box,
	// pushing the map / photos off the top. Instead, pin the app to the part of the screen that's still visible,
	// split it between the picture and the questions, and hide the title and tabs while typing.
	const vv = window.visualViewport;
	if (vv) {
		const root = document.documentElement;
		let raf = 0, last = '';
		const fit = () => {
			raf = 0;
			const phone = window.matchMedia('(max-width: 900px)').matches;
			const kb = phone && window.innerHeight - vv.height > 120;
			root.style.setProperty('--vvh', vv.height + 'px');
			root.style.setProperty('--vvt', vv.offsetTop + 'px');
			root.classList.toggle('kb-open', kb);
			const sig = Math.round(vv.height) + '/' + kb;
			if (sig !== last) { last = sig; window.dispatchEvent(new Event('resize')); }
			if (kb) {
				const el = document.activeElement;
				if (el && el.scrollIntoView && /INPUT|TEXTAREA/.test(el.tagName)) el.scrollIntoView({ block: 'nearest' });
			}
		};
		const later = () => { if (!raf) raf = requestAnimationFrame(fit); };
		vv.addEventListener('resize', later);
		vv.addEventListener('scroll', later);
		window.addEventListener('orientationchange', later);
		// iOS still nudges the page itself; keep it at the top (the app box follows the visible area instead)
		window.addEventListener('scroll', () => { if (root.classList.contains('kb-open') && window.scrollY) window.scrollTo(0, 0); }, { passive: true });
		fit();
		window.__fitViewport = fit;
	}
})();
