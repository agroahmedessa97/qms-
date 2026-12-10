/* insp-adapter-qms.js — يحوّل بيانات أبلكيشن الجودة الحقيقية لمدخلات محرك الجاهزية.
   بيتحط بعد ملفات الأبلكيشن (عشان يشوف allRecs/allForms/docStatus/coCerts) وقبل insp-screen.js. */
(function (root) {
  'use strict';

  function safe(fn, dflt) { try { return fn(); } catch (e) { return dflt; } }

  /* سجلات النماذج.
     شكل السجل الحقيقي في qms_records (من collect() في الأبلكيشن):
     { id, form_id, code, title, rev, dept, no, date, by, values, rows, status, at, locked, sig, sigs }
     مفيش فيه حقل kind خالص، وكود النموذج في code، وتاريخ الفحص في date مش at.
     فبنتعرف على سجل النموذج من كوده لو موجود في كتالوج النماذج. */
  var __formIdx = null;
  function formsIndex() {
    if (__formIdx) return __formIdx;
    var forms = safe(function () { return root.allForms(); }, null);
    if (!forms || !forms.length) return null;
    var ix = {};
    forms.forEach(function (f) { if (f && f.code) ix[f.code] = f; });
    __formIdx = ix;
    return ix;
  }

  function formRecords() {
    var recs = safe(function () { return root.allRecs(); }, []) || [];
    var ix = formsIndex();
    var out = [];
    recs.forEach(function (r) {
      if (!r || r.deleted) return;
      var d = r.data || {};
      var code = r.code || r.rec_key || r.key || d.code || d.form || d.formCode;
      if (!code) return;
      if (ix && !ix[code]) return; /* مش سجل نموذج (زي سجل CAPA أو استيراد) */
      var status = r.status || d.status || '';
      out.push({
        id: r.id || code + '@' + (r.date || r.at || d.date || ''),
        kind: 'form',
        code: code,
        at: r.date || d.date || r.at || d.savedAt || null, /* تاريخ الفحص قبل تاريخ الحفظ */
        status: status || 'done',
        complete: !(d.incomplete === true || status === 'draft'),
        label: r.title || d.title || (ix && ix[code] && ix[code].title) || null,
        url: r.url || null,
        meta: { locked: !!r.locked, no: r.no || null, dept: r.dept || null }
      });
    });
    return out;
  }

  /* المستندات: نستخدم docStatus() الموجودة أصلاً في الأبلكيشن */
  function docRecords() {
    var st = safe(function () { return root.docStatus(); }, []) || [];
    return st.map(function (x) {
      var code = (x.type && x.type.code) || x.code;
      if (!code) return null;
      var state = x.missing ? 'missing' : (x.dueSoon ? 'expiring' : 'valid');
      return {
        id: 'doc:' + code, kind: 'doc', code: code,
        at: x.next || x.last || null,
        status: state, complete: state === 'valid',
        label: (x.type && x.type.name) || null,
        meta: { leftDays: x.leftDays, found: x.found }
      };
    }).filter(Boolean);
  }

  /* الشهادات (شهادات المنشأة نفسها: سلامة الغذاء، الأيزو...) */
  function certRecords() {
    var list = safe(function () { return root.coCerts(); }, []) || [];
    return list.map(function (c) {
      var code = c.k || c.code || c.type || c.name;
      if (!code) return null;
      if (c.state === 'target') {
        /* شهادة مستهدفة، مش محمولة — مش دليل على حاجة */
        return { id: 'cert:' + code, kind: 'cert', code: code, at: null, status: 'missing', complete: false, label: c.name || null };
      }
      var exp = c.exp || c.expiry || c.date || null;
      var left = exp ? Math.round((new Date(exp) - new Date()) / 86400000) : null;
      var state = left === null ? 'valid' : left < 0 ? 'expired' : left < 30 ? 'expiring' : 'valid';
      return { id: 'cert:' + code, kind: 'cert', code: code, at: exp, status: state, complete: state === 'valid', label: c.name || null, meta: { since: c.since || null, held: c.state === 'held' } };
    }).filter(Boolean);
  }

  function formsMeta() {
    var forms = safe(function () { return root.allForms(); }, []) || [];
    var freq = {}, titles = {};
    forms.forEach(function (f) {
      if (!f || !f.code) return;
      freq[f.code] = f.freqK || f.freq || 'event';
      titles[f.code] = f.title || f.name || '';
    });
    return { freq: freq, titles: titles };
  }

  /* الإثبات اليدوي وحالة «لا ينطبق» — محفوظة في localStorage أو insp_evidence */
  function manualMap() {
    var out = {};
    var raw = safe(function () { return root.localStorage.getItem((root.PFX || '') + 'insp:evidence'); }, null);
    try { out = JSON.parse(raw || '{}'); } catch (e) { out = {}; }
    return out;
  }

  function itemNotes() {
    var out = {};
    var raw = safe(function () { return root.localStorage.getItem((root.PFX || '') + 'insp:na'); }, null);
    try { out = JSON.parse(raw || '{}'); } catch (e) { out = {}; }
    return out;
  }

  /* إثباتات على الجهاز ده لسه ما وصلتش للسجل العام، وعادّي عليها أكتر من يوم.
     لازم تبان، مش تفضل مستنية في صمت. */
  function stalePending() {
    var n = 0, cut = Date.now() - 86400000;
    [manualMap(), itemNotes()].forEach(function (map) {
      Object.keys(map).forEach(function (k) {
        var v = map[k];
        if (!v || !v.pending) return;
        var t = v.at ? Date.parse(v.at) : 0;
        if (!t || t < cut) n++;
      });
    });
    return n;
  }

  function data() {
    var m = formsMeta();
    return {
      records: formRecords().concat(docRecords()).concat(certRecords()),
      formFreq: m.freq,
      formTitles: m.titles,
      manual: manualMap(),
      fails: failMap(),
      itemNotes: itemNotes(),
      stalePending: stalePending(),
      noLogo: !coLogo()
    };
  }

  /* الشركة: الأبلكيشن بيعرّف CLOUD كـ const في سكربت الصفحة، فمش موجودة على window.
     لازم نسأل عنها كاسم مباشر الأول، وبعدين نرجع لـ root.CLOUD (للاختبارات والبناء القديم). */
  function cloudCompany() {
    try {
      if (typeof CLOUD !== 'undefined' && CLOUD && CLOUD.company) return CLOUD.company;
    } catch (e) {}
    try { return (root.CLOUD && root.CLOUD.company) || null; } catch (e) { return null; }
  }

  function companyId() {
    var c = cloudCompany();
    return (c && c.id) || null;
  }

  /* صف واحد في insp_evidence. أي فشل بيخلي الصف «مستني» (pending) وبيتبعت تاني
     أول ما الشاشة تفتح تاني — عشان الإثبات ما يضيعش لو الشبكة قطعت. */
  function pushEvidenceRow(kind, key, data) {
    var co = companyId();
    if (!co || typeof root.sbFetch !== 'function') return Promise.resolve(false);
    var clean = {};
    for (var k in data) { if (k !== 'pending') clean[k] = data[k]; }
    return root.sbFetch('/rest/v1/insp_evidence?on_conflict=company_id,kind,rec_key', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: [{ company_id: co, kind: kind, rec_key: key, data: clean }]
    }).then(function () { return true; }).catch(function () { return false; });
  }

  /* بنرفع أي حاجة لسه مستنية، وبعدين بنسحب اللي على السيرفر وندمجه مع اللي على الجهاز.
     القاعدة: الأحدث يفوز، وأي صف مستني على الجهاز بيكسب لحد ما يتبعت. */
  function syncEvidence() {
    var co = companyId();
    if (!co || typeof root.sbFetch !== 'function') return Promise.resolve(false);
    var pending = [];
    ['manual', 'na'].forEach(function (kind) {
      var map = kind === 'manual' ? manualMap() : itemNotes();
      Object.keys(map).forEach(function (k) {
        var v = map[k];
        if (v && v.pending) pending.push({ kind: kind, key: k, data: v });
      });
    });
    var up = Promise.all(pending.map(function (p) {
      return pushEvidenceRow(p.kind, p.key, p.data).then(function (ok) {
        if (ok) {
          var map = p.kind === 'manual' ? manualMap() : itemNotes();
          delete map[p.key].pending;
          safe(function () {
            root.localStorage.setItem((root.PFX || '') + (p.kind === 'manual' ? 'insp:evidence' : 'insp:na'), JSON.stringify(map));
          });
        }
        return ok;
      });
    }));
    return up.then(function () {
      return root.sbFetch('/rest/v1/insp_evidence?select=kind,rec_key,data&company_id=eq.' + co + '&deleted=eq.false');
    }).then(function (rows) {
      var man = manualMap(), na = itemNotes(), changed = false;
      var seen = {};
      (rows || []).forEach(function (r) {
        var tgt = r.kind === 'manual' ? man : (r.kind === 'na' ? na : null);
        if (!tgt) return;
        seen[r.kind + '|' + r.rec_key] = 1;
        var cur = tgt[r.rec_key];
        var t1 = cur && cur.at ? Date.parse(cur.at) : 0;
        var t2 = r.data && r.data.at ? Date.parse(r.data.at) : 0;
        if (cur && cur.pending) return;           /* المستني على الجهاز بيكسب */
        if (!cur || t2 > t1) { tgt[r.rec_key] = r.data; changed = true; }
      });
      /* السيرفر هو الحقيقة: صف على الجهاز مش موجود على السيرفر (اتشال هناك)
         بيتشال من الجهاز. ده اللي بيمنع الأخضر الكداب يفضل على الشاشة. */
      [['manual', man], ['na', na]].forEach(function (pair) {
        Object.keys(pair[1]).forEach(function (k) {
          var v = pair[1][k];
          if (v && v.pending) return;             /* لسه ما وصلش، مش شغلتنا */
          if (!seen[pair[0] + '|' + k]) { delete pair[1][k]; changed = true; }
        });
      });
      safe(function () {
        root.localStorage.setItem((root.PFX || '') + 'insp:evidence', JSON.stringify(man));
        root.localStorage.setItem((root.PFX || '') + 'insp:na', JSON.stringify(na));
      });
      return changed;
    }).catch(function () { return false; });
  }

  /* مرفق الإثبات: البايتات بتروح الباكِت (qms-files) وصف الإثبات بياخد المسار بس.
     سياسة الرفع بتقرا تاني جزء في المسار وتطلب إنه يكون id لصف qms_records موجود،
     فبنضمن صف الإثبات الأول وبعدين بنرفع على company/<row-id>/<file>.
     السبب: localStorage بحجم 5 م.ب للأصل كله — أربع صور بتملاه، والصف بيضيع.
     اللي بيتحفظ على الجهاز هو {path, name, type, size} بس، مفيش بايتات. */
  function ensureEvidenceRecord(recKey) {
    var co = companyId();
    if (!co || typeof root.sbFetch !== 'function') return Promise.resolve(null);
    var k = String(recKey || 'evidence');
    return root.sbFetch('/rest/v1/qms_records?on_conflict=company_id,kind,rec_key&select=id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: [{ company_id: co, kind: 'insp_evidence', rec_key: k, data: { at: new Date().toISOString() }, deleted: false }]
    }).then(function (rows) {
      var r = rows && rows[0];
      return (r && r.id) || null;
    }).catch(function () { return null; });
  }

  function uploadEvidenceFile(file, recKey) {
    var co = companyId();
    var blob = (file && (file.blob || file)) || null;
    if (!blob || !co || typeof root.cloudPut !== 'function' || typeof root.cloudPath !== 'function') {
      return Promise.resolve(null);
    }
    return ensureEvidenceRecord(recKey).then(function (recId) {
      if (!recId) return null;
      var id = 'ev' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      var name = file.name || 'evidence.jpg';
      var path;
      try { path = root.cloudPath(recId, id, name); } catch (e) { return null; }
      return Promise.resolve(root.cloudPut(path, blob)).then(function (r) {
        if (!r || !r.ok) return null;
        return { path: path, name: name, type: file.type || blob.type || '', size: blob.size || 0, at: new Date().toISOString() };
      });
    }).catch(function () { return null; });
  }

  /* صورة الإثبات للطباعة: بنجهّزها data URL وقت الطباعة بس، عشان تطلع في الورقة
     حتى لو النت قطع بعد كده. مش بتتحفظ في أي مكان. */
  function signedDataUrl(path) {
    var s = (typeof root.cloudSign === 'function') ? root.cloudSign(path) : '';
    return Promise.resolve(s).then(function (u) {
      if (!u) return '';
      return fetch(u).then(function (r) { return r.ok ? r.blob() : null; }).then(function (b) {
        if (!b) return '';
        return new Promise(function (res) {
          var fr = new FileReader();
          fr.onload = function () { res(String(fr.result)); };
          fr.onerror = function () { res(''); };
          fr.readAsDataURL(b);
        });
      });
    }).catch(function () { return ''; });
  }

  function filesFor(checklistId) {
    var m = manualMap(), out = {}, jobs = [];
    Object.keys(m).forEach(function (k) {
      if (String(k).indexOf(String(checklistId) + ':') !== 0) return;
      var f = m[k] && m[k].file;
      if (f && f.path && !out.hasOwnProperty(f.path)) { out[f.path] = ''; jobs.push(f.path); }
    });
    if (!jobs.length) return Promise.resolve({});
    return Promise.all(jobs.map(function (p) {
      return signedDataUrl(p).then(function (u) { if (u) out[p] = u; });
    })).then(function () { return out; });
  }

  /* فتح مرفق الإثبات: بنوقّع رابط مؤقت (ساعة) ونفتحه */
  function openFile(path) {
    if (!path) return Promise.resolve('');
    var p = (typeof root.cloudSign === 'function') ? root.cloudSign(path) : Promise.resolve('');
    return Promise.resolve(p).then(function (u) {
      if (u && root.open) { try { root.open(u, '_blank'); } catch (e) {} }
      return u || '';
    }).catch(function () { return ''; });
  }

  /* فشل رفع المرفق: مش إثبات، فمش بيتحفظ في insp:evidence خالص.
     بيتسجل في مكانه عشان الشاشة تقول للمستخدم يحاول تاني، وبيتشال أول ما ينجح رفع. */
  function failKey() { return (root.PFX || '') + 'insp:fail'; }
  function failMap() {
    var o = {};
    try { o = JSON.parse(root.localStorage.getItem(failKey()) || '{}') || {}; } catch (e) { o = {}; }
    return o;
  }
  function noteFail(k) {
    var m = failMap();
    m[k] = { at: new Date().toISOString(), why: 'المرفق ما اترفعش' };
    safe(function () { root.localStorage.setItem(failKey(), JSON.stringify(m)); });
  }
  function clearFail(k) {
    var m = failMap();
    if (m[k]) { delete m[k]; safe(function () { root.localStorage.setItem(failKey(), JSON.stringify(m)); }); }
  }

  function clearPending(key, k) {
    var m = manualMap();
    if (m[k] && m[k].pending) { delete m[k].pending; safe(function () { root.localStorage.setItem(key, JSON.stringify(m)); }); }
  }

  function saveEvidence(p) {
    var key = (root.PFX || '') + 'insp:evidence';
    var all = manualMap();
    var k = p.checklistId + ':' + p.itemNo;
    if (!p.verified) {
      delete all[k];
      pushEvidenceRow('manual', k, { verified: false, at: new Date().toISOString() });
      safe(function () { root.localStorage.setItem(key, JSON.stringify(all)); });
      if (root.InspQms.onEvidence) root.InspQms.onEvidence(p);
      return Promise.resolve(null);
    }
    var prev = all[k];
    var row = { verified: true, by: p.by || '', kind: p.kind || '', note: p.note || '', at: new Date().toISOString(), pending: true };
    /* لو اتعدل الوصف من غير صورة جديدة، المرفق القديم بيفضل مكانه */
    if (!p.file && prev && prev.file && !prev.fileError) row.file = prev.file;
    all[k] = row;
    safe(function () { root.localStorage.setItem(key, JSON.stringify(all)); });
    /* البايتات بتروح الباكِت الأول، وبعدين الصف بيتحفظ بالمسار بس */
    var up = p.file ? uploadEvidenceFile(p.file, k) : Promise.resolve(null);
    return Promise.resolve(up).then(function (meta) {
      if (p.file && !(meta && meta.path)) {
        /* الرفع فشل: مفيش ورقة = مفيش إثبات. مش بنحفظ صف إثبات خالص
           (لا على السيرفر ولا على الجهاز)، وبنسجل الفشل في مكانه عشان
           الشاشة تقول للمستخدم يحاول تاني. البند بيفضل مفتوح ومش محتسب. */
        delete all[k];
        safe(function () { root.localStorage.setItem(key, JSON.stringify(all)); });
        noteFail(k);
        if (root.InspQms.onEvidence) root.InspQms.onEvidence(p);
        return null;
      }
      if (meta) row.file = meta;
      clearFail(k);
      var m = manualMap();
      m[k] = row;
      safe(function () { root.localStorage.setItem(key, JSON.stringify(m)); });
      return pushEvidenceRow('manual', k, row).then(function (ok) {
        if (ok) clearPending(key, k);
        notice = '';
        if (root.InspQms.onEvidence) root.InspQms.onEvidence(p);
        return row;
      });
    });
  }

  /* مستند واحد بيغطي بنود كتير: بيرفع مرة واحدة، وكل بند مغطى بياخد صف إثبات
     بيشاور على نفس المسار ونفس معرّف المستند، فالمفتش بيشوف نفس الورقة على البنود كلها. */
  function saveDocEvidence(p) {
    var key = (root.PFX || '') + 'insp:evidence';
    var nos = (p.itemNos || []).filter(function (n) { return n !== null && n !== undefined; });
    if (!nos.length) return Promise.resolve(0);
    var docId = 'doc' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    var at = new Date().toISOString();
    var up = p.file ? uploadEvidenceFile(p.file, p.checklistId + ':doc:' + docId) : Promise.resolve(null);
    return Promise.resolve(up).then(function (meta) {
      var all = manualMap();
      var rows = [];
      nos.forEach(function (no) {
        var k = p.checklistId + ':' + no;
        var row = {
          verified: true, by: p.by || '', kind: p.kind || 'مستند', note: p.note || '',
          docNo: p.docNo || '', at: at, docId: docId, covers: nos, pending: true
        };
        if (meta && meta.path) { row.file = meta; all[k] = row; rows.push({ k: k, row: row }); }
      });
      safe(function () { root.localStorage.setItem(key, JSON.stringify(all)); });
      if (p.file && !rows.length) {
        /* الرفع فشل: ولا بند بيتأكد، ومفيش صف إثبات بيتحفظ */
        nos.forEach(function (no) { noteFail(p.checklistId + ':' + no); });
        if (root.InspQms.onEvidence) root.InspQms.onEvidence(p);
        return 0;
      }
      return Promise.all(rows.map(function (x) {
        return pushEvidenceRow('manual', x.k, x.row).then(function (ok) {
          if (ok) clearPending(key, x.k);
          clearFail(x.k);
          return ok;
        });
      })).then(function () {
        if (root.InspQms.onEvidence) root.InspQms.onEvidence(p);
        return rows.length;
      });
    });
  }

  /* ---------- حذف إثبات: الصف والورقة اللي في الباكِت ---------- */
  function deleteObject(path) {
    if (!path) return Promise.resolve(true);
    if (typeof root.cloudDel === 'function') {
      try { return Promise.resolve(root.cloudDel(path)).then(function (r) { return r !== false; }, function () { return false; }); }
      catch (e) { return Promise.resolve(false); }
    }
    if (typeof root.sbFetch !== 'function') return Promise.resolve(false);
    return root.sbFetch('/storage/v1/object/qms-files/' + path, { method: 'DELETE' })
      .then(function () { return true; }).catch(function () { return false; });
  }

  /* حذف إثبات من الشاشة: الصف بيتشال من الجهاز، وعليه علامة حذف على السيرفر،
     والورقة اللي في الباكِت بتتشال معاه. لو الحذف من الباكِت ما اشتغلش
     (صلاحية أو سياسة)، بنقولها بصراحة بدل ما نسيب ورقة شبح. */
  function deleteEvidence(p) {
    var key = (root.PFX || '') + 'insp:evidence';
    var all = manualMap();
    var k = p.checklistId + ':' + p.itemNo;
    var row = all[k];
    delete all[k];
    safe(function () { root.localStorage.setItem(key, JSON.stringify(all)); });
    clearFail(k);
    var tomb = pushEvidenceRow('manual', k, { deleted: true, at: new Date().toISOString() });
    var obj = (row && row.file && row.file.path) ? deleteObject(row.file.path) : Promise.resolve(true);
    return Promise.all([tomb, obj]).then(function (r) {
      notice = '';
      if (root.InspQms.onEvidence) root.InspQms.onEvidence(p);
      return { row: !!row, object: !!r[1], path: (row && row.file && row.file.path) || null };
    });
  }

  function saveNA(p) {
    var key = (root.PFX || '') + 'insp:na';
    var all = itemNotes();
    var k = p.checklistId + ':' + p.itemNo;
    if (p.na) {
      all[k] = { na: true, why: p.why || '', at: new Date().toISOString(), pending: true };
      pushEvidenceRow('na', k, all[k]).then(function (ok) {
        if (!ok) return;
        var m = itemNotes();
        if (m[k]) { delete m[k].pending; safe(function () { root.localStorage.setItem(key, JSON.stringify(m)); }); }
      });
    } else {
      delete all[k];
      pushEvidenceRow('na', k, { na: false, at: new Date().toISOString() });
    }
    safe(function () { root.localStorage.setItem(key, JSON.stringify(all)); });
  }

  /* يوم بصيغة YYYY-MM-DD بأصفار — المفتاح ده بيروح السيرفر، فلازم يكون ثابت
     ومقروء، مش «2026-12-8» في جهاز و«2026-12-08» في جهاز تاني. */
  function snapDay(t) {
    var d = new Date(t);
    if (isNaN(d.getTime())) return '';
    var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  }

  /* مفتاح صف اللقطة على السيرفر: قائمة واحدة في يوم واحد = صف واحد.
     insp_runs جدول عام (company_id, kind, rec_key, data) وموجود أصلاً،
     فمش محتاجين جدول جديد — بس نوع kind = 'snap' ومفتاح «القائمة:اليوم». */
  function snapRecKey(snap) { return snap.checklistId + ':' + snapDay(snap.at); }

  /* اللقطة بتروح السيرفر كمان، مش على الجهاز بس. لو الفتحة دي فشلت، اللقطة
     بتفضل على الجهاز ومعلمة «مستنية» وبتترفع أول ما الشبكة ترجع. */
  function pushSnapshot(snap) {
    var co = companyId();
    if (!snap || !snap.checklistId) return Promise.resolve(false);
    if (!co || typeof root.sbFetch !== 'function') return Promise.resolve(false);
    var clean = {};
    for (var k in snap) { if (k !== 'pending') clean[k] = snap[k]; }
    return root.sbFetch('/rest/v1/insp_runs?on_conflict=company_id,kind,rec_key', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: [{ company_id: co, kind: 'snap', rec_key: snapRecKey(snap), data: clean }]
    }).then(function () { return true; }).catch(function () { return false; });
  }

  function writeSnaps(all) {
    all = all.filter(function (s) { return s && s.checklistId && s.at; });
    all.sort(function (a, b) { return new Date(a.at) - new Date(b.at); });
    if (all.length > 400) all = all.slice(-400);
    safe(function () { root.localStorage.setItem((root.PFX || '') + 'insp:runs', JSON.stringify(all)); });
    return all;
  }

  function saveSnapshot(snap) {
    var all = snapshots();
    /* لقطة واحدة لكل قائمة في اليوم — الضغط مرتين مش بيعمل تاريخ مكرر */
    if (snap && snap.checklistId) {
      all = all.filter(function (s) { return !(s && s.checklistId === snap.checklistId && snapDay(s.at) === snapDay(snap.at)); });
    }
    var rec = {};
    for (var k in snap) rec[k] = snap[k];
    rec.pending = true;
    all.push(rec);
    writeSnaps(all);
    pushSnapshot(rec).then(function (ok) {
      if (!ok) return;
      var now = snapshots();
      var hit = false;
      now.forEach(function (s) {
        if (s && s.checklistId === rec.checklistId && snapDay(s.at) === snapDay(rec.at) && s.pending) { delete s.pending; hit = true; }
      });
      if (hit) writeSnaps(now);
    });
    return rec;
  }

  /* تاريخ الرقم على السيرفر: بنرفع اللي مستني، وبنسحب الباقي، وبندمج.
     القاعدة: صف السيرفر بيكسب لو نفس القائمة ونفس اليوم، إلا صف على الجهاز
     لسه مستني (لسه ما اترفعش) — ده بيكسب عشان ما نضيعش قياس اتعمل أوفلاين. */
  function syncSnapshots() {
    var co = companyId();
    if (!co || typeof root.sbFetch !== 'function') return Promise.resolve({ synced: false, why: 'local' });
    var local = snapshots();
    var pending = local.filter(function (s) { return s && s.pending; });
    var up = Promise.all(pending.map(function (s) {
      return pushSnapshot(s).then(function (ok) {
        if (ok) {
          var now = snapshots();
          now.forEach(function (x) {
            if (x && x.checklistId === s.checklistId && snapDay(x.at) === snapDay(s.at) && x.pending) delete x.pending;
          });
          writeSnaps(now);
        }
        return ok;
      });
    }));
    return up.then(function () {
      return root.sbFetch('/rest/v1/insp_runs?select=rec_key,data&company_id=eq.' + co + '&kind=eq.snap&deleted=eq.false');
    }).then(function (rows) {
      var merged = {}, changed = false, server = 0;
      snapshots().forEach(function (s) { merged[s.checklistId + '|' + snapDay(s.at)] = s; });
      (rows || []).forEach(function (r) {
        var d = r && r.data;
        if (!d || !d.checklistId || !d.at) return;
        server++;
        var k = d.checklistId + '|' + snapDay(d.at);
        var here = merged[k];
        /* القاعدة: آخر قياس لليوم هو اللي بيكسب، أياً كان الجهاز اللي عمله.
           لو الوقت زي زي، اللي على الجهاز بيكسب (ده اللي القارئ شايفه قدامه).
           ولقطة لسه ما اترفعتش ما بتتمسحش أبداً. */
        if (here) {
          if (here.pending) return;
          var hereAt = new Date(here.at).getTime(), srvAt = new Date(d.at).getTime();
          if (!(srvAt > hereAt)) return;
        }
        merged[k] = d;
      });
      var out = Object.keys(merged).map(function (k) { return merged[k]; });
      var before = snapshots().length;
      writeSnaps(out);
      changed = out.length !== before;
      /* اللي على الجهاز ومالوش صف على السيرفر بيترفع (تاريخ قديم من قبل الجدول) */
      var seen = {};
      (rows || []).forEach(function (r) { if (r && r.rec_key) seen[r.rec_key] = 1; });
      var backfill = snapshots().filter(function (s) { return !s.pending && !seen[snapRecKey(s)]; }).slice(-60);
      return Promise.all(backfill.map(function (s) {
        return pushSnapshot(s).then(function (ok) { if (ok) changed = true; return ok; });
      })).then(function () { return { synced: true, server: server, backfilled: backfill.length, changed: changed }; });
    }).catch(function () { return { synced: false, why: 'offline' }; });
  }

  /* عدد اللقطات اللي لسه ما اترفعتش — الشاشة بتقولها في سطر واحد */
  function snapPending() {
    return snapshots().filter(function (s) { return s && s.pending; }).length;
  }

  /* الرقم بيتسجل لوحده مرة كل يوم لكل قائمة، عشان تاريخ الرقم يبقى موجود
     من غير ما حد يفتكر يضغط «حفظ لقطة». الضغطة اليدوية بتسجل برضه. */
  function autoSnapshot() {
    var E = root.InspEngine;
    if (!E || !E.run || !E.snapshot) return false;
    var cat = catalogCurrent();
    var today = snapDay(new Date().toISOString());
    var done = false;
    (cat.checklists || []).forEach(function (c) {
      if (!c || c.active === false) return;
      var has = snapshots().some(function (s) { return s && s.checklistId === c.id && snapDay(s.at) === today; });
      if (has) return;
      try {
        var r = E.run({ catalog: cat, checklistId: c.id, data: data() });
        if (!r.totals || !r.totals.items) return;
        saveSnapshot(E.snapshot(r));
        done = true;
      } catch (e) {}
    });
    return done;
  }

  /* الاسم واللوجو: بنستخدم دوال الأبلكيشن نفسها لو موجودة (coName/coLogo)،
     لأن coLogo بتقع على إعدادات الشركة لو الشركة السحابية مفيهاش لوجو.
     اتأكدت من الكود الحقيقي: CLOUD.company.logo موجود، وcoLogo() = company.logo || ST.settings.logo */
  function coName() {
    try { if (typeof root.coName === 'function') return root.coName() || ''; } catch (e) {}
    try { var c = cloudCompany(); return (c && c.name) || ''; } catch (e) { return ''; }
  }
  function coLogo() {
    try { if (typeof root.coLogo === 'function') return root.coLogo() || ''; } catch (e) {}
    try { var c = cloudCompany(); return (c && c.logo) || ''; } catch (e) { return ''; }
  }

  function snapshots() {
    try { return JSON.parse(root.localStorage.getItem((root.PFX || '') + 'insp:runs') || '[]'); } catch (e) { return []; }
  }


  /* ---------- الكتالوج والتحرير ---------- */
  /* الكتالوج المعدّل محفوظ على الجهاز؛ لو مفيش، نستخدم اللي في البناء */
  function catalogCurrent() {
    var saved = safe(function () {
      return JSON.parse(root.localStorage.getItem((root.PFX || '') + 'insp:catalog') || 'null');
    }, null);
    if (saved && saved.checklists && saved.checklists.length) return saved;
    return root.INSP_CATALOG;
  }

  function codesIndex() {
    var f = {}, d = {};
    (safe(function () { return root.allForms(); }, []) || []).forEach(function (x) { if (x && x.code) f[x.code] = 1; });
    (safe(function () { return root.allDocTypes(); }, []) || []).forEach(function (x) { if (x && x.code) d[x.code] = 1; });
    return { forms: f, docs: d };
  }

  function saveCatalog(cat) {
    safe(function () { root.localStorage.setItem((root.PFX || '') + 'insp:catalog', JSON.stringify(cat)); });
    return pushCatalog(cat);
  }

  /* دفع الكتالوج لجدول insp_catalog. لو مفيش جلسة أو حصل خطأ، الشغل بيكمل على الجهاز
     وبترجع synced:false — مش بنضيّع شغل المدير عشان الشبكة. */
  function pushCatalog(cat) {
    var co = companyId();
    if (!co || typeof root.sbFetch !== 'function') return Promise.resolve({ synced: false, why: 'local' });
    var rows = [];
    (cat.authorities || []).forEach(function (a) {
      rows.push({ company_id: co, kind: 'authority', rec_key: a.id, data: a });
    });
    (cat.checklists || []).forEach(function (c) {
      var head = {};
      for (var k in c) { if (k !== 'items') head[k] = c[k]; }
      rows.push({ company_id: co, kind: 'checklist', rec_key: c.id, data: head });
      (c.items || []).forEach(function (it) {
        rows.push({ company_id: co, kind: 'item', rec_key: c.id + ':' + it.no, data: it });
      });
    });
    return root.sbFetch('/rest/v1/insp_catalog?on_conflict=company_id,kind,rec_key', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: rows
    }).then(function () { return { synced: true, rows: rows.length }; })
      .catch(function (e) { return { synced: false, why: (e && e.message) || 'خطأ' }; });
  }

  /* سحب الكتالوج من السيرفر: الكتالوج اللي في البناء هو الأرضية، والسيرفر بيضيف فوقه.
     القاعدة: الدمج بالمعرّف. صفوف السيرفر بتكسب لو نفس المعرّف موجود، والقايمة اللي
     السيرفر مفيهوش صفوف لها بتفضل زي ما هي. كده اللي عدّل قوايمه بيفضل عدّله، واللي
     عمره ما فتح المحرر بيشوف كل اللي اتبنى. */
  function mergeCatalog(layers) {
    var authById = {}, authOrder = [];
    var clById = {}, clOrder = [];
    layers.forEach(function (layer) {
      if (!layer) return;
      (layer.authorities || []).forEach(function (a) {
        if (!a || !a.id) return;
        if (!authById[a.id]) authOrder.push(a.id);
        authById[a.id] = a;
      });
      (layer.checklists || []).forEach(function (c) {
        if (!c || !c.id) return;
        var prev = clById[c.id];
        if (!prev) clOrder.push(c.id);
        var merged = {};
        for (var k in (prev || {})) { merged[k] = prev[k]; }
        for (var k2 in c) { merged[k2] = c[k2]; }
        if ((!merged.items || !merged.items.length) && prev && prev.items) merged.items = prev.items;
        clById[c.id] = merged;
      });
    });
    var base = layers[0] || {};
    var out = {};
    for (var k in base) { out[k] = base[k]; }
    out.authorities = authOrder.map(function (id) { return authById[id]; });
    out.checklists = clOrder.map(function (id) { return clById[id]; });
    return out;
  }

  function serverLayer(rows) {
    var auth = [], cls = [], items = {};
    (rows || []).forEach(function (r) {
      if (!r) return;
      if (r.kind === 'authority') auth.push(r.data);
      else if (r.kind === 'checklist') cls.push(r.data);
      else if (r.kind === 'item') {
        var cid = String(r.rec_key).split(':')[0];
        (items[cid] = items[cid] || []).push(r.data);
      }
    });
    cls.forEach(function (c) {
      var list = items[c.id];
      if (list && list.length) {
        list.sort(function (a, b) { return (a.no || 0) - (b.no || 0); });
        c.items = list;
      }
    });
    return { authorities: auth, checklists: cls };
  }

  function localCatalogLayer() {
    var saved = safe(function () {
      return JSON.parse(root.localStorage.getItem((root.PFX || '') + 'insp:catalog') || 'null');
    }, null);
    if (saved && saved.checklists && saved.checklists.length) return saved;
    return null;
  }

  function pullCatalog() {
    var co = companyId();
    if (!co || typeof root.sbFetch !== 'function') return Promise.resolve(false);
    return root.sbFetch('/rest/v1/insp_catalog?select=kind,rec_key,data&company_id=eq.' + co)
      .then(function (rows) {
        if (!rows || !rows.length) return false;
        var cat = mergeCatalog([root.INSP_CATALOG || {}, localCatalogLayer(), serverLayer(rows)]);
        if (!cat.checklists || !cat.checklists.length) return false;
        safe(function () { root.localStorage.setItem((root.PFX || '') + 'insp:catalog', JSON.stringify(cat)); });
        return true;
      }).catch(function () { return false; });
  }

  function mountEditor(host, opts) {
    opts = opts || {};
    if (!root.InspEditor) return null;
    var paint = function () {
      var ix = codesIndex();
      host.innerHTML = '';
      return root.InspEditor.mount(host, {
        catalog: catalogCurrent(),
        formCodes: ix.forms,
        docCodes: ix.docs,
        onSave: function (cat) {
          var r = saveCatalog(cat);
          if (opts.onSaved) opts.onSaved(cat, r);
        }
      });
    };
    var h = paint();
    pullCatalog().then(function (changed) { if (changed) h = paint(); });
    return h;
  }

  /* نقطة الدخول: بتركب شاشة الجاهزية جوه صفحة insp الحالية */
  var notice = '';
  function mountApp(host, opts) {
    opts = opts || {};
    autoSnapshot();
    var screen = root.InspScreen.mount(host, {
      catalog: catalogCurrent(),
      checklistId: opts.checklistId || 'nfsa-acc',
      company: coName(),
      logo: coLogo(),
      data: data(),
      snapshots: snapshots(),
      canEdit: true,
      /* الشاشة بتسحب البيانات الحالية بنفسها في كل رسم، فمفيش رقم قديم يفضل واقف */
      reload: data,
      notice: notice,
      on: {
        reject: function (msg) {
          notice = msg;
          if (handle && handle.refresh) handle.refresh();
        },
        /* بعد أي إثبات أو «لا ينطبق» بنعيد حساب الشاشة على طول،
           عشان الرقم يتحرك قدام عينه من غير ما يعمل reload.
           المرفق بيترفع الأول، فالشاشة بتتحدّث بعد ما الرفع يخلص. */
        manual: function (p) {
          var pr = saveEvidence(p);
          var paint = function () { if (handle && handle.refresh) handle.refresh({ data: data() }); };
          if (pr && pr.then) return pr.then(paint, paint);
          paint();
        },
        doc: function (p) {
          var pr = saveDocEvidence(p);
          var paint = function () { if (handle && handle.refresh) handle.refresh({ data: data() }); };
          if (pr && pr.then) return pr.then(paint, paint);
          paint();
        },
        na: function (p) { saveNA(p); if (handle && handle.refresh) handle.refresh({ data: data() }); },
        snapshot: saveSnapshot
      }
    });
    var handle = {
      refresh: function (patch) {
        var p = { data: data(), catalog: catalogCurrent(), snapshots: snapshots(), notice: notice };
        if (patch) { for (var k in patch) p[k] = patch[k]; }
        return screen.refresh(p);
      },
      getRun: function () { return screen.getRun(); }
    };
    /* سحب الإثبات المحفوظ على السيرفر: لو اتكتب من جهاز تاني، يظهر هنا */
    syncEvidence().then(function (changed) {
      if (changed && handle && handle.refresh) handle.refresh({ data: data() });
    });
    /* سحب الكتالوج المعدّل من جهاز تاني */
    pullCatalog().then(function (changed) {
      if (changed && handle && handle.refresh) handle.refresh({ catalog: catalogCurrent() });
    });
    /* تاريخ الرقم: رفع اللقطات المستنية وسحب اللي اتسجل من جهاز تاني */
    syncSnapshots().then(function (r) {
      if (r && r.changed && handle && handle.refresh) handle.refresh({ snapshots: snapshots() });
    });
    return handle;
  }

  root.InspQms = { data: data, mountApp: mountApp, openFile: openFile, uploadEvidenceFile: uploadEvidenceFile, ensureEvidenceRecord: ensureEvidenceRecord, filesFor: filesFor, mountEditor: mountEditor, catalogCurrent: catalogCurrent, pullCatalog: pullCatalog, mergeCatalog: mergeCatalog, saveCatalog: saveCatalog, saveEvidence: saveEvidence, saveDocEvidence: saveDocEvidence, syncEvidence: syncEvidence, deleteEvidence: deleteEvidence, deleteObject: deleteObject, saveNA: saveNA, saveSnapshot: saveSnapshot, pushSnapshot: pushSnapshot, syncSnapshots: syncSnapshots, snapPending: snapPending, autoSnapshot: autoSnapshot, snapshots: snapshots, formRecords: formRecords, docRecords: docRecords };
})(typeof window !== 'undefined' ? window : globalThis);
