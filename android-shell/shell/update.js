/* Ask the live site which build it serves; offer a refresh when it is newer. */
(function () {
  var BUNDLED = '__BUNDLED_BUILD__';
  if (window.__shellUpdateChecked) return;
  window.__shellUpdateChecked = 1;
  function show(build) {
    if (document.getElementById('__shell_upd')) return;
    var d = document.createElement('div');
    d.id = '__shell_upd';
    d.dir = 'rtl';
    d.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483647;' +
      'background:#7A4A00;color:#fff;font:14px/1.7 system-ui,-apple-system,sans-serif;' +
      'padding:8px 12px;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.25)';
    d.appendChild(document.createTextNode('فيه تحديث جديد (' + build + '). '));
    var b = document.createElement('button');
    b.textContent = 'اضغط للتحديث';
    b.style.cssText = 'margin-inline-start:8px;background:#fff;color:#7A4A00;border:0;' +
      'border-radius:6px;padding:4px 12px;font-weight:700;font-size:14px';
    b.onclick = function () {
      b.disabled = true;
      b.textContent = 'بيحدّث…';
      var done = function () { try { AndroidApp.applyUpdate(); } catch (e) {} };
      try {
        Promise.all([
          navigator.serviceWorker.getRegistrations().then(function (rs) {
            return Promise.all(rs.map(function (r) { return r.unregister(); }));
          }),
          caches.keys().then(function (ks) {
            return Promise.all(ks.map(function (k) { return caches.delete(k); }));
          })
        ]).then(done, done);
      } catch (e) { done(); }
    };
    d.appendChild(b);
    (document.body || document.documentElement).appendChild(d);
    document.documentElement.style.paddingTop = (d.offsetHeight || 40) + 'px';
  }
  fetch('/version.json?ts=' + Date.now(), { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) {
      var live = j && j.build ? String(j.build) : '';
      if (live && BUNDLED && live !== BUNDLED) show(live);
    })
    .catch(function () { /* offline: the offline bar covers that case */ });
})();
