/* A small round refresh button in the page header, next to the bell. */
(function () {
  if (document.getElementById('__shell_refresh')) return;
  var b = document.createElement('button');
  b.id = '__shell_refresh';
  b.type = 'button';
  b.setAttribute('aria-label', 'تحديث');
  b.className = 'iconbtn';
  b.style.cssText = 'width:34px;height:34px;min-width:34px;border-radius:50%;border:0;' +
    'background:rgba(255,255,255,.18);color:inherit;display:inline-flex;align-items:center;' +
    'justify-content:center;margin-inline-start:6px;padding:0;cursor:pointer;flex:0 0 auto';
  b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" ' +
    'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>';
  b.onclick = function () {
    b.disabled = true;
    try { location.reload(); } catch (e) { b.disabled = false; }
  };
  var host = document.querySelector('header.top') || document.querySelector('header');
  var bell = document.getElementById('hse-bell');
  if (host) {
    if (bell && bell.parentNode === host) bell.parentNode.insertBefore(b, bell);
    else host.appendChild(b);
  } else {
    b.style.cssText += ';position:fixed;top:8px;left:8px;z-index:2147483645';
    (document.body || document.documentElement).appendChild(b);
  }
})();
