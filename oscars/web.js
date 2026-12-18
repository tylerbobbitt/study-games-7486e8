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

})();
