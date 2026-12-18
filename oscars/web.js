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
