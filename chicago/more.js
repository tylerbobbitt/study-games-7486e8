/* askUser(message) → Promise<boolean>: a yes/no question. Uses the browser's confirm() unless the page
   provides window.webConfirm (the online version, where confirm() is blocked). */
window.askUser = msg => (window.webConfirm ? window.webConfirm(msg) : Promise.resolve(window.confirm(msg)));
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
