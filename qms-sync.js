/* ============================================================
   QMS live sync — ملف مستقل، يتحط زي ما هو
   الغرض: قايمة «السجلات المعبأة» وأي شاشة تانية تتحدث لوحدها
   على كل الأجهزة، من غير ما المستخدم يعمل refresh.

   الاستخدام: <script src="qms-sync.js"></script> قبل </body>
   (أو الصق محتواه جوه <script> مستقل بعد سكريبت التطبيق الأساسي).

   مش بيلمس أي حاجة في التطبيق: بيستخدم الدوال الموجودة عنده
   (sbSession / sbFetch / pullMerge / render / syncSnap / SB_URL / SB_KEY / CLOUD / SB_ON).
   ============================================================ */
(function () {
  'use strict';

  var POLL_MS = 20000;      /* سحب احتياطي كل 20 ثانية */
  var MIN_GAP = 5000;       /* مش أكتر من سحب كل 5 ثواني */
  var DEBOUNCE = 350;       /* تجميع أحداث الـ realtime المتتابعة */
  var DEBUG = false;

  var busy = false;
  var lastSig = '';
  var lastPullAt = 0;
  var rt = null, hb = null, rtOpen = false, refN = 0;
  var debTimer = null;
  var stats = { pulls: 0, changes: 0, events: 0, lastChangeAt: 0, lastError: '' };

  function log() {
    if (!DEBUG) return;
    try { console.log.apply(console, ['[qms-sync]'].concat([].slice.call(arguments))); } catch (e) {}
  }

  /* التطبيق جاهز؟ (مسجل دخول وشركة مفتوحة) */
  function appReady() {
    try {
      return typeof SB_ON !== 'undefined' && SB_ON &&
             typeof sbSession === 'function' && !!sbSession() &&
             typeof CLOUD !== 'undefined' && CLOUD && CLOUD.company && CLOUD.company.id;
    } catch (e) { return false; }
  }

  /* المستخدم بيكتب؟ ساعتها منعملش إعادة رسم عشان ما نضيّعش اللي كتبه */
  function typing() {
    try {
      var a = document.activeElement;
      if (!a) return false;
      var t = String(a.tagName || '').toLowerCase();
      if (t === 'input' || t === 'textarea' || t === 'select') return !!String(a.value || '').trim();
      return !!a.isContentEditable;
    } catch (e) { return false; }
  }

  /* شاشة تعبئة سجل مفتوحة؟ منعملهاش re-render برضه */
  function inEditScreen() {
    /* التطبيق ده بيدير الشاشات بدالة route() الداخلية مش بالـhash،
       فبنسألها الأول: شاشة تعبئة سجل أو شاشة تحليل = مفيش إعادة رسم */
    try {
      if (typeof route === 'function') {
        var r = route();
        if (r && (r.r === 'rec' || r.r === 'assist')) return true;
      }
    } catch (e) {}
    try {
      var h = String(location.hash || '');
      return h.indexOf('#rec?') === 0 || h.indexOf('edit') !== -1;
    } catch (e) { return false; }
  }

  function repaint() {
    try {
      if (typeof render !== 'function') return false;
      if (typing() || inEditScreen()) return false;
      render();
      return true;
    } catch (e) { return false; }
  }

  /* بعد أي سحب: نظبط خط الأساس عشان التطبيق ما يفتكرش إن البيانات الجاية تغييرات محلية محتاجة رفع */
  function resetBaseline() {
    try { if (typeof syncSnap === 'function') syncSnap(); } catch (e) {}
  }

  /* بصمة صغيرة من السيرفر: آخر updated_at — أرخص استعلام ممكن */
  function serverSig() {
    return sbFetch('/rest/v1/qms_records?company_id=eq.' + CLOUD.company.id +
                   '&select=updated_at&order=updated_at.desc&limit=1')
      .then(function (rows) {
        var r = rows && rows[0];
        return r ? String(r.updated_at) : 'empty';
      });
  }

  /* السحب الفعلي */
  function pull(force) {
    if (!appReady() || document.hidden || !navigator.onLine) return Promise.resolve(0);
    if (busy) return Promise.resolve(0);
    if (!force && Date.now() - lastPullAt < MIN_GAP) return Promise.resolve(0);
    busy = true;
    lastPullAt = Date.now();
    stats.pulls++;
    return Promise.resolve()
      .then(function () { return serverSig(); })
      .then(function (sig) {
        if (!force && sig === lastSig) return 0;
        lastSig = sig;
        return Promise.resolve(pullMerge()).then(function () {
          stats.changes++;
          stats.lastChangeAt = Date.now();
          resetBaseline();
          repaint();
          return 1;
        });
      })
      .catch(function (e) { stats.lastError = String(e && e.message || e); return 0; })
      .then(function (n) { busy = false; return n; });
  }

  function pullSoon() {
    clearTimeout(debTimer);
    debTimer = setTimeout(function () { pull(true); }, DEBOUNCE);
  }

  /* قناة realtime على جدول qms_records مقصورة على شركة المستخدم */
  function connect() {
    if (!appReady()) return;
    if (rt && rtOpen) return;
    var base = '';
    try { base = String(SB_URL || ''); } catch (e) { return; }
    if (!base) return;
    var url = base.replace('https://', 'wss://').replace('http://', 'ws://') +
              '/realtime/v1/websocket?apikey=' + encodeURIComponent(SB_KEY) + '&vsn=1.0.0';
    try {
      rt = new WebSocket(url);
    } catch (e) { stats.lastError = 'ws: ' + (e && e.message); return; }

    rt.onopen = function () {
      rtOpen = true;
      refN++;
      var ses = {};
      try { ses = sbSession() || {}; } catch (e) {}
      try {
        rt.send(JSON.stringify({
          topic: 'realtime:public:qms_records',
          event: 'phx_join',
          payload: {
            access_token: ses.access_token || '',
            config: { postgres_changes: [
              { event: '*', schema: 'public', table: 'qms_records', filter: 'company_id=eq.' + CLOUD.company.id }
            ] }
          },
          ref: String(refN)
        }));
      } catch (e) { stats.lastError = 'join: ' + (e && e.message); }
      clearInterval(hb);
      hb = setInterval(function () {
        try { rt.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++refN) })); } catch (e) {}
      }, 25000);
      log('realtime open');
      pull(true);                       /* مزامنة أولى عند الاتصال */
    };

    rt.onmessage = function (ev) {
      var m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.event === 'postgres_changes') { stats.events++; pullSoon(); return; }
      if (m.event === 'phx_reply' && m.payload && m.payload.status && m.payload.status !== 'ok') {
        stats.lastError = 'join status: ' + m.payload.status;
        log('join failed', m.payload);
      }
    };

    rt.onclose = function () {
      rtOpen = false;
      clearInterval(hb);
      setTimeout(function () { if (appReady()) connect(); }, 9000);
    };

    rt.onerror = function () { stats.lastError = 'ws error'; };
  }

  /* شبكة أمان: لو الإذن أو القناة مش متاحة، السحب الدوري لوحده كفاية */
  setInterval(function () { try { pull(false); } catch (e) {} }, POLL_MS);
  setInterval(function () { try { if (appReady() && !rtOpen) connect(); } catch (e) {} }, 15000);

  ['visibilitychange', 'focus', 'pageshow', 'online'].forEach(function (ev) {
    try {
      window.addEventListener(ev, function () {
        if (ev === 'visibilitychange' && document.hidden) return;
        pull(false);
        connect();
      });
    } catch (e) {}
  });

  /* أول ما المستخدم يسجل دخول أو يفتح شركة، نظبط البصمة عشان أول سحب يجيب كل حاجة */
  var watch = setInterval(function () {
    if (!appReady()) return;
    clearInterval(watch);
    pull(true);
    connect();
  }, 3000);

  /* للتشخيص من الكونسول */
  window.QMS_SYNC = {
    pull: pull,
    connect: connect,
    stats: stats,
    debug: function (on) { DEBUG = !!on; return DEBUG; }
  };
})();
