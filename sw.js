/* منظومة إدارة الجودة — العمل دون اتصال
   الملف ده مابيعتمدش على أي مسار ثابت: بياخد مساره من self.registration.scope،
   فبيشتغل من أي مجلد وعلى أي هوست. */
/* اسم الكاش مش مكتوب بإيد: بيتاخد من رقم البناء اللي في رابط العامل نفسه (sw.js?v=...).
   الاحتياطي تحت بيتحدّث بسكربت البناء، والبناء بيفشل لو رجع اسم كاش مكتوب بإيد. */
const FALLBACK = '2026-12-10-115';
const V = (function () { try { return new URL(self.location.href).searchParams.get('v') || ''; } catch (e) { return ''; } })();
const CACHE = 'qms-' + (V || FALLBACK);
const BASE = new URL('./', self.registration.scope).href;

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all([BASE, BASE + 'index.html', BASE + 'manifest.json', BASE + 'qms-sync.js',
            BASE + 'insp-engine.js', BASE + 'insp-print.js', BASE + 'insp-screen.js',
            BASE + 'insp-screen.css', BASE + 'insp-catalog.js', BASE + 'insp-editor.js',
            BASE + 'insp-adapter-qms.js', BASE + 'icon-192.png', BASE + 'icon-512.png', BASE + 'icon-512-maskable.png']
          .map((u) => c.add(u).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* الشبكة الأول، ولو النت قطع نرجع من الكاش أو من صفحة التطبيق */
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => { try { c.put(req, copy); } catch (_) {} });
        return res;
      })
      .catch(() => caches.match(req)
        .then((r) => r || caches.match(BASE + 'index.html'))
        .then((r) => r || caches.match(BASE)))
  );
});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'منظومة إدارة الجودة', {
    body: d.body || 'فيه مستند مستحق أو سجل محتاج مراجعة.',
    dir: 'rtl',
    lang: 'ar',
    tag: d.tag || 'qms',
    data: { url: d.url || BASE }
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || BASE;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) { if (c.url.indexOf(BASE) === 0 && 'focus' in c) return c.focus(); }
      if (self.clients.openWindow) return self.clients.openWindow(target);
    })
  );
});
