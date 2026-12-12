/* Native update banner: the shell downloads the APK, this offers the install button. */
(function () {
  if (window.__shellInstaller) return;
  window.__shellInstaller = 1;

  function read() {
    try { return JSON.parse(HSEUpdate.state()); } catch (e) { return null; }
  }

  function show(s) {
    if (document.getElementById('__shell_install')) return;
    var d = document.createElement('div');
    d.id = '__shell_install';
    d.dir = 'rtl';
    d.style.cssText = 'position:fixed;bottom:0;left:0;right:0;z-index:2147483646;' +
      'background:#0B6B4F;color:#fff;font:14px/1.8 system-ui,-apple-system,sans-serif;' +
      'padding:10px 12px;text-align:center;box-shadow:0 -2px 8px rgba(0,0,0,.25)';
    var t = document.createElement('span');
    t.textContent = 'تحديث جاهز' + (s && s.versionName ? ' (' + s.versionName + ')' : '') + '. ';
    var b = document.createElement('button');
    b.textContent = 'تثبيت';
    b.style.cssText = 'margin-inline-start:8px;background:#fff;color:#0B6B4F;border:0;' +
      'border-radius:6px;padding:6px 18px;font-weight:700;font-size:15px';
    b.onclick = function () {
      b.disabled = true;
      b.textContent = 'بيفتح المثبّت…';
      var opened = false;
      try { opened = HSEUpdate.install(); } catch (e) {}
      if (!opened) {
        b.disabled = false;
        b.textContent = 'فتح الإعدادات';
        t.textContent = 'محتاج تسمح للتطبيق إنه يثبّت التحديث: ';
      }
    };
    d.appendChild(t);
    d.appendChild(b);
    (document.body || document.documentElement).appendChild(d);
    document.body.style.paddingBottom = (d.offsetHeight || 56) + 'px';
  }

  function refresh() {
    var s = read();
    var box = document.getElementById('__shell_install');
    if (s && s.state === 'ready') {
      show(s);
    } else if (box && s && s.state !== 'ready') {
      box.parentNode.removeChild(box);
    }
  }

  window.__shellUpdateReady = refresh;
  setTimeout(refresh, 1200);
})();
