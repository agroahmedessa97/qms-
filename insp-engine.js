/* ============================================================
   insp-engine.js — محرك الجاهزية للتفتيش (محرك واحد لكل الأبلكيشنات)
   نقي: لا DOM، لا تخزين، لا شبكة. يشتغل في المتصفح وNode.
   المدخلات: كتالوج (جهات + قوائم + بنود + ربط) + بيانات مُطبَّعة (سجلات).
   المخرجات: درجة جاهزية بقاعدة الجهة نفسها + الناقص + مين مسؤول + إزاي يتقفل.
   ============================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.InspEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = '1.0.0';

  /* خمس حالات للبند. لا سادسة. */
  var STATE = {
    COVERED: 'covered',        // مغطى: فيه سجل/مستند حقيقي سارٍ
    PARTIAL: 'partial',        // جزئي: فيه سجل ناقص أو مستند قرب ينتهي
    MISSING: 'missing',        // ناقص: مفيش سجل خالص
    UNVERIFIABLE: 'unverifiable', // مش قابل للتحقق: محتاج إثبات يدوي/صورة/معاينة
    NA: 'na'                   // لا ينطبق على نشاط المنشأة
  };

  var STATE_LABEL = {
    covered: 'مغطى',
    partial: 'جزئي',
    missing: 'ناقص',
    unverifiable: 'مش قابل للتحقق',
    na: 'لا ينطبق'
  };

  var CLS_LABEL = { H: 'حرج', I: 'مهم', N: 'عادي', CD: 'الحماية المدنية' };

  var FREQ_DAYS = {
    hourly: 1, daily: 1, weekly: 7, biweekly: 14, monthly: 31,
    quarterly: 92, semiannual: 183, annual: 365, biennial: 730,
    per_use: 90, event: 90, cont: 90
  };

  var DAY = 86400000;

  function toDate(v) {
    if (!v) return null;
    if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
    var d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }

  function startOfDay(d) {
    var x = new Date(d.getTime());
    x.setHours(0, 0, 0, 0);
    return x;
  }

  function windowFor(binding, formFreq, now) {
    var w = (binding && binding.window) || 'period';
    if (w === 'any') return { from: null, to: now };
    if (w.indexOf('days:') === 0) return { from: new Date(now.getTime() - (+w.slice(5)) * DAY), to: now };
    if (w === 'day') return { from: startOfDay(now), to: now };
    var map = { week: 7, month: 31, quarter: 92, year: 365, '24m': 730, '36m': 1095 };
    if (w === 'period') {
      /* فترة السجل حسب تردده + يوم سماح: السجل اليومي بيتكتب آخر اليوم،
         فسجل امبارح يعتبر موجود. السجل بالساعة من غير سماح. */
      var n = (FREQ_DAYS[formFreq] || 90) + (formFreq === 'hourly' ? 0 : 1);
      return { from: new Date(now.getTime() - n * DAY), to: now };
    }
    if (map[w]) return { from: new Date(now.getTime() - map[w] * DAY), to: now };
    return { from: new Date(now.getTime() - 90 * DAY), to: now };
  }

  /* ---------- تطبيع البيانات ----------
     كل سجل إثبات في الشكل ده:
     { id, kind:'form'|'doc'|'cert', code, at, status, complete, label, url, meta }
     kind=form : status 'closed'|'open'|'draft'|'void' ، complete boolean
     kind=doc  : status 'valid'|'expiring'|'expired'|'missing' (expiring = أقل من 30 يوم)
     kind=cert : نفس المستند
  */

  function normalizeRecord(r, kindDefault) {
    var at = toDate(r.at || r.date || r.saved_at || r.savedAt);
    return {
      id: r.id || r.rec_key || null,
      kind: r.kind || kindDefault,
      code: r.code || r.form || r.doc || r.cert || null,
      at: at,
      status: r.status || null,
      complete: r.complete !== false,
      label: r.label || r.title || null,
      url: r.url || null,
      meta: r.meta || null,
      /* السجل الناقص بيحمل معاه مين هو وناقص إيه، عشان الشاشة تقدر تستكمله */
      store: r.store || null,
      edited: r.edited || null,
      missing: r.missing || null,
      partialWhy: r.partialWhy || null
    };
  }

  function prepData(data) {
    var records = (data && data.records ? data.records : []).map(function (r) { return normalizeRecord(r); });
    return {
      records: records,
      manual: (data && data.manual) || {},
      fails: (data && data.fails) || {},
      formFreq: (data && data.formFreq) || {},
      formTitles: (data && data.formTitles) || {},
      docTitles: (data && data.docTitles) || {},
      itemNotes: (data && data.itemNotes) || {},
      /* مخازن على الجهاز بس: السجل موجود بس السيرفر ما بيشوفهوش، فالبند
         ما ينفعش يتأكد. بيتبلغ عنه بسبب مكتوب ويفضل في المقام. */
      localOnly: (data && data.localOnly) || {}
    };
  }

  function manualKey(checklistId, no) { return checklistId + ':' + no; }

  /* ---------- تقييم ربط واحد ---------- */
  function evalBinding(binding, item, checklist, data, now) {
    var out = {
      desc: describeBinding(binding, data),
      kind: binding.kind,
      code: binding.code || null,
      state: STATE.MISSING,
      ids: [],
      why: ''
    };

    /* الإثبات اللي مصدره مخزن مش متزامن: البند لسه ما ينفعش يتأكد، وده مش
       ذنب المنشأة — فبيتحسب «مستني» وبينزل الرقم وما بيتحولش لمخالفة. */
    if (binding.kind !== 'manual' && binding.code && data.localOnly[binding.code]) {
      out.state = STATE.UNVERIFIABLE;
      out.waiting = true;
      out.localOnly = true;
      out.why = data.localOnly[binding.code];
      return out;
    }

    if (binding.kind === 'manual') {
      var m = data.manual[manualKey(checklist.id, item.no)];
      out.pendingLocal = !!(m && m.pending);
      /* مرفق فشل رفعه = مفيش إثبات. البند ما بيتأكدش وما بيدخلش في النسبة،
         حتى لو الصف على الجهاز بيقول verified — الحقيقة إن الورقة مش موجودة. */
      var failed = (data.fails || {})[manualKey(checklist.id, item.no)];
      if (failed || (m && (m.fileFailed || (m.fileError && !m.file)))) {
        out.state = STATE.UNVERIFIABLE;
        out.waiting = true;
        out.why = 'المرفق ما اترفعش — البند لسه مفتوح ومش محتسب';
        return out;
      }
      /* الإثبات اللي لسه على الجهاز ما وصلش للسجل العام مش إثبات بعد.
         الأخضر لازم يعني إن السيرفر عنده الورقة. */
      if (m && m.pending) {
        out.state = STATE.UNVERIFIABLE;
        out.waiting = true;
        out.why = 'الإثبات على الجهاز ده ولسه ما وصلش للسجل العام — مش محتسب لحد ما يتأكد';
        return out;
      }
      if (m && (m.verified || m.state === 'covered')) {
        out.state = STATE.COVERED;
        out.why = 'إثبات يدوي موثّق' + (m.by ? ' — ' + m.by : '');
        out.ids = m.evidenceId ? [m.evidenceId] : [];
      } else {
        /* البند ليه طريق إثبات (مرفق يدوي) ولسه ما اترفعش: ده بند مستني إثبات،
           مش بند مش قابل للتحقق. بيفضل في المقام والنسبة بتنزل بسببه. */
        out.state = STATE.UNVERIFIABLE;
        out.waiting = true;
        out.why = 'مش بيتحسب من السجلات — لازم حد يرفع إثبات';
      }
      return out;
    }

    var freq = data.formFreq[binding.code] || item.freq || null;
    var win = windowFor(binding, freq, now);

    var hits = data.records.filter(function (r) {
      if (r.kind !== binding.kind) return false;
      if (r.code !== binding.code) return false;
      if (r.status === 'void') return false;
      if (binding.kind === 'form') {
        if (r.status === 'draft') return false;
        if (!r.at) return false;
        if (win.from && r.at < win.from) return false;
        if (r.at > win.to) return false;
      }
      return true;
    });

    if (binding.kind === 'form') {
      var done = hits.filter(function (r) { return r.complete !== false; });
      if (done.length) {
        out.state = STATE.COVERED;
        out.ids = done.slice(0, 5).map(function (r) { return r.id; });
        out.why = 'سجل ' + binding.code + ' بتاريخ ' + fmtDate(done[0].at);
        out.edited = done[0].edited || null;
      } else if (hits.length) {
        out.state = STATE.PARTIAL;
        out.ids = hits.slice(0, 5).map(function (r) { return r.id; });
        var p = hits[0];
        out.why = p.partialWhy || ('سجل ' + binding.code + ' موجود بس ناقص بيانات');
        /* السجل الناقص لازم يبقى قابل للاستكمال: مين السجل، وناقص إيه بالظبط */
        out.recId = p.id || null;
        out.store = p.store || null;
        out.edited = p.edited || null;
        out.missing = p.missing || null;
      } else {
        out.state = STATE.MISSING;
        out.why = 'مفيش سجل ' + binding.code + ' في ' + windowLabel(binding, freq);
      }
      return out;
    }

    /* مستند/شهادة: خُد الأحدث */
    hits.sort(function (a, b) { return (b.at ? b.at.getTime() : 0) - (a.at ? a.at.getTime() : 0); });
    var latest = hits[0];
    if (!latest) {
      out.state = STATE.MISSING;
      out.why = 'المستند ' + binding.code + ' غير موجود في ملف الشركة';
      return out;
    }
    out.ids = [latest.id];
    if (latest.status === 'expired' || latest.status === 'missing') {
      out.state = STATE.MISSING;
      out.why = 'المستند ' + binding.code + ' منتهي أو غير مرفوع' + (latest.at ? ' (آخر تاريخ ' + fmtDate(latest.at) + ')' : '');
    } else if (latest.status === 'expiring') {
      out.state = STATE.PARTIAL;
      out.why = 'المستند ' + binding.code + ' قرب ينتهي' + (latest.at ? ' (' + fmtDate(latest.at) + ')' : '');
    } else {
      out.state = STATE.COVERED;
      out.why = 'المستند ' + binding.code + ' سارٍ' + (latest.at ? ' حتى ' + fmtDate(latest.at) : '');
    }
    return out;
  }

  function describeBinding(b, data) {
    if (!b) return '';
    if (b.kind === 'manual') return 'إثبات يدوي';
    if (b.kind === 'form') {
      var t = (data.formTitles && data.formTitles[b.code]) || b.label || '';
      return 'سجل ' + b.code + (t ? ' — ' + t : '');
    }
    if (b.kind === 'doc') {
      var dt = (data.docTitles && data.docTitles[b.code]) || b.label || '';
      return 'مستند ' + b.code + (dt ? ' — ' + dt : '');
    }
    if (b.kind === 'cert') {
      var ct = (data.docTitles && data.docTitles[b.code]) || b.label || '';
      return 'شهادة ' + b.code + (ct ? ' — ' + ct : '');
    }
    return b.label || b.code || '';
  }

  function windowLabel(binding, freq) {
    var w = (binding && binding.window) || 'period';
    if (w === 'any') return 'أي فترة';
    if (w.indexOf('days:') === 0) return 'آخر ' + w.slice(5) + ' يوم';
    if (w === 'day') return 'اليوم';
    var map = { week: 'آخر أسبوع', month: 'آخر شهر', quarter: 'آخر 3 شهور', year: 'آخر سنة', '24m': 'آخر سنتين', '36m': 'آخر 3 سنين' };
    if (map[w]) return map[w];
    var f = { daily: 'اليوم', weekly: 'الأسبوع الحالي', monthly: 'الشهر الحالي', quarterly: 'الربع الحالي', semiannual: 'آخر 6 شهور', annual: 'السنة الحالية', event: 'آخر 90 يوم', per_use: 'آخر 90 يوم', cont: 'آخر 90 يوم' };
    return f[freq] || 'الفترة الحالية';
  }

  function fmtDate(d) {
    if (!d) return '';
    var x = toDate(d);
    if (!x) return '';
    var dd = ('0' + x.getDate()).slice(-2), mm = ('0' + (x.getMonth() + 1)).slice(-2);
    return dd + '/' + mm + '/' + x.getFullYear();
  }

  /* ---------- تقييم بند ---------- */
  function evalItem(item, checklist, data, now) {
    var res = {
      no: item.no, cls: item.cls, sec: item.sec || null, text: item.text,
      ref: item.ref || null, owner: item.owner || checklist.defaultOwner || 'qa',
      state: STATE.MISSING, bindings: [], missingWhat: [], close: item.close || null,
      /* البند اللي طريقه الوحيد إثبات يدوي: مفيش سجل يثبته، فمستحيل يتحسب
         من البيانات لوحده. لازم يبان جنب الرقم مش وراه. */
      manual: (item.ev || []).some(function (b) { return b && b.kind === 'manual'; })
    };

    var note = data.itemNotes[manualKey(checklist.id, item.no)];
    if (item.na === true || (note && note.na === true)) {
      res.state = STATE.NA;
      res.note = (note && note.why) || 'معلَّم كغير منطبق';
      return res;
    }

    var binds = (item.ev || []).filter(function (b) { return b && b.required !== false; });
    if (!binds.length) {
      res.state = STATE.UNVERIFIABLE;
      res.note = 'البند مش مربوط بأي سجل — لازم إثبات يدوي أو ربط';
      return res;
    }

    res.bindings = binds.map(function (b) { return evalBinding(b, item, checklist, data, now); });

    var covered = res.bindings.filter(function (b) { return b.state === STATE.COVERED; });
    var unv = res.bindings.filter(function (b) { return b.state === STATE.UNVERIFIABLE; });
    var mode = item.mode || 'all';

    if (mode === 'any') {
      if (covered.length) res.state = STATE.COVERED;
      else if (unv.length === res.bindings.length) res.state = STATE.UNVERIFIABLE;
      else res.state = res.bindings.some(function (b) { return b.state === STATE.PARTIAL; }) ? STATE.PARTIAL : STATE.MISSING;
    } else {
      if (covered.length === res.bindings.length) res.state = STATE.COVERED;
      else if (covered.length || res.bindings.some(function (b) { return b.state === STATE.PARTIAL; })) res.state = STATE.PARTIAL;
      else if (unv.length === res.bindings.length) res.state = STATE.UNVERIFIABLE;
      else res.state = STATE.MISSING;
    }

    res.waiting = res.state === STATE.UNVERIFIABLE &&
      res.bindings.some(function (b) { return b.waiting; });
    res.missingWhat = res.bindings.filter(function (b) { return b.state !== STATE.COVERED; })
      .map(function (b) { return b.desc + (b.why ? ' — ' + b.why : ''); });
    /* البند المستني بسبب مخزن مش متزامن: مفيش شغل على المنشأة، فسطر الإغلاق
       بيقول كده بدل ما يطلب منها إثبات هي أصلاً عندها. */
    var lo = res.bindings.filter(function (b) { return b.localOnly; })[0];
    if (lo) res.close = 'مش محتاج منك حاجة — السبب في التطبيق مش في السجل';
    else if (!res.close && res.state !== STATE.COVERED) {
      res.close = defaultClose(res);
    }
    return res;
  }

  function defaultClose(res) {
    if (res.state === STATE.UNVERIFIABLE) return 'ارفع إثبات (صورة/معاينة/مستند) وسجّله على البند';
    if (res.state === STATE.PARTIAL) return 'كمّل بيانات السجل الناقص أو جدّد المستند';
    return 'اعمل السجل المطلوب واربطه بالبند';
  }

  /* ---------- التقييم الكامل ---------- */
  function run(opts) {
    var catalog = opts.catalog;
    var checklist = findChecklist(catalog, opts.checklistId);
    if (!checklist) throw new Error('قائمة غير موجودة: ' + opts.checklistId);
    var now = toDate(opts.now) || new Date();
    var data = prepData(opts.data || {});

    var items = (checklist.items || []).map(function (it) { return evalItem(it, checklist, data, now); });

    var totals = { items: items.length, covered: 0, partial: 0, missing: 0, unverifiable: 0, na: 0, scored: 0 };
    items.forEach(function (it) {
      if (it.state === STATE.COVERED) totals.covered++;
      else if (it.state === STATE.PARTIAL) totals.partial++;
      else if (it.state === STATE.MISSING) totals.missing++;
      else if (it.state === STATE.UNVERIFIABLE) totals.unverifiable++;
      else if (it.state === STATE.NA) totals.na++;
    });
    /* المقام = البنود اللي تنطبق على النشاط. البند اللي مستني إثبات بيفضل في
       المقام وبينزل بالرقم، لأن الجاهزية معناها قد إيه من القائمة متثبت،
       مش أد إيه أحسنت في الجزء اللي خلصته. اللي بيتشال بس هو البند اللي
       مفيش له طريق تحقق أصلاً (ولا سجل ولا إثبات يدوي). */
    totals.waiting = items.filter(function (it) { return it.waiting; }).length;
    totals.unverifiableOnly = items.filter(function (it) { return it.state === STATE.UNVERIFIABLE && !it.waiting; }).length;
    totals.scored = totals.items - totals.na - totals.unverifiableOnly;
    totals.manual = items.filter(function (it) { return it.manual; }).length;
    totals.manualOpen = items.filter(function (it) { return it.manual && it.state !== STATE.COVERED && it.state !== STATE.NA; }).length;

    var classes = (checklist.classes || ['H', 'I', 'N']).map(function (cls) {
      var ci = items.filter(function (it) { return it.cls === cls; });
      var scored = ci.filter(function (it) { return it.state !== STATE.NA && !(it.state === STATE.UNVERIFIABLE && !it.waiting); });
      var cov = scored.filter(function (it) { return it.state === STATE.COVERED; }).length;
      var wait = scored.filter(function (it) { return it.waiting; }).length;
      var real = scored.filter(function (it) { return it.state === STATE.PARTIAL || it.state === STATE.MISSING; }).length;
      var viol = real;
      var rule = (checklist.scoring && checklist.scoring.cats && checklist.scoring.cats[cls]) ||
                 (checklist.scoring && checklist.scoring.default) || { min: 80, maxViol: 0 };
      var pct = scored.length ? round1(cov / scored.length * 100) : null;
      /* القاعدة بتتحاكم على البنود اللي ليها حكم: البند المستني إثبات بينزل
         الرقم، بس ما بيتحولش لمخالفة في القاعدة. */
      var pctReal = (cov + real) ? round1(cov / (cov + real) * 100) : null;
      return {
        cls: cls, label: CLS_LABEL[cls] || cls,
        items: ci.length, scored: scored.length, covered: cov, viol: viol, waiting: wait,
        unverifiable: ci.filter(function (it) { return it.state === STATE.UNVERIFIABLE && !it.waiting; }).length,
        na: ci.filter(function (it) { return it.state === STATE.NA; }).length,
        pct: pct, min: rule.min, maxViol: rule.maxViol,
        pass: (pctReal === null || pctReal >= rule.min) && viol <= rule.maxViol
      };
    });

    /* ولا إثبات واحد على القائمة: الرقم مش صفر، الرقم لسه ما بدأش.
       (صفر يبان كأنه نتيجة، وده مش نتيجة.) */
    totals.nothingProven = totals.covered === 0 && totals.partial === 0 && totals.missing === 0 && totals.waiting > 0;
    var overallPct = (totals.scored && !totals.nothingProven) ? round1(totals.covered / totals.scored * 100) : null;
    var judged = classes.filter(function (c) { return c.scored > 0; });
    /* فيه بنود مستنية إثبات: الرقم مش حكم على المصنع، فالحكم «مش قادر أحكم»
       (الشارة الكهرمانية) مش «غير مطابق». */
    var verdict = judged.length === 0 ? 'incomplete'
      : (!judged.every(function (c) { return c.pass; }) ? 'fail'
        : (totals.waiting ? 'incomplete' : 'pass'));

    var gaps = items.filter(function (it) { return it.state !== STATE.COVERED && it.state !== STATE.NA; })
      .sort(function (a, b) { return rank(a.cls) - rank(b.cls) || a.no - b.no; });

    var byOwner = rollup(items, function (it) { return it.owner; });
    var bySection = rollup(items, function (it) { return it.sec || 'عام'; });

    return {
      version: VERSION,
      checklistId: checklist.id,
      authorityId: checklist.authority,
      title: checklist.title,
      at: now.toISOString(),
      totals: totals,
      classes: classes,
      overall: {
        pct: overallPct,
        verdict: verdict,
        rule: checklist.scoring || null,
        headline: verdict === 'pass' ? 'مطابق لقاعدة ' + (checklist.authorityName || checklist.authority) :
                  verdict === 'fail' ? 'غير مطابق — ' + failReason(classes)
                    : (totals.waiting ? 'الرقم على البنود اللي تنطبق — و' + totals.waiting + ' بند لسه مستني إثبات'
                      : 'مش قادر أحكم — مفيش بنود كفاية قابلة للتحقق')
      },
      items: items,
      gaps: gaps,
      byOwner: byOwner,
      bySection: bySection,
      reason: explain({ items: items, totals: totals }),
      caveat: caveatText(totals)
    };
  }

  function failReason(classes) {
    return classes.filter(function (c) { return c.scored > 0 && !c.pass; })
      .map(function (c) {
        var parts = [];
        if (c.pct !== null && c.pct < c.min) parts.push('النسبة ' + c.pct + '% أقل من ' + c.min + '%');
        if (c.viol > c.maxViol) parts.push(c.viol + ' بند غير مطابق والمسموح ' + c.maxViol);
        return 'بنود ' + c.label + ': ' + parts.join(' و');
      }).join(' · ');
  }

  function caveatText(t) {
    var bits = [];
    if (t.scored) {
      bits.push('الرقم ده اللي الملف يثبته النهاردة (' + t.covered + ' بند من ' + t.scored + ')، مش حكم على الشغل.');
    } else {
      bits.push('لسه ما اترفعش إثبات على أي بند من ' + t.items + '، والرقم بيبدأ يتحرك من أول إثبات تسجله.');
    }
    if (t.unverifiable) bits.push(t.unverifiable + ' بند محتاج إثبات يدوي ومش داخل في الحساب.');
    if (t.na) bits.push(t.na + ' بند مش منطبق على النشاط.');
    return bits.join(' ');
  }


  /* ---------- أكبر سبب واحد للرقم (مش ملخص) ---------- */
  function classifyFailure(item) {
    var bad = item.bindings.filter(function (b) { return b.state !== STATE.COVERED; });
    if (!bad.length) return null;
    var f = bad[0];
    if (f.kind === 'manual') return 'manual';
    if (f.kind === 'doc' || f.kind === 'cert') return /منتهي/.test(f.why || '') ? 'doc_expired' : 'doc_missing';
    if (f.kind === 'form') return f.state === STATE.PARTIAL ? 'incomplete' : 'no_record';
    return 'other';
  }

  function shortText(t, n) {
    t = String(t || '').replace(/\s+/g, ' ').trim();
    return t.length > (n || 42) ? t.slice(0, n || 42) + '…' : t;
  }

  var REASON_TEXT = {
    no_record: function (n, ex) { return n + ' بند مالوش أي سجل في المنظومة، زي «' + shortText(ex.text) + '»'; },
    incomplete: function (n, ex) { return n + ' بند فيه سجل بس ناقص بيانات، زي «' + shortText(ex.text) + '»'; },
    doc_missing: function (n, ex) { return n + ' بند واقف على مستند مش مرفوع في ملف الشركة، زي «' + shortText(ex.text) + '»'; },
    doc_expired: function (n, ex) { return n + ' بند واقف على مستند منتهي، زي «' + shortText(ex.text) + '»'; },
    manual: function (n, ex) { return n + ' بند بيتأكد بالعين ومفيش عليه إثبات مرفوع، زي «' + shortText(ex.text) + '»'; },
    other: function (n) { return n + ' بند ناقص'; }
  };

  var REASON_ACTION = {
    no_record: 'ابدأ بواحد منهم النهاردة — كل سجل بيتعمله بيرفع الرقم على طول.',
    incomplete: 'افتح السجل وكمّل الحقول الناقصة — البند يقفل لوحده.',
    doc_missing: 'ارفع المستند في ملف الشركة، والبند يتحول لمغطى.',
    doc_expired: 'جدّد المستند وارفع الجديد — أسرع بند في التحصيل.',
    manual: 'ارفع صورة أو معاينة من الشاشة — البند يدخل الحساب.',
    other: ''
  };

  function explain(run) {
    var counts = {}, hCount = {}, examples = {};
    run.items.forEach(function (it) {
      if (it.state === STATE.COVERED || it.state === STATE.NA) return;
      var c = classifyFailure(it);
      if (!c) return;
      counts[c] = (counts[c] || 0) + 1;
      if (it.cls === 'H') hCount[c] = (hCount[c] || 0) + 1;
      if (!examples[c] || rank(it.cls) < rank(examples[c].cls)) examples[c] = it;
    });
    var keys = Object.keys(counts);
    if (!keys.length) {
      return { cause: 'none', count: 0, sentence: 'كل بنود القائمة اللي الملف يثبتها مغطاة.', action: '', exampleNo: null };
    }
    keys.sort(function (a, b) {
      return (counts[b] - counts[a]) || ((hCount[b] || 0) - (hCount[a] || 0)) || (rank(examples[a].cls) - rank(examples[b].cls));
    });
    var top = keys[0];
    return {
      cause: top,
      count: counts[top],
      exampleNo: examples[top].no,
      sentence: (REASON_TEXT[top] || REASON_TEXT.other)(counts[top], examples[top]),
      action: REASON_ACTION[top] || '',
      others: keys.slice(1).map(function (k) { return { cause: k, count: counts[k] }; })
    };
  }

  function rank(cls) { return cls === 'H' ? 0 : cls === 'I' ? 1 : 2; }
  function round1(n) { return Math.round(n * 10) / 10; }

  function rollup(items, keyFn) {
    var map = {};
    items.forEach(function (it) {
      var k = keyFn(it) || 'غير محدد';
      var g = map[k] || (map[k] = { key: k, items: 0, scored: 0, covered: 0, gaps: 0, unverifiable: 0, na: 0 });
      g.items++;
      if (it.state === STATE.COVERED) { g.scored++; g.covered++; }
      else if (it.state === STATE.PARTIAL || it.state === STATE.MISSING) { g.scored++; g.gaps++; }
      else if (it.state === STATE.UNVERIFIABLE) g.unverifiable++;
      else if (it.state === STATE.NA) g.na++;
    });
    return Object.keys(map).map(function (k) {
      var g = map[k];
      g.pct = g.scored ? round1(g.covered / g.scored * 100) : null;
      return g;
    }).sort(function (a, b) {
      if (a.pct === null && b.pct === null) return b.gaps - a.gaps;
      if (a.pct === null) return 1;
      if (b.pct === null) return -1;
      return a.pct - b.pct;
    });
  }

  function findChecklist(catalog, id) {
    if (!catalog || !catalog.checklists) return null;
    for (var i = 0; i < catalog.checklists.length; i++) {
      if (catalog.checklists[i].id === id) {
        var cl = catalog.checklists[i];
        if (!cl.authorityName) {
          var a = (catalog.authorities || []).filter(function (x) { return x.id === cl.authority; })[0];
          if (a) cl.authorityName = a.short || a.name;
        }
        return cl;
      }
    }
    return null;
  }

  /* ---------- لقطة ومقارنة ---------- */
  function snapshot(runRes) {
    var states = {};
    runRes.items.forEach(function (it) { states[it.no] = it.state; });
    var cls = {};
    runRes.classes.forEach(function (c) { cls[c.cls] = c.pct; });
    return {
      v: 1, at: runRes.at, checklistId: runRes.checklistId,
      overall: runRes.overall.pct, verdict: runRes.overall.verdict,
      totals: runRes.totals, classes: cls, states: states
    };
  }

  function compare(prev, cur) {
    if (!prev || !cur) return null;
    var improved = [], regressed = [], added = [], dropped = [];
    Object.keys(cur.states || {}).forEach(function (no) {
      var a = prev.states ? prev.states[no] : undefined;
      var b = cur.states[no];
      if (a === undefined) added.push({ no: +no, to: b });
      else if (a !== b) {
        if (rankState(b) > rankState(a)) improved.push({ no: +no, from: a, to: b });
        else regressed.push({ no: +no, from: a, to: b });
      }
    });
    Object.keys(prev.states || {}).forEach(function (no) {
      if (!cur.states || cur.states[no] === undefined) dropped.push({ no: +no });
    });
    return {
      from: prev.at, to: cur.at,
      delta: (cur.overall !== null && prev.overall !== null) ? round1(cur.overall - prev.overall) : null,
      verdict: { from: prev.verdict, to: cur.verdict },
      improved: improved, regressed: regressed, added: added, dropped: dropped
    };
  }

  function dayKey(t) {
    var d = new Date(t);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }

  /* أكبر سبب واحد لتغيّر الرقم بين قياسين: الفئة اللي اتحركت أكتر،
     ولو مفيش فئة اتحركت، عدد البنود اللي اتحسنت أو اتراجعت. */
  function biggestMove(prev, cur, labels) {
    var best = null;
    Object.keys(cur.classes || {}).forEach(function (c) {
      var a = (prev.classes || {})[c], b = cur.classes[c];
      if (a === null || a === undefined || b === null || b === undefined) return;
      var d = round1(b - a);
      if (!best || Math.abs(d) > Math.abs(best.points)) best = { kind: 'class', cls: c, label: labels[c] || c, points: d };
    });
    if (best && Math.abs(best.points) >= 0.5) return best;
    var cmp = compare(prev.snap, cur.snap);
    if (!cmp) return null;
    if (cmp.improved.length || cmp.regressed.length) {
      return { kind: 'items', improved: cmp.improved.length, regressed: cmp.regressed.length };
    }
    return null;
  }

  /* تاريخ الرقم: صف لكل قياس، والرقم والفرق وأكبر تغيير جنبه.
     قائمة بتواريخ — مش رسم بياني لمجرد الرسم. */
  function historyFor(snaps, checklistId, curRun) {
    var rows = (snaps || []).filter(function (s) { return s && s.checklistId === checklistId; })
      .sort(function (a, b) { return new Date(a.at) - new Date(b.at); })
      .map(function (s) {
        return { at: s.at, pct: (s.overall === undefined ? null : s.overall), verdict: s.verdict, classes: s.classes || {}, snap: s };
      });
    var cur = curRun ? snapshot(curRun) : null;
    if (cur) {
      var lastKey = rows.length ? dayKey(rows[rows.length - 1].at) : null;
      if (lastKey !== dayKey(cur.at)) {
        rows.push({ at: cur.at, pct: cur.overall, verdict: cur.verdict, classes: cur.classes || {}, snap: cur, live: true });
      }
    }
    var labels = {};
    ((curRun && curRun.classes) || []).forEach(function (c) { labels[c.cls] = c.label || c.cls; });
    rows.forEach(function (r, i) {
      if (!i) { r.delta = null; r.biggest = null; return; }
      var prev = rows[i - 1];
      r.delta = (r.pct !== null && r.pct !== undefined && prev.pct !== null && prev.pct !== undefined) ? round1(r.pct - prev.pct) : null;
      r.biggest = biggestMove(prev, r, labels);
    });
    return rows.reverse();
  }

  function rankState(s) {
    return s === STATE.COVERED ? 3 : s === STATE.PARTIAL ? 2 : s === STATE.MISSING ? 1 : 0;
  }

  /* ---------- ملخص لكل الجهات ---------- */
  function summary(catalog, data, now) {
    var list = (catalog.checklists || []).filter(function (c) { return c.active !== false; });
    return list.map(function (c) {
      try {
        var r = run({ catalog: catalog, checklistId: c.id, data: data, now: now });
        return {
          checklistId: c.id, authority: c.authority, title: c.title,
          pct: r.overall.pct, verdict: r.overall.verdict,
          gaps: r.gaps.length, unverifiable: r.totals.unverifiable,
          classes: r.classes.map(function (x) { return { cls: x.cls, pct: x.pct, pass: x.pass, viol: x.viol }; })
        };
      } catch (e) {
        return { checklistId: c.id, authority: c.authority, title: c.title, error: String(e && e.message || e) };
      }
    });
  }

  /* ---------- محوّل QMS ----------
     يحوّل بيانات أبلكيشن الجودة الحقيقية (qms_records + docStatus + certs) لسجلات مُطبَّعة.
  */
  function qmsAdapter(input) {
    var records = [];
    var forms = input.forms || [];      // [{code,freq,dept,title}]
    var recs = input.recs || [];        // صفوف qms_records: {kind, rec_key, data, saved_at}
    var docState = input.docState || {}; // code -> {state, expiry, at}
    var certs = input.certs || {};      // code -> {state, expiry, at}

    var byCode = {};
    forms.forEach(function (f) { byCode[f.code] = f; });

    recs.forEach(function (r) {
      if (r.kind !== 'form' && r.kind !== 'forms') return;
      var code = r.rec_key || (r.data && (r.data.code || r.data.form));
      if (!code) return;
      var meta = byCode[code] || {};
      var complete = !(r.data && (r.data.incomplete === true || r.data.status === 'draft'));
      records.push({
        id: r.id || code + '@' + (r.saved_at || ''),
        kind: 'form', code: code,
        at: r.saved_at || (r.data && r.data.date) || null,
        status: (r.data && r.data.status) || 'closed',
        complete: complete,
        label: meta.title || null,
        meta: r.data || null
      });
    });

    Object.keys(docState).forEach(function (code) {
      var d = docState[code];
      records.push({ id: 'doc:' + code, kind: 'doc', code: code, at: d.at || d.expiry || null, status: d.state || 'missing', complete: d.state === 'valid' });
    });

    Object.keys(certs).forEach(function (code) {
      var c = certs[code];
      records.push({ id: 'cert:' + code, kind: 'cert', code: code, at: c.at || c.expiry || null, status: c.state || 'missing', complete: c.state === 'valid' });
    });

    var formFreq = {}, formTitles = {};
    forms.forEach(function (f) { formFreq[f.code] = f.freq; formTitles[f.code] = f.title; });

    return {
      records: records,
      formFreq: formFreq,
      formTitles: formTitles,
      manual: input.manual || {},
      itemNotes: input.itemNotes || {}
    };
  }

  return {
    VERSION: VERSION, STATE: STATE, STATE_LABEL: STATE_LABEL, CLS_LABEL: CLS_LABEL,
    run: run, summary: summary, snapshot: snapshot, compare: compare, historyFor: historyFor,
    evalItem: evalItem, evalBinding: evalBinding, windowFor: windowFor,
    qmsAdapter: qmsAdapter, findChecklist: findChecklist, fmtDate: fmtDate,
    caveatText: caveatText, rollup: rollup, explain: explain
  };
});
