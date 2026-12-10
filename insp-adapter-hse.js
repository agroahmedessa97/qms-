/* insp-adapter-hse.js — محوّل نظام السلامة (HSE) لمحرك الجاهزية.
   قراءة بس: بيقرا سجلات HSE ويحوّلها بشكل السجل اللي المحرك بيفهمه.
   ما بيكتبش أي سجل، وما بيبعتش أي حاجة للسيرفر، وما بيلمس رقم الجاهزية:
   الرقم بيتحسب في insp-engine.js من البيانات اللي المحوّل بيرجّعها.

   الشكل الحقيقي لسجلات HSE (من كود hse.html نفسه):
   - كل السجلات في مفاتيح تخزين محلية زي 'log/trn' و'log/eq' و'risk/list'،
     والقراءة من getJ(k) أو من localStorage بمقدمة PFX ('hse_sys_v1:').
   - السجل الواحد فيه: id (زي 'T…' أو 'EI…')، date بصيغة YYYY-MM-DD،
     by (اللي عمله)، وأحياناً next (الفحص الجاي) وnote.
   - مفيش عند HSE علم «السجل كامل» ولا مرفقات إثبات، فالسجل بيعتبر كامل
     إلا لو فيه complete:false صريح.
*/
(function (root) {
  'use strict';

  var PFX = 'hse_sys_v1:';

  /* خريطة الحقول: كل مفتاح HSE بيقابله كود ثابت في الكتالوج، والحقول
     اللي بنقرا منها التاريخ والحالة. أي مفتاح جديد يتضاف هنا بس. */
  var FIELDS = {
    'log/inc':     { code: 'HSE-INC',     label: 'سجل الحوادث والإصابات',   date: ['date', 'at', 'dt'], status: ['status', 'state'] },
    'log/trn':     { code: 'HSE-TRN',     label: 'التدريب والشهادات',       date: ['date', 'at'], due: ['next'], title: ['course', 'title'] },
    'log/drill':   { code: 'HSE-DRILL',   label: 'التدريبات والطوارئ',      date: ['date', 'at'], title: ['type', 'title'] },
    /* بطاقة المعدة: name/code/last/next/place/by — تاريخ الفحص الأخير اسمه last */
    'log/eq':      { code: 'HSE-EQ',      label: 'بطاقات المعدات',          date: ['last', 'date', 'at'], due: ['nx', 'next'], title: ['name', 'eqName', 'title'] },
    /* سجلات الفحص نفسها: eqId/eqName/date/by/items/photos — دي اللي بتعدّ إثبات */
    'log/eqinsp':  { code: 'HSE-EQINSP',  label: 'فحوصات المعدات',          date: ['date', 'at'], title: ['eqName', 'name'],
                     localOnly: true,
                     why: 'مخزن log/eqinsp مش في خريطة مزامنة التطبيق، فالفحوصات اللي على الجهاز السيرفر ما بيشوفهاش' },
    'log/ca':      { code: 'HSE-CA',      label: 'الإجراءات التصحيحية',     date: ['date', 'at'], status: ['status', 'state'] },
    'log/nm':      { code: 'HSE-NM',      label: 'عدم المطابقة',            date: ['date', 'at'], status: ['status', 'state'] },
    'log/round':   { code: 'HSE-ROUND',   label: 'جولات التفتيش',           date: ['date', 'at'] },
    'log/chem':    { code: 'HSE-CHEM',    label: 'المواد الكيميائية',       date: ['date', 'at'], title: ['name', 'title'] },
    'log/waste':   { code: 'HSE-WASTE',   label: 'المخلفات',                date: ['date', 'at'], title: ['type', 'title'] },
    'log/tbt':     { code: 'HSE-TBT',     label: 'اجتماعات السلامة',        date: ['date', 'at'], title: ['course', 'title'] },
    'log/ppeiss':  { code: 'HSE-PPEISS',  label: 'تسليم مهمات الوقاية',     date: ['date', 'at'], title: ['item', 'title'] },
    'log/workers': { code: 'HSE-WORKERS', label: 'العاملين',                date: ['date', 'at'], title: ['name', 'title'] },
    'log/audit':   { code: 'HSE-AUDIT',   label: 'سجل التغييرات',           date: ['date', 'at'] },
    'log/filing':  { code: 'HSE-FILING',  label: 'الحفظ والتوثيق',          date: ['date', 'at'] },
    'log/cmte':    { code: 'HSE-CMTE',    label: 'لجنة السلامة',            date: ['date', 'at'] },
    'log/ppe':     { code: 'HSE-PPE',     label: 'مهمات الوقاية',           date: ['date', 'at'], title: ['item', 'title'] },
    'log/review':  { code: 'HSE-REVIEW',  label: 'المراجعة الدورية',        date: ['date', 'at'] },
    'ext/log':     { code: 'HSE-EXT',     label: 'سجل الطفايات',            date: ['date', 'at'], due: ['next', 'nx'] },
    'risk/list':   { code: 'HSE-RISK',    label: 'تقييم المخاطر',           date: ['date', 'at'], title: ['hazard', 'title'] },
    'inv/list':    { code: 'HSE-INV',     label: 'التحقيق في الحوادث',      date: ['date', 'at'], status: ['status', 'state'] },
    'env/list':    { code: 'HSE-ENV',     label: 'قياسات بيئة العمل',       date: ['date', 'at'], title: ['type', 'title'] },
    'eval/list':   { code: 'HSE-EVAL',    label: 'تقييم الفريق',            date: ['date', 'at'], title: ['name', 'title'] },
    'ctr/list':    { code: 'HSE-CTR',     label: 'المقاولين',               date: ['date', 'at'], title: ['name', 'title'] },
    'asm/list':    { code: 'HSE-ASM',     label: 'تقييم المخاطر (ASM)',     date: ['date', 'at'], title: ['name', 'title'] },
    'log/med':     { code: 'HSE-MED',     label: 'الفحص الطبي',             date: ['date', 'at'], due: ['next', 'nx'], title: ['name', 'title'] },
    'log/firstaid':{ code: 'HSE-FIRSTAID',label: 'الإسعافات الأولية',       date: ['date', 'at'], due: ['next', 'nx'] },
    'log/perm':    { code: 'HSE-PERM',    label: 'تصاريح العمل',            date: ['date', 'at'], title: ['type', 'title'] },
    'log/privacy': { code: 'HSE-PRIVACY', label: 'حماية العاملين',          date: ['date', 'at'], title: ['type', 'title'] },
    'preq/list':   { code: 'HSE-PREQ',    label: 'اشتراطات ما قبل العمل',   date: ['date', 'at'], title: ['type', 'title'] },
    'forms/reg':   { code: 'HSE-FORM',    label: 'النماذج الرسمية',         date: ['date', 'at'], title: ['name', 'title'] },
    'stat':        { code: 'HSE-STAT',    label: 'الإحصائية النصف سنوية',   date: ['date', 'at'], title: ['period', 'title'] }
  };

  /* الحقول المطلوبة عشان السجل يبقى «كامل». الشغال هنا هو الحقول اللي شفتها
     فعلاً في شكل السجل جوه hse.html، والمعلَّم inferred هو اللي أنا قدّرته
     من منطق السجل ومش متأكد منه.
     الافتراضي إن الجدول ده مش شغال: لازم يتحط اسم المفتاح في strict
     (زي data({strict:['log/eq']})) عشان يشتغل، ونوع واحد في المرة. */
  var REQUIRED = {
    /* سجل الفحص (log/eqinsp): التاريخ واللي فحص وبنود الفحص كلها متجاوبة */
    'log/eqinsp': {
      label: 'فحص المعدات',
      fields: [
        { k: 'date', src: 'shape' },
        { k: 'eqName', src: 'shape', alt: ['eqId'] },
        { k: 'items', src: 'shape', rule: 'كل بنود الفحص متجاوبة' },
        { k: 'by', src: 'shape' }
      ]
    },
    /* بطاقة المعدة (log/eq): الاسم وتاريخ آخر فحص واللي فحص */
    'log/eq': {
      label: 'بطاقة المعدة',
      fields: [
        { k: 'name', src: 'shape', alt: ['eqName'] },
        { k: 'last', src: 'shape', alt: ['date'] },
        { k: 'by', src: 'shape' }
      ]
    },
    'log/trn': {
      label: 'التدريب',
      fields: [
        { k: 'course', src: 'shape' },
        { k: 'date', src: 'shape' },
        { k: 'who', src: 'shape', rule: 'اللي اتدرب لازم يكون مكتوب' }
      ]
    },
    /* سطر الإصابة في التطبيق: kind (نوع الإصابة) + date + desc. الحقول دي
       مطبوعة على شاشة الحوادث نفسها، فبقت من الشكل مش مقدّرة. */
    'log/inc': {
      label: 'الحادث المسجل',
      fields: [
        { k: 'date', src: 'shape' },
        { k: 'kind', src: 'shape', rule: 'نوع الإصابة' },
        { k: 'desc', src: 'shape', rule: 'وصف الحادث' }
      ]
    },
    /* التحقيق: الحقول دي موجودة فعلاً في سجل التحقيق (what/date/root/actions)
       ومطبوعة على الشاشة، فمش مقدّرة. */
    'inv/list': {
      label: 'التحقيق في الحوادث',
      fields: [
        { k: 'date', src: 'shape' },
        { k: 'what', src: 'shape' },
        { k: 'root', src: 'shape', rule: 'السبب الجذري' },
        { k: 'actions', src: 'shape', rule: 'الإجراءات' }
      ]
    },
    'log/drill': {
      label: 'التدريبات والطوارئ',
      fields: [
        { k: 'date', src: 'inferred' },
        { k: 'type', src: 'inferred' },
        { k: 'participants', src: 'inferred', rule: 'عدد أو أسماء المشاركين' },
        { k: 'report', src: 'inferred', rule: 'نتيجة التجربة' }
      ]
    },
    'log/perm': {
      label: 'تصاريح العمل',
      fields: [
        { k: 'date', src: 'inferred' },
        { k: 'type', src: 'inferred' },
        { k: 'by', src: 'inferred', rule: 'اللي اعتمد التصريح' },
        { k: 'end', src: 'inferred', rule: 'وقت انتهاء التصريح' }
      ]
    }
  };

  /* الحقل ده فاضي؟ (بيمشي على بدائل لو فيه alt) */
  function blank(rec, f) {
    var keys = [f.k].concat(f.alt || []);
    for (var i = 0; i < keys.length; i++) {
      var v = rec[keys[i]];
      if (v === undefined || v === null) continue;
      if (typeof v === 'string' && v.trim() === '') continue;
      if (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length) continue;
      return false;
    }
    return true;
  }

  /* الفحص لازم كل بنوده متجاوبة، مش بس موجودة */
  function unansweredItems(rec) {
    if (!rec || !rec.items || typeof rec.items !== 'object' || Array.isArray(rec.items)) return 0;
    return Object.keys(rec.items).filter(function (k) {
      var v = rec.items[k];
      return v === undefined || v === null || v === '';
    }).length;
  }

  /* بيرجّع مصفوفة الحقول الناقصة. فاضية = السجل كامل. */
  function missingRequired(store, rec) {
    var spec = REQUIRED[store];
    if (!spec || !rec) return [];
    var miss = [];
    spec.fields.forEach(function (f) {
      if (blank(rec, f)) { miss.push(f.k); return; }
      if (f.k === 'items' && unansweredItems(rec)) miss.push('items');
    });
    return miss;
  }

  function firstOf(rec, keys) {
    for (var i = 0; i < (keys || []).length; i++) {
      var v = rec[keys[i]];
      if (v !== undefined && v !== null && v !== '') return v;
    }
    return null;
  }

  /* قراءة مفتاح من HSE: بنستخدم getJ بتاعته لو موجودة، وإلا التخزين المحلي.
     مفيش أي كتابة هنا. */
  function readStore(store) {
    try {
      if (typeof root.getJ === 'function') {
        var v = root.getJ(store);
        if (v) return v;
      }
    } catch (e) {}
    try {
      var raw = root.localStorage.getItem(PFX + store);
      return raw ? JSON.parse(raw) : null;
    } catch (e2) { return null; }
  }

  /* سجل HSE → الشكل اللي المحرك بيفهمه */
  function norm(store, rec) {
    var f = FIELDS[store] || {};
    var id = rec && (rec.id || rec.key || rec.rec_key);
    var at = firstOf(rec || {}, f.date || ['date', 'at', 'dt', 'ts']);
    var status = firstOf(rec || {}, f.status || ['status', 'state']);
    var due = firstOf(rec || {}, f.due || ['next', 'nx', 'expiry', 'validTo']);
    var title = firstOf(rec || {}, f.title || ['title', 'name']);
    var complete = !(rec && (rec.complete === false || rec.done === false));
    /* الفحص اللي فيه بنود: لو بند واحد منها مش مضبوط، السجل جزئي مش كامل */
    if (rec && rec.items && typeof rec.items === 'object' && !Array.isArray(rec.items)) {
      var bad = Object.keys(rec.items).filter(function (k) {
        var v = rec.items[k];
        return v === false || v === 'no' || v === 'bad' || v === 0;
      });
      if (bad.length) complete = false;
    }
    /* الشد مش شغال غير لما المفتاح يتسمى في strict */
    var strictOn = (norm.strict || []).indexOf(store) >= 0;
    var miss = strictOn ? missingRequired(store, rec) : [];
    if (miss.length) complete = false;
    var ed = (editsFor(store, id) || null);
    return {
      edited: ed,
      missing: miss,
      partialWhy: miss.length ? ('ناقص: ' + miss.map(function (k) { return (FIELD_LABEL && FIELD_LABEL[k]) || k; }).join('، ')) : null,
      id: String(id || (store + ':' + at)),
      kind: 'form',
      code: f.code || store,
      at: at || null,
      status: status || null,
      complete: complete,
      label: title || (f.label || store),
      due: due || null,
      store: store,
      by: (rec && (rec.by || rec.who)) || null,
      url: null,
      meta: { store: store, raw: null }
    };
  }

  /* ---------- أثر التعديل ----------
     اللي بيفتح السجل لازم يشوف إنه اتعدّل ومين عدّله، مش محتاج يفتح سجل
     تغييرات منفصل. بنقرا التعديلات من مكانها في التطبيق: دالة hseEditLog
     لو موجودة، وإلا سجل التغييرات 'log/audit' بحقول insp-repair، وإلا
     مفتاح 'insp/edits'. */
  var _editCache = null;
  function editRows() {
    if (_editCache) return _editCache;
    try {
      if (typeof root.hseEditLog === 'function') {
        var v = root.hseEditLog();
        if (v) return (_editCache = listOf(v));
      }
    } catch (e) {}
    var fromAudit = listOf(readStore('log/audit')).filter(function (r) {
      return r && (r.kind === 'insp-repair' || r.type === 'insp-repair');
    });
    if (fromAudit.length) return (_editCache = fromAudit);
    return (_editCache = listOf(readStore('insp/edits')));
  }

  /* التاريخ بالعربي: الأرقام والشرطات في سطر عربي بتتقلب بصرياً، فبنكتب الشهر باسمه */
  function arDate(v) {
    try {
      var d = new Date(v);
      if (isNaN(d.getTime())) return String(v);
      return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' });
    } catch (e) { return String(v); }
  }

  /* أثر التعديل اللي التطبيق بيكتبه جوه السجل نفسه، في خاصية اسمها editLog
     بالحرف: مصفوفة، عنصر لكل تعديل {at, by, role, fields:{حقل:{from,to}}}.
     بنطابق على الاسم وعلى fields — مش على أي مصفوفة فيها by. */
  function recEditLog(rec) {
    if (!rec || !Array.isArray(rec.editLog)) return [];
    return rec.editLog.map(function (e) {
      return {
        at: (e && e.at) || null,
        by: (e && e.by) || '',
        role: (e && e.role) || '',
        changes: (e && e.fields) || {}
      };
    });
  }

  /* آخر تعديل على سجل معيّن، أو null */
  function editsFor(store, id) {
    var rows = editRows().filter(function (r) {
      return r && String(r.store) === String(store) && String(r.id) === String(id);
    });
    if (!rows.length) {
      /* بنقرا السجل الخام على طول — findRecord بينده norm، وnorm بينده هنا */
      var all = listOf(readStore(store)), raw = null;
      for (var i = 0; i < all.length; i++) {
        if (all[i] && String(all[i].id || all[i].key || all[i].rec_key) === String(id)) { raw = all[i]; break; }
      }
      var own = recEditLog(raw);
      if (own.length) rows = own;
    }
    if (!rows.length) return null;
    var last = rows[rows.length - 1];
    var changed = Object.keys(last.changes || {});
    return {
      by: last.by || '',
      at: last.at || null,
      changes: last.changes || {},
      changed: changed,
      role: last.role || '',
      text: 'اتعدّل بواسطة ' + (last.by || 'مش مكتوب') +
        ' (' + roleLabel(last.role) + ')' +
        (last.at ? ' في ' + arDate(last.at) : '') +
        (changed.length ? ' — اللي اتغير: ' + changed.map(function (k) { return FIELD_LABEL[k] || k; }).join('، ') : '')
    };
  }

  /* ---------- استكمال السجل الناقص ----------
     المحوّل ما بيكتبش: بيجهّز اللي ناقص، والتطبيق هو اللي بيحفظ.
     لازم اسم اللي عدّل، وكل تعديل بيتسجل: مين، إمتى، وإيه اللي اتغير. */
  var FIELD_LABEL = {
    date: 'التاريخ', by: 'اللي عمله', who: 'اللي اتدرب', items: 'بنود الفحص',
    course: 'الموضوع', type: 'النوع', person: 'الشخص', action: 'الإجراء اللي اتاخد',
    participants: 'المشاركين', report: 'نتيجة التجربة', end: 'وقت الانتهاء',
    eqName: 'اسم المعدة', eqId: 'كود المعدة',
    kind: 'نوع الإصابة', desc: 'وصف الحادث', note: 'ملاحظة', place: 'المكان',
    cap: 'القدرة أو الحمولة', cert: 'رقم الشهادة', certd: 'تاريخ انتهاء الشهادة',
    oper: 'المشغّل المسؤول', serial: 'الرقم التسلسلي', last: 'آخر فحص', next: 'الفحص القادم',
    what: 'موضوع التحقيق', root: 'السبب الجذري', actions: 'الإجراءات'
  };

  /* بيرجّع السجل بشكلين: الخام (عشان نقارن القيم قبل وبعد) والمحوّل */
  function findRecord(store, id, opts) {
    var rows = listOf(readStore(store));
    for (var i = 0; i < rows.length; i++) {
      if (rows[i] && String(rows[i].id || rows[i].key || rows[i].rec_key) === String(id)) {
        norm.strict = (opts && opts.strict) || [];
        return { raw: rows[i], norm: norm(store, rows[i]) };
      }
    }
    return null;
  }

  /* خطة الاستكمال: السجل ناقص إيه، وكل حقل باسمه العربي */
  function repairPlan(store, id, opts) {
    var found = findRecord(store, id, opts);
    if (!found) return null;
    var rec = found.norm;
    return {
      store: store,
      id: rec.id,
      label: rec.label,
      missing: (rec.missing || []).map(function (k) {
        return { field: k, label: FIELD_LABEL[k] || k };
      }),
      canRepair: typeof root.hseApplyPatch === 'function'
    };
  }

  /* التعديل: بيتسجل، وبيتمرر للتطبيق يحفظه. مفيش كتابة من هنا. */
  /* الدور من مكانه الوحيد: window.CLOUD.role (نص من صف العضو في hse_members).
     بيبقى فاضي لما مفيش حد مسجل دخول أو الحساب مش عضو في الشركة المفتوحة،
     وساعتها بنكتب «دور غير مسجل» بدل ما نسيب خانة فاضية تتقري كإنها دور. */
  var ROLE_LABEL = { owner: 'مالك', admin: 'مدير', editor: 'محرر', member: 'عضو' };
  function roleOf() {
    /* CLOUD في التطبيق const على مستوى الصفحة، مش على window — فبنقراه
       بالاسم الأول، وwindow.CLOUD احتياطي للاختبارات. */
    try { if (typeof CLOUD !== 'undefined' && CLOUD && CLOUD.role) return String(CLOUD.role); } catch (e) {}
    try { return String((root.CLOUD && root.CLOUD.role) || ''); } catch (e) { return ''; }
  }
  function roleLabel(r) {
    var v = String(r || '').trim();
    return v ? (ROLE_LABEL[v] || v) : 'دور غير مسجل';
  }

  function applyRepair(p) {
    p = p || {};
    var store = p.store, id = p.id, by = (p.by || '').trim();
    if (!store || !id) return Promise.resolve({ ok: false, err: 'مفيش سجل محدد' });
    if (!by) return Promise.resolve({ ok: false, err: 'اكتب اسم اللي عدّل السجل — التعديل من غير اسم ما بيتقبلش' });
    var found = findRecord(store, id, p.opts);
    if (!found) return Promise.resolve({ ok: false, err: 'السجل مش موجود' });
    var raw = found.raw;
    var values = p.values || {};
    var changes = {};
    Object.keys(values).forEach(function (k) {
      var from = raw[k];
      var to = values[k];
      if (String(from === undefined || from === null ? '' : from) !== String(to === undefined || to === null ? '' : to)) {
        changes[k] = { from: from === undefined ? null : from, to: to === undefined ? null : to };
      }
    });
    if (!Object.keys(changes).length) return Promise.resolve({ ok: false, err: 'مفيش تغيير في أي حقل' });
    var log = { kind: 'insp-repair', at: new Date().toISOString(), by: by, store: store, id: String(id), changes: changes };
    /* مسار الحفظ الوحيد المسموح: دالة التطبيق نفسه. المحوّل ما بيكتبش في التخزين
       ولا في السيرفر بنفسه — لو الدالة مش موجودة، بنرفض ونقول السبب. */
    var hook = (typeof root.HSE_SAVE_PATCH === 'function') ? root.HSE_SAVE_PATCH
      : (typeof root.hseApplyPatch === 'function' ? root.hseApplyPatch : null);
    if (!hook) {
      return Promise.resolve({ ok: false, err: 'التعديل لازم يمر على تطبيق السلامة — مسار الحفظ مش متاح هنا', log: log });
    }
    var patch = {};
    Object.keys(changes).forEach(function (k) { patch[k] = changes[k].to; });
    var out;
    try {
      out = (hook === root.HSE_SAVE_PATCH)
        ? root.HSE_SAVE_PATCH({ store: store, id: id, patch: patch, editedBy: by, role: roleOf() })
        : root.hseApplyPatch({ store: store, id: id, values: values, log: log });
    }
    catch (e) { return Promise.resolve({ ok: false, err: String((e && e.message) || e), log: log }); }
    return Promise.resolve(out).then(function (r) {
      if (r === false || (r && r.ok === false)) {
        return { ok: false, err: (r && (r.error || r.err)) || 'التطبيق رفض التعديل', log: log };
      }
      /* التطبيق بيرجع وقت التعديل والاسم اللي كتبه هو — بناخدهم زي ما هم */
      if (r && r.at) log.at = r.at;
      if (r && r.by) log.by = r.by;
      return { ok: true, log: log, changes: changes, at: log.at, by: log.by };
    });
  }

  function listOf(v) {
    if (!v) return [];
    if (Array.isArray(v)) return v;
    if (typeof v === 'object') {
      /* بعض مفاتيح HSE بتخزن كائن فيه مصفوفة جوه (زي risk/list) */
      var keys = Object.keys(v);
      for (var i = 0; i < keys.length; i++) {
        if (Array.isArray(v[keys[i]])) return v[keys[i]];
      }
      return [];
    }
    return [];
  }

  /* بيانات المحرك: سجلات بس. مفيش إثبات يدوي هنا — الإثبات مكانه تطبيق الجودة،
     والمحوّل ده بيقرا ومش بيكتب. */
  /* المخازن اللي على الجهاز بس: بنشوف خريطة مزامنة التطبيق نفسها وقت القراءة.
     لو المخزن اتضاف لها، العلامة تتشال لوحدها من غير كود جديد. */
  function localOnlyMap() {
    var out = {};
    var map = null;
    try { if (typeof SY_MAP !== 'undefined' && SY_MAP) map = SY_MAP; } catch (e) {}
    if (!map) { try { map = root.SY_MAP || null; } catch (e) { map = null; } }
    Object.keys(FIELDS).forEach(function (st) {
      var f = FIELDS[st];
      if (!f.localOnly) return;
      if (map && map[st]) return;         /* بقى متزامن — مفيش علامة */
      out[f.code] = f.why || 'المخزن ده على الجهاز بس، والسيرفر ما بيشوفهوش';
    });
    return out;
  }

  function data(opts) {
    opts = opts || {};
    norm.strict = opts.strict || [];        /* افتراضي: مفيش شد على أي نوع */
    _editCache = null;                      /* التعديلات بتتقرا مرة في كل سحب */
    var stores = opts.stores || Object.keys(FIELDS);
    var records = [];
    stores.forEach(function (st) {
      var rows = listOf(readStore(st));
      rows.forEach(function (r) {
        if (!r || typeof r !== 'object') return;
        records.push(norm(st, r));
      });
    });
    var titles = {};
    stores.forEach(function (st) { titles[FIELDS[st].code] = FIELDS[st].label; });
    return {
      records: records,
      manual: {},
      fails: {},
      formFreq: opts.formFreq || {},
      formTitles: titles,
      docTitles: {},
      itemNotes: {},
      localOnly: localOnlyMap()
    };
  }

  /* تركيب الشاشة: نفس شاشة المحرك، بكتالوج HSE، وبدون أي زر بيكتب.
     الرقم هنا للقراءة والطبع بس. */
  function mountApp(host, opts) {
    opts = opts || {};
    var catalog = opts.catalog || root.INSP_HSE_CATALOG;
    if (!catalog) throw new Error('InspHse: لازم كتالوج HSE (INSP_HSE_CATALOG)');
    if (!root.InspScreen) throw new Error('InspHse: شاشة المحرك مش محمّلة');
    var ctx = {
      catalog: catalog,
      checklistId: opts.checklistId,
      company: opts.company || (root.CLOUD && root.CLOUD.company && root.CLOUD.company.name) || '',
      data: data(opts),
      canEdit: false,
      reload: function () { return data(opts); },
      /* الاستكمال: بيتمرر للتطبيق يحفظه، والمحوّل ما بيكتبش بنفسه */
      on: {
        repair: function (p) {
          return applyRepair({ store: p.store, id: p.id, values: p.values, by: p.by, opts: opts })
            .then(function (r) {
              if (r.ok && root.InspHse && root.InspHse.onRepair) root.InspHse.onRepair(r.log);
              return r;
            });
        }
      }
    };
    return root.InspScreen.mount(host, ctx);
  }

  root.InspHse = {
    FIELDS: FIELDS,
    PFX: PFX,
    norm: norm,
    data: data,
    mountApp: mountApp,
    /* للتوثيق والتسليم: خريطة الحقول زي ما هي */
    repairPlan: repairPlan,
    editsFor: editsFor,
    roleOf: roleOf,
    roleLabel: roleLabel,
    applyRepair: applyRepair,
    FIELD_LABEL: FIELD_LABEL,
    REQUIRED: REQUIRED,
    missingRequired: missingRequired,
    requiredMap: function () {
      return Object.keys(REQUIRED).map(function (st) {
        return {
          store: st, label: REQUIRED[st].label,
          fields: REQUIRED[st].fields.map(function (f) {
            return { field: f.k, source: f.src, rule: f.rule || null, alt: f.alt || null };
          })
        };
      });
    },
    map: function () {
      return Object.keys(FIELDS).map(function (st) {
        return { store: st, code: FIELDS[st].code, label: FIELDS[st].label, date: FIELDS[st].date, due: FIELDS[st].due || null };
      });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
