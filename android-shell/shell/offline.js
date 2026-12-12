/* Shown when the app fell back to the copy bundled inside the APK. */
(function () {
  if (window.__shellOfflineBar) return;
  window.__shellOfflineBar = 1;
  function paint() {
    if (document.getElementById('__shell_bar')) return;
    var d = document.createElement('div');
    d.id = '__shell_bar';
    d.dir = 'rtl';
    d.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483647;' +
      'background:#0E4F3C;color:#fff;font:14px/1.7 system-ui,-apple-system,sans-serif;' +
      'padding:8px 12px;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.25)';
    d.appendChild(document.createTextNode('نسخة محفوظة — مش متصل بالنت. '));
    var b = document.createElement('button');
    b.textContent = 'حاول تاني';
    b.style.cssText = 'margin-inline-start:8px;background:#fff;color:#0E4F3C;border:0;' +
      'border-radius:6px;padding:4px 12px;font-weight:700;font-size:14px';
    b.onclick = function () { try { AndroidApp.goOnline(); } catch (e) {} };
    d.appendChild(b);
    (document.body || document.documentElement).appendChild(d);
    document.documentElement.style.paddingTop = (d.offsetHeight || 40) + 'px';
  }
  if (document.body) paint(); else document.addEventListener('DOMContentLoaded', paint);
})();
