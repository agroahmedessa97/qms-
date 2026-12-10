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

  function data() {
    var m = formsMeta();
    return {
      records: formRecords().concat(docRecords()).concat(certRecords()),
      formFreq: m.freq,
      formTitles: m.titles,
      manual: manualMap(),
      itemNotes: itemNotes()
    };
  }

  function saveEvidence(p) {
    var key = (root.PFX || '') + 'insp:evidence';
    var all = manualMap();
    var k = p.checklistId + ':' + p.itemNo;
    if (p.verified) all[k] = { verified: true, by: p.by || '', kind: p.kind || '', note: p.note || '', at: new Date().toISOString() };
    else delete all[k];
    safe(function () { root.localStorage.setItem(key, JSON.stringify(all)); });
    if (root.InspQms.onEvidence) root.InspQms.onEvidence(p);
  }

  function saveNA(p) {
    var key = (root.PFX || '') + 'insp:na';
    var all = itemNotes();
    var k = p.checklistId + ':' + p.itemNo;
    if (p.na) all[k] = { na: true, why: p.why || '', at: new Date().toISOString() };
    else delete all[k];
    safe(function () { root.localStorage.setItem(key, JSON.stringify(all)); });
  }

  function saveSnapshot(snap) {
    var key = (root.PFX || '') + 'insp:runs';
    var all = [];
    try { all = JSON.parse(root.localStorage.getItem(key) || '[]'); } catch (e) { all = []; }
    all.push(snap);
    if (all.length > 60) all = all.slice(-60);
    safe(function () { root.localStorage.setItem(key, JSON.stringify(all)); });
  }

  /* الاسم واللوجو: بنستخدم دوال الأبلكيشن نفسها لو موجودة (coName/coLogo)،
     لأن coLogo بتقع على إعدادات الشركة لو الشركة السحابية مفيهاش لوجو.
     اتأكدت من الكود الحقيقي: CLOUD.company.logo موجود، وcoLogo() = company.logo || ST.settings.logo */
  function coName() {
    try { if (typeof root.coName === 'function') return root.coName() || ''; } catch (e) {}
    try { return (root.CLOUD && root.CLOUD.company && root.CLOUD.company.name) || ''; } catch (e) { return ''; }
  }
  function coLogo() {
    try { if (typeof root.coLogo === 'function') return root.coLogo() || ''; } catch (e) {}
    try { return (root.CLOUD && root.CLOUD.company && root.CLOUD.company.logo) || ''; } catch (e) { return ''; }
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
    var co = root.CLOUD && root.CLOUD.company && root.CLOUD.company.id;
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

  function mountEditor(host, opts) {
    opts = opts || {};
    if (!root.InspEditor) return null;
    var ix = codesIndex();
    return root.InspEditor.mount(host, {
      catalog: catalogCurrent(),
      formCodes: ix.forms,
      docCodes: ix.docs,
      onSave: function (cat) {
        var r = saveCatalog(cat);
        if (opts.onSaved) opts.onSaved(cat, r);
      }
    });
  }

  /* نقطة الدخول: بتركب شاشة الجاهزية جوه صفحة insp الحالية */
  function mountApp(host, opts) {
    opts = opts || {};
    return root.InspScreen.mount(host, {
      catalog: catalogCurrent(),
      checklistId: opts.checklistId || 'nfsa-acc',
      company: coName(),
      logo: coLogo(),
      data: data(),
      snapshots: snapshots(),
      canEdit: true,
      on: {
        manual: saveEvidence,
        na: saveNA,
        snapshot: saveSnapshot
      }
    });
  }

  root.InspQms = { data: data, mountApp: mountApp, mountEditor: mountEditor, catalogCurrent: catalogCurrent, saveCatalog: saveCatalog, saveEvidence: saveEvidence, saveNA: saveNA, saveSnapshot: saveSnapshot, snapshots: snapshots, formRecords: formRecords, docRecords: docRecords };
})(typeof window !== 'undefined' ? window : globalThis);
