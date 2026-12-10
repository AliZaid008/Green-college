/* "Made by Ali Hamandi" badge: a small round button that links back to the portfolio */
(function () {
  if (window.__madeBy) return;
  var me = document.currentScript, side = (me && me.getAttribute('data-side')) || 'left', lift = (me && me.getAttribute('data-bottom')) || '16';
  window.__madeBy = true;
  var css =
    '.mb-btn{position:fixed;left:16px;bottom:16px;z-index:2147483000;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;' +
    'background:rgba(16,15,14,.92);border:1px solid rgba(255,255,255,.16);box-shadow:0 6px 20px rgba(0,0,0,.35);color:#f4f2ec;text-decoration:none;' +
    'transition:transform .25s cubic-bezier(.16,1,.3,1),border-color .25s,box-shadow .25s}' +
    '.mb-btn svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}' +
    '.mb-btn:hover,.mb-btn:focus-visible{transform:scale(1.08);border-color:#ff5a1f;box-shadow:0 0 0 3px rgba(255,90,31,.22),0 6px 20px rgba(0,0,0,.4);outline:none}' +
    '.mb-btn span{position:absolute;left:calc(100% + 10px);top:50%;transform:translate(-6px,-50%);white-space:nowrap;padding:7px 12px;border-radius:99px;' +
    'background:rgba(16,15,14,.96);border:1px solid rgba(255,255,255,.14);font:500 13px/1 system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:.01em;' +
    'opacity:0;pointer-events:none;transition:opacity .2s,transform .25s cubic-bezier(.16,1,.3,1)}' +
    '.mb-btn:hover span,.mb-btn:focus-visible span{opacity:1;transform:translate(0,-50%)}' +
    '@media(max-width:600px){.mb-btn{left:12px;bottom:12px;width:36px;height:36px}.mb-btn span{display:none}}' +
    '@media print{.mb-btn{display:none}}';
  if (side === 'right') css += '.mb-btn{left:auto;right:16px}.mb-btn span{left:auto;right:calc(100% + 10px);transform:translate(6px,-50%)}';
  css += '.mb-btn{bottom:' + lift + 'px}@media(max-width:600px){.mb-btn{bottom:' + (lift === '16' ? '12' : lift) + 'px}}';
  var st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);
  var a = document.createElement('a');
  a.className = 'mb-btn';
  a.href = 'https://alizaid008.github.io/Ali_portfolio/';
  a.target = '_blank';
  a.rel = 'noopener';
  a.setAttribute('aria-label', 'Made by Ali Hamandi');
  a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg><span>Made by Ali Hamandi</span>';
  document.body.appendChild(a);
})();
