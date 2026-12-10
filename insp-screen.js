/* insp-screen.js — شاشة الجاهزية للتفتيش (واجهة فقط، الحساب في insp-engine.js)
   الاستخدام:
     InspScreen.mount(el, {
       catalog, checklistId, data, company, now,
       snapshots: [],            // لقطات محفوظة (اختياري)
       canEdit: true,            // إظهار أزرار الإثبات اليدوي و«لا ينطبق»
       on: { manual(payload), na(payload), snapshot(snap), openItem(itemNo) }
     })
*/
(function (root) {
  'use strict';
  var E = root.InspEngine || (typeof require === 'function' ? require('./insp-engine.js') : null);

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pctTxt(p) { return p === null || p === undefined ? '—' : (Math.round(p * 10) / 10) + '%'; }
  function say(msg) {
    if (typeof root.toast === 'function') { try { root.toast(msg, 'err'); return; } catch (e) {} }
    try { if (typeof root.alert === 'function') root.alert(msg); } catch (e) {}
  }
  function stLabel(s) { return (E.STATE_LABEL || {})[s] || s; }
  function clsLabel(c) { return (E.CLS_LABEL || {})[c] || c; }
  /* البند اللي إثباته في مخزن على الجهاز بس: حالته «مش قابل للتحقق»، بس
     السبب مش إن مفيش طريق تحقق — السبب إن السيرفر لسه ما بيشوفهوش. عشان
     ما يتلخبطش مع البند اللي مفيش له طريق أصلاً، لافتته بتقول «مستني مزامنة». */
  function isLocalOnly(it) {
    return (it.bindings || []).some(function (b) { return b.localOnly; });
  }
  function itemLabel(it) {
    return (isLocalOnly(it) && it.state === 'unverifiable') ? 'مستني مزامنة' : stLabel(it.state);
  }
  function bindLabel(b) { return (b && b.localOnly) ? 'مستني مزامنة' : stLabel(b && b.state); }

  function checklistOptions(catalog) {
    return (catalog.checklists || []).filter(function (c) { return c.active !== false; });
  }

  function authorityName(catalog, id) {
    var a = (catalog.authorities || []).filter(function (x) { return x.id === id; })[0];
    return a ? (a.short || a.name) : id;
  }

  /* ---------- أجزاء الشاشة ---------- */
  /* أرقام الكارت كله بنفس الشكل: العدّادات تحته لاتينية، فالرقم الكبير كمان */
  function countTxt(n) { return String(n); }

  function heroHTML(run, checklist, ctx) {
    var t = run.totals;
    var vClass = run.overall.verdict;
    var none = !run.totals.scored || run.totals.nothingProven;
    var vText = vClass === 'pass' ? 'مطابق لقاعدة ' + authorityName(ctx.catalog, checklist.authority)
      : vClass === 'fail' ? 'غير مطابق' : (none ? 'لسه ما بدأتش' : 'مش قادر أحكم');
    /* البنود اللي لسه مستنية إثبات بتنزل الرقم، فما ينفعش الشارة تقراها حكم
       على المصنع: كهرماني، وفيه عدد. */
    if (vClass !== 'fail' && t.waiting > 0) {
      vClass = 'incomplete';
      vText = 'مطابق في اللي اتأكد — و' + t.waiting + ' بند لسه محتاج إثبات';
    }
    return '' +
      '<div class="insp-hero">' +
        '<p class="insp-sentence"><b>أكبر سبب للرقم ده:</b> ' + esc((run.reason && run.reason.sentence) || '') +
          ((run.reason && run.reason.action) ? ' ' + esc(run.reason.action) : '') +
          '<span class="insp-sub" style="display:block;margin-top:4px">والرقم ده اللي الملف يثبته النهاردة، مش حكم على الشغل.</span></p>' +
        '<div class="insp-hero-main">' +
          /* الرقم الكبير حكم بالكلام مش نسبة: «٢١ من ٢٤» يتقري على طول،
             و«٦٫٨٪» لوحدها محدش يعرف منها كويس ولا وحش. النسبة بتيجي تحته
             ومعاها اتجاهها: النسبة دي المتثبت من اللي ينطبق، والأعلى أحسن. */
          '<div class="insp-hero-num"><div class="insp-big' + (none ? ' insp-big-txt' : '') + '">' +
            (none ? 'لسه ما اترفعش إثبات' : countTxt(t.covered) + ' من ' + countTxt(t.scored)) + '</div>' +
            '<div class="insp-sub">' + (none
              ? t.unverifiable + ' بند محتاج إثبات — والرقم بيبدأ يتحرك من أول إثبات تسجله'
              : 'بند متثبت من اللي ينطبق' +
                (t.waiting ? '، و' + countTxt(t.waiting) + ' لسه محتاجين إثبات' : '') +
                '<br><b>' + pctTxt(run.overall.pct) + '</b> من البنود اللي تنطبق متثبتة — كل ما النسبة دي تطلع، الجاهزية أحسن') +
            '</div></div>' +
          '<div class="insp-hero-verdict"><span class="insp-verdict ' + vClass + '">' + esc(vText) + '</span>' +
            (run.overall.headline && run.overall.verdict === 'fail' ? '<div class="insp-sub" style="margin-top:10px;line-height:1.7">' + esc(run.overall.headline) + '</div>' : '') +
          '</div>' +
        '</div>' +
        '<div class="insp-counts">' +
          '<div><b>' + t.items + '</b>بند في القائمة</div>' +
          '<div><b>' + t.covered + '</b>مغطى</div>' +
          '<div><b>' + t.partial + '</b>جزئي</div>' +
          '<div><b>' + t.missing + '</b>ناقص</div>' +
          (t.waiting ? '<div><b>' + t.waiting + '</b>مستني إثبات</div>' : '') +
          '<div><b>' + (t.unverifiableOnly || 0) + '</b>مش قابل للتحقق</div>' +
          '<div><b>' + t.na + '</b>لا ينطبق</div>' +
        '</div>' +
        (t.waiting ? '<p class="insp-sub insp-why" style="margin:8px 2px 0">' +
          '<b>' + t.waiting + ' بند لسه مستني إثبات</b> — محسوبين في المقام، عشان الرقم يقول قد إيه من القائمة متثبت، ' +
          'مش قد إيه اتخلص من الجزء اللي ليه إثبات. أول ما ترفع إثبات البند، الرقم يطلع بمقداره.</p>' : '') +
        ((t.unverifiableOnly || 0) ? '<p class="insp-sub insp-why" style="margin:8px 2px 0">' +
          '<b>' + t.unverifiableOnly + ' بند مش قابل للتحقق</b> — مفيش له سجل ولا طريق إثبات في النظام، فمش داخل في المقام.</p>' : '') +
        manualLine(run) +
        localOnlyLine(run) +
      '</div>';
  }

  /* بنود الإثبات اليدوي: مفيش سجل يثبتها، فالرقم عمره ما هيبقى دليل عليها.
     لازم تبان جنب الرقم بالاسم، مش تختفي وراه. */
  function manualLine(run) {
    var t = run.totals || {};
    if (!t.manual) return '';
    var open = (run.items || []).filter(function (it) {
      return it.manual && it.state !== 'covered' && it.state !== 'na';
    });
    if (!open.length) {
      return '<p class="insp-sub insp-why" style="margin:8px 2px 0">' +
        '<b>' + t.manual + ' بند إثبات يدوي اتغطوا كلهم</b> — الإثبات مرفوع عليهم.</p>';
    }
    var names = open.slice(0, 4).map(function (it) { return it.no + ' — ' + it.text; }).join(' · ');
    if (open.length > 4) names += ' · وغيرهم';
    return '<p class="insp-sub insp-why" style="margin:8px 2px 0;border-right:3px solid #f0b429;padding-right:8px">' +
      '<b>' + open.length + ' من ' + t.items + ' بند مش بيتقفلوا غير بإثبات يدوي</b> — ' +
      'الرقم مش بيعتبرهم مكمّلين لحد ما الإثبات يترفع: ' + esc(names) + '</p>';
  }

  /* بند إثباته في مخزن على الجهاز بس: ما ينفعش يتأكد، والسبب في التطبيق مش
     في السجل. بيتقال في سطر واحد جنب الرقم، ومش بيتشال من المقام. */
  function localOnlyLine(run) {
    var items = (run.items || []).filter(function (it) {
      return (it.bindings || []).some(function (b) { return b.localOnly; }) &&
        it.state !== 'covered' && it.state !== 'na';
    });
    if (!items.length) return '';
    var why = '';
    items[0].bindings.forEach(function (b) { if (!why && b.localOnly) why = b.why; });
    var names = items.map(function (it) { return it.no + ' — ' + it.text; }).join(' · ');
    var head = items.length === 1 ? 'بند واحد مستني مزامنة' : countTxt(items.length) + ' بنود مستنية مزامنة';
    return '<p class="insp-sub insp-why" style="margin:8px 2px 0;border-right:3px solid #6b7f9e;padding-right:8px">' +
      '<b>' + head + '</b> — ' + esc(why) +
      '. محسوب في المقام، ومش محتاج منك حاجة. البند: ' + esc(names) + '</p>';
  }

  function classesHTML(run, checklist) {
    var rows = run.classes.map(function (c) {
      var rule = (checklist.scoring && checklist.scoring.cats && checklist.scoring.cats[c.cls]) || { min: 80, maxViol: 0 };
      return '<tr>' +
        '<td data-l="الفئة"><span class="insp-cls ' + c.cls + '">' + c.cls + '</span> ' + esc(c.label) + '</td>' +
        '<td data-l="المحتسب">' + c.scored + ' <span class="insp-rule">من ' + c.items + ' بند</span></td>' +
        '<td data-l="الاستيفاء"><div style="display:flex;align-items:center;gap:8px"><span>' + pctTxt(c.pct) + '</span>' +
          '<span class="insp-bar"><i class="' + (c.pass ? 'pass' : 'fail') + '" style="width:' + (c.pct || 0) + '%"></i></span></div></td>' +
        '<td data-l="مخالفات">' + c.viol + '</td>' +
        '<td data-l="شرط الهيئة" class="insp-rule">' + rule.min + '% وبحد أقصى ' + rule.maxViol + ' مخالفة</td>' +
        '<td data-l="النتيجة">' + (c.pct === null ? '<span class="insp-st unverifiable">مش محتسب</span>'
          : c.pass ? '<span class="insp-st covered">مطابق</span>' : '<span class="insp-st missing">غير مطابق</span>') + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="insp-card"><h3>قاعدة الجهة — كل فئة لوحدها، مش متوسط</h3>' +
      '<div class="insp-tblwrap"><table class="insp-tbl"><thead><tr><th>الفئة</th><th>المحتسب</th><th>الاستيفاء</th><th>مخالفات</th><th>شرط الهيئة</th><th>النتيجة</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div></div>';
  }

  function roleName(ctx, key) {
    var r = (ctx.catalog.roles || {})[key];
    return r || key;
  }

  function ownerHTML(run, ctx) {
    var rows = run.byOwner.map(function (o) {
      return '<tr><td data-l="المسؤول">' + esc(roleName(ctx, o.key)) + '</td>' +
        '<td data-l="الجاهزية">' + (o.pct === null ? '—' : pctTxt(o.pct)) + '</td>' +
        '<td data-l="جاهز من إجمالي">' + o.covered + ' من ' + o.scored + '</td>' +
        '<td data-l="ناقص">' + o.gaps + '</td>' +
        '<td data-l="إثبات يدوي" class="insp-rule">' + o.unverifiable + '</td></tr>';
    }).join('');
    return '<div class="insp-card"><h3>الجاهزية حسب المسؤول</h3>' +
      '<div class="insp-tblwrap"><table class="insp-tbl"><thead><tr><th>المسؤول</th><th>الجاهزية</th><th>جاهز من إجمالي</th><th>ناقص</th><th>إثبات يدوي</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="5" class="insp-empty">مفيش بيانات</td></tr>') + '</tbody></table></div></div>';
  }

  function sectionHTML(run, checklist) {
    var title = {};
    (checklist.sections || []).forEach(function (s) { title[s.id] = s.title; });
    var rows = run.bySection.map(function (s) {
      return '<tr><td data-l="القسم">' + esc(title[s.key] || s.key) + '</td>' +
        '<td data-l="الجاهزية">' + (s.pct === null ? '—' : pctTxt(s.pct)) + '</td>' +
        '<td data-l="جاهز من إجمالي">' + s.covered + ' من ' + s.scored + '</td><td data-l="ناقص">' + s.gaps + '</td></tr>';
    }).join('');
    return '<div class="insp-card"><h3>الجاهزية حسب قسم القائمة</h3>' +
      '<div class="insp-tblwrap"><table class="insp-tbl"><thead><tr><th>القسم</th><th>الجاهزية</th><th>جاهز من إجمالي</th><th>ناقص</th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }

  /* المرفق بيتصغّر على الجهاز قبل الرفع، وبعدين بيروح الباكِت وصف الإثبات بياخد المسار بس.
     الباكِت بياخد لحد 10 م.ب، فالسقف بعد الضغط 2.5 م.ب — صورة موبايل واضحة للمفتش
     ومن غير ما تتملّي مساحة الجهاز. */
  var MAXW = 1600, MAXBYTES = 2500000, PDFMAX = 8000000;
  function mb(n) { return (Math.round((n || 0) / 104857.6) / 10) + ' م.ب'; }
  function shrinkFile(file, cb) {
    if (!file) return cb(null);
    var base = (file.name || 'photo').replace(/\.[^.]+$/, '');
    if (file.type === 'application/pdf') {
      if (file.size > PDFMAX) return cb({ error: 'ملف الـ PDF ' + mb(file.size) + ' والحد 8 م.ب، فالملف ما اترفعش والبند ما اتسجلش عليه حاجة. صوّر الصفحة اللي تهمك بالموبايل (الصورة بتتضغط لوحدها) أو ارفع نسخة أصغر من 8 م.ب.' });
      return cb({ name: base + '.pdf', type: 'application/pdf', blob: file });
    }
    if (file.type.indexOf('image/') !== 0) return cb({ error: 'الملف اللي اخترته (' + (file.type || 'نوع مش معروف') + ') مش صورة ولا PDF، فما اترفعش. اختار صورة من الكاميرا أو ملف PDF.' });
    var img = new Image();
    var url = URL.createObjectURL(file);
    img.onload = function () {
      var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
      var k = w > MAXW ? MAXW / w : 1;
      var cv = document.createElement('canvas');
      cv.width = Math.round(w * k); cv.height = Math.round(h * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      var name = base + '.jpg';
      var toBlob = function (q, done) {
        if (cv.toBlob) cv.toBlob(function (b) { done(b); }, 'image/jpeg', q);
        else {
          try {
            var d = cv.toDataURL('image/jpeg', q), bin = atob(d.split(',')[1]), arr = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
            done(new Blob([arr], { type: 'image/jpeg' }));
          } catch (e) { done(null); }
        }
      };
      toBlob(0.82, function (b) {
        if (!b) return cb({ error: 'مش قادر أضغط الصورة. جرّب صورة تانية.' });
        if (b.size <= MAXBYTES) return cb({ name: name, type: 'image/jpeg', blob: b });
        toBlob(0.6, function (b2) {
          if (b2 && b2.size <= MAXBYTES) return cb({ name: name, type: 'image/jpeg', blob: b2 });
          cb({ error: 'الصورة لسه ' + mb(b2 ? b2.size : b.size) + ' بعد الضغط والحد 2.5 م.ب، فما اترفعتش. صوّر من مسافة أقرب شوية أو اختار صورة أصغر.' });
        });
      });
    };
    img.onerror = function () { URL.revokeObjectURL(url); cb({ error: 'مش قادر أفتح الصورة.' }); };
    img.src = url;
  }

  /* مرفق الإثبات المحفوظ للبند (لو موجود) */
  function evFileOf(ctx, id, no) {
    var m = (ctx.data && ctx.data.manual) || {};
    var e = m[id + ':' + no];
    return (e && e.file) ? e.file : null;
  }

  function fileBtn(f) {
    if (!f || !f.path) return '';
    return '<button class="insp-btn sm ghost" data-act="evfile" data-path="' + esc(f.path) + '"' +
      ' title="' + esc(f.name || '') + '">عرض المرفق</button>';
  }

  /* مرفق فشل رفعه: لازم يتقال، مش يختفي. الفشل مش إثبات، فمش بيتحفظ
     في صفوف الإثبات — بيتسجل في خريطة الفشل لوحدها. */
  function evErrOf(ctx, id, no) {
    var k = id + ':' + no;
    var e = ((ctx.data && ctx.data.manual) || {})[k];
    if (e && e.fileError) return true;
    return !!((ctx.data && ctx.data.fails) || {})[k];
  }

  function evCell(ctx, id, no) {
    var f = evFileOf(ctx, id, no);
    var e = ((ctx.data && ctx.data.manual) || {})[id + ':' + no];
    var badge = (e && e.covers && e.covers.length > 1)
      ? '<span class="insp-docbadge">مستند مشترك بيغطي ' + e.covers.length + ' بند</span>' : '';
    if (f && f.path) return '<div style="margin-top:6px">' + fileBtn(f) + badge + '</div>';
    if (evErrOf(ctx, id, no)) return '<div class="insp-sub" style="margin-top:6px;color:#b42318">المرفق ما اترفعش — البند لسه مفتوح ومش محتسب. ارفع الصورة تاني.</div>';
    return '';
  }

  function gapHTML(it, ctx, run) {
    var cl = it.cls;
    var owner = it.owner;
        return '<div class="insp-gap" data-item="' + it.no + '">' +
      '<div class="insp-no">' + esc(it.docNo || it.no) + '<br><span class="insp-cls ' + cl + '">' + cl + '</span></div>' +
      '<div><div class="insp-txt">' + esc(it.text) + '</div>' +
        '<div class="insp-why">' + esc((it.missingWhat && it.missingWhat[0]) || it.note || '') + '</div>' +
        '<div class="insp-close">إزاي يتقفل: ' + esc(it.close || '') + '</div>' +
      '</div>' +
      '<div style="text-align:left"><span class="insp-owner">' + esc(roleName(ctx, owner)) + '</span>' +
        '<div style="margin-top:8px"><span class="insp-st ' + it.state + '">' + esc(itemLabel(it)) + '</span></div>' +
        (ctx.canEdit ? '<div style="margin-top:8px"><button class="insp-btn sm" data-act="ev" data-no="' + it.no + '">إثبات يدوي</button> ' +
          '<button class="insp-btn sm ghost" data-act="na" data-no="' + it.no + '">لا ينطبق</button></div>' : '') +
        repairCell(it, ctx) +
        editLine(it) +
        evCell(ctx, run.checklistId || ctx.checklistId, it.no) +
      '</div>' +
    '</div>';
  }

  function itemsHTML(run, ctx, checklist) {
    var secs = checklist.sections || [];
    var bySec = {};
    run.items.forEach(function (it) {
      var k = it.sec || 'عام';
      (bySec[k] = bySec[k] || []).push(it);
    });
    var html = '';
    secs.forEach(function (s) {
      var list = bySec[s.id] || [];
      if (!list.length) return;
      html += '<details class="insp-details"><summary>' + esc(s.title) + ' — ' + list.length + ' بند ' +
        '<span class="insp-rule">(' + esc(s.ref || '') + ')</span></summary>';
      list.forEach(function (it) {
        html += '<div class="insp-item"><div><span class="insp-cls ' + it.cls + '">' + it.cls + '</span> ' +
          '<span class="insp-no" style="color:#98a2b3">' + esc(it.docNo || it.no) + '</span></div>' +
          '<div><div class="insp-b">' + esc(it.text) + '</div>' +
          '<div class="insp-ev">' + it.bindings.map(function (b) {
            return esc(b.desc) + ' → <b>' + esc(bindLabel(b)) + '</b>' + (b.why ? ' (' + esc(b.why) + ')' : '') +
              (b.pendingLocal ? ' <span style="color:#b54708">· الإثبات على الجهاز ده ولسه ما اترفعش للسجل العام</span>' : '');
          }).join('<br>') + '</div>' +
          (ctx.canEdit ? '<div style="margin-top:6px"><button class="insp-btn sm" data-act="ev" data-no="' + it.no + '">إثبات يدوي</button> ' +
            '<button class="insp-btn sm ghost" data-act="na" data-no="' + it.no + '">لا ينطبق</button></div>' : '') +
          repairCell(it, ctx) +
          editLine(it) +
          evCell(ctx, checklist.id, it.no) +
          '</div></div>';
      });
      html += '</details>';
    });
    if (bySec['عام']) {
      html += '<div class="insp-card"><h3>بنود مش تابعة لقسم</h3></div>';
    }
    return html;
  }

  /* سطر تحت التاريخ يقول الحقيقة: اترفعت للسيرفر ولا لسه على الجهاز.
     الرقم اللي على الجهاز بس مش تاريخ للشركة — لازم يبان. */
  function histNote(snaps) {
    var pend = (snaps || []).filter(function (s) { return s && s.pending; }).length;
    var base = 'الرقم بيتسجل لوحده مرة كل يوم لكل قائمة، وبضغطة «حفظ لقطة» كمان، والقياس النهارده هو الرقم اللي فوق. ';
    if (!pend) return base + 'التاريخ محفوظ على السيرفر وعلى الجهاز، وبيوصل على أي جهاز بيدخل بنفس الحساب.';
    return base + (pend === 1 ? 'لقطة واحدة لسه ما اترفعتش للسيرفر' : pend + ' لقطات لسه ما اترفعتوش للسيرفر') +
      ' — بتترفع لوحدها أول ما الشبكة ترجع.';
  }

  /* تاريخ الرقم: قائمة بتواريخ، والرقم جنب كل تاريخ، وأكبر تغيير حصل قبله.
     من غير رسم بياني — اللي بيسأل «الرقم كان كام الشهر اللي فات وليه اتغير» بيلاقي الجواب هنا. */
  function histHTML(run, ctx) {
    var snaps = ctx.snapshots || [];
    var rows = E.historyFor(snaps, run.checklistId, run);
    var head = '<div class="insp-card"><h3>تاريخ الرقم</h3>';
    if (!rows.length || (rows.length === 1 && rows[0].live && !snaps.length)) {
      return head + '<div class="insp-empty">مفيش تاريخ لسه. الرقم بيتسجل مرة كل يوم أول ما الشاشة تتفتح، وأي وقت تحب تسجله بضغطة اضغط «حفظ لقطة».</div></div>';
    }
    var num = function (r) {
      if (r.pct === null || r.pct === undefined) return 'لسه ما اترفعش إثبات';
      return pctTxt(r.pct);
    };
    var verdict = function (r) {
      if (r.pct === null || r.pct === undefined) return 'لسه ما بدأتش';
      return r.verdict === 'pass' ? 'مطابق' : r.verdict === 'fail' ? 'غير مطابق' : 'غير مكتمل';
    };
    var change = function (r) {
      if (r.delta === null) return '<span class="insp-sub">أول قياس</span>';
      var cls = r.delta > 0 ? 'insp-up' : r.delta < 0 ? 'insp-down' : '';
      var head = '<b class="' + cls + '">' + (r.delta > 0 ? '+' : '') + r.delta + ' نقطة</b>';
      var b = r.biggest, why = 'الرقم زي ما هو';
      if (b && b.kind === 'class') why = 'أكتر حاجة اتحركت: ' + b.label + ' ' + (b.points > 0 ? '+' : '') + b.points + ' نقطة';
      else if (b && b.kind === 'items') {
        var parts = [];
        if (b.improved) parts.push(b.improved + ' بند اتحسن');
        if (b.regressed) parts.push(b.regressed + ' بند اتراجع');
        why = parts.join(' · ') || why;
      }
      return '<div>' + head + '</div><div class="insp-sub">' + esc(why) + '</div>';
    };
    var body = rows.map(function (r) {
      var day = new Date(r.at).toLocaleDateString('ar-EG');
      return '<tr>' +
        '<td data-l="اليوم">' + esc(day) + (r.live ? ' <span class="insp-sub">(النهارده)</span>' : '') + '</td>' +
        '<td data-l="الرقم">' + esc(num(r)) + '</td>' +
        '<td data-l="الحكم">' + esc(verdict(r)) + '</td>' +
        '<td data-l="أكبر تغيير">' + change(r) + '</td></tr>';
    }).join('');
    return head +
      '<div class="insp-tblwrap"><table class="insp-tbl"><thead><tr><th>اليوم</th><th>الرقم</th><th>الحكم</th><th>أكبر تغيير</th></tr></thead><tbody>' +
      body + '</tbody></table></div>' +
      '<div class="insp-note">' + histNote(snaps) + '</div>' +
      '</div>';
  }

  /* ---------- الشاشة كاملة ---------- */
  function render(el, ctx) {
    /* كل رسم بيقرا البيانات من مكانها الحالي، مش من نسخة اتقفلت وقت الفتح.
       ده اللي بيخلي الرقم يتحرك أول ما الإثبات يتسجل، ومن غير reload. */
    if (typeof ctx.reload === 'function') {
      try { var freshData = ctx.reload(); if (freshData) ctx.data = freshData; } catch (e) {}
    }
    var catalog = ctx.catalog;
    var list = checklistOptions(catalog);
    var id = ctx.checklistId || (list[0] && list[0].id);
    var checklist = E.findChecklist(catalog, id);
    var run = E.run({ catalog: catalog, checklistId: id, data: ctx.data, now: ctx.now });

    var chips = list.map(function (c) {
      return '<button class="insp-chip" data-act="cl" data-id="' + esc(c.id) + '" aria-pressed="' + (c.id === id) + '">' +
        esc(authorityName(catalog, c.authority)) + ' — ' + esc(c.title) +
        '<span class="insp-mini">' + (c.items || []).length + ' بند</span></button>';
    }).join('');

    var html = '' +
      '<div class="insp-wrap">' +
        '<div class="insp-h insp-noprint">' +
          '<div><h2>الجاهزية للتفتيش</h2>' +
            '<div class="insp-sub">' + esc(ctx.company || '') + ' · ' + esc(checklist.code || '') + ' · إصدار ' + esc(checklist.edition || '01') +
            ' · آخر حساب ' + esc(new Date(run.at).toLocaleString('ar-EG')) + '</div></div>' +
          '<div class="insp-toolbar">' +
            '<button class="insp-btn primary" data-act="print">اطبع ملف التفتيش</button>' +
            (ctx.canEdit ? '<button class="insp-btn" data-act="doc">مستند بيغطي بنود</button>' : '') +
            '<button class="insp-btn" data-act="snap">حفظ لقطة</button>' +
            '<button class="insp-btn" data-act="csv">تصدير CSV</button>' +
          '</div>' +
        '</div>' +
        (ctx._printedNoLogo && !ctx.logo
          ? '<div class="insp-note insp-noprint" style="color:#b54708;margin:-2px 0 10px">' +
            'الملف طلع بالاسم من غير علامة لأن لوجو الشركة مش مرفوع. ارفعه من «بيانات الشركة» وهيظهر في رأس الملف تلقائياً.' +
            '</div>' : '') +
        '<div class="insp-chips insp-noprint">' + chips + '</div>' +
        (ctx.banner ? '<div class="insp-banner">' + esc(ctx.banner) + '</div>' : '') +
        (ctx.notice ? '<div class="insp-banner" style="border-color:#fda29b;background:#fef3f2;color:#b42318">' +
          esc(ctx.notice) + '</div>' : '') +
        (ctx.data && ctx.data.stalePending
          ? '<div class="insp-banner" style="border-color:#f0b429;background:#fffaeb">' +
            '<b>' + ctx.data.stalePending + ' إثبات</b> متسجل على الجهاز ده ولسه ما وصلش للسجل العام من أكتر من يوم. ' +
            'افتح الشاشة والنت شغال عشان يترفع — لحد ما يترفع، الإثبات موجود هنا بس ومش باين لحد تاني.' +
            '</div>' : '') +
        heroHTML(run, checklist, ctx) +
        histHTML(run, ctx) +
        '<div class="insp-grid">' + classesHTML(run, checklist) + ownerHTML(run, ctx) + '</div>' +
        sectionHTML(run, checklist) +
        '<div class="insp-card"><h3>الناقص — الحرج الأول، ومين مسؤول، وإزاي يتقفل</h3>' +
          (run.gaps.length ? run.gaps.map(function (it) { return gapHTML(it, ctx, run); }).join('')
            : '<div class="insp-empty">مفيش بنود ناقصة في القائمة دي 👌</div>') +
        '</div>' +
        '<div class="insp-card"><h3>كل البنود بقسمها ودليلها</h3>' + itemsHTML(run, ctx, checklist) +
          '<div class="insp-note">' + esc(catalog.caveat || '') + '</div>' +
        '</div>' +
      '</div>';

    el.innerHTML = html;
    wire(el, ctx, id, run);
    return run;
  }

  function wire(el, ctx, id, run) {
    el.querySelectorAll('[data-act]').forEach(function (b) {
      b.addEventListener('click', function () {
        var act = b.getAttribute('data-act');
        if (act === 'cl') { ctx.checklistId = b.getAttribute('data-id'); render(el, ctx); return; }
        if (act === 'print') {
          if (!root.InspPrint) { root.print(); return; }
          var afterPrint = function () { if (!ctx.logo) { ctx._printedNoLogo = true; render(el, ctx); } };
          /* صور الإثبات بتتحوّل data URL وقت الطباعة بس (مش متخزنة على الجهاز) */
          if (root.InspQms && root.InspQms.filesFor) {
            ctx.filesFor = function (cid) { return root.InspQms.filesFor(cid); };
          }
          root.InspPrint.print(ctx, id, afterPrint);
          return;
        }
        if (act === 'doc') { openDocDialog(el, ctx, id, run); return; }
        if (act === 'snap') {
          var snap = E.snapshot(run);
          ctx.snapshots = (ctx.snapshots || []).concat([snap]);
          if (ctx.on && ctx.on.snapshot) ctx.on.snapshot(snap);
          render(el, ctx);
          return;
        }
        if (act === 'csv') { if (root.InspPrint) root.InspPrint.csv(run); return; }
        if (act === 'evfile') {
          var fp = b.getAttribute('data-path');
          if (ctx.on && ctx.on.file) { ctx.on.file(fp); return; }
          if (root.InspQms && root.InspQms.openFile) {
            var pr = root.InspQms.openFile(fp);
            if (pr && pr.then) pr.then(function (u) {
              if (!u) say('مش قادر أفتح المرفق دلوقتي. جرّب تاني والنت شغال.');
            });
          }
          return;
        }
        if (act === 'repair') {
          openRepairDialog(el, ctx, {
            store: b.getAttribute('data-store'),
            id: b.getAttribute('data-id'),
            missing: (b.getAttribute('data-missing') || '').split(',').filter(Boolean)
          });
          return;
        }
        if (act === 'ev' || act === 'na') {
          var no = +b.getAttribute('data-no');
          var item = run.items.filter(function (x) { return x.no === no; })[0];
          openDialog(el, ctx, id, item, act === 'na');
        }
      });
    });
  }

  /* مستند واحد بيغطي بنود: المفتاح إن الورقة تترفع مرة واحدة وتتعلّم على البنود اللي بتغطيها. */
  function openDocDialog(el, ctx, id, run) {
    var checklist = E.findChecklist(ctx.catalog, id);
    var secTitle = {};
    (checklist.sections || []).forEach(function (s) { secTitle[s.id] = s.title; });
    var bySec = {}, order = [];
    run.items.forEach(function (it) {
      var k = it.sec || 'عام';
      if (!bySec[k]) { bySec[k] = []; order.push(k); }
      bySec[k].push(it);
    });
    var rowsHtml = '';
    order.forEach(function (sec) {
      rowsHtml += '<div class="insp-docsec" data-sec="1">' + esc(secTitle[sec] || sec) + '</div>';
      bySec[sec].forEach(function (it) {
        rowsHtml += '<label class="insp-docrow" data-txt="' + esc((it.docNo || it.no) + ' ' + it.text) + '">' +
          '<input type="checkbox" value="' + it.no + '">' +
          '<span><b>' + esc(it.docNo || it.no) + '</b> — ' + esc(it.text) + '</span></label>';
      });
    });
    var dlg = root.document.createElement('div');
    dlg.className = 'insp-dlg';
    dlg.innerHTML = '<div class="insp-dlg-in">' +
      '<h4>مستند واحد بيغطي بنود</h4>' +
      '<div class="insp-sub" style="margin-bottom:6px">شهادة مقاومة حريق أو عقد مكافحة حشرات أو تقرير معاينة: ارفعه مرة واحدة وعلّم البنود اللي بيغطيها.</div>' +
      '<label>المستند (صورة أو PDF)</label><input id="insp-doc-file" type="file" accept="image/*,application/pdf">' +
      '<label>نوع المستند</label><input id="insp-doc-kind" placeholder="شهادة / عقد / تقرير معاينة">' +
      '<label>رقم المستند أو تاريخه</label><input id="insp-doc-no" placeholder="مثال: شهادة 2026/118 — سارية لحد 2027/3">' +
      '<label>اللي أثبته</label><input id="insp-doc-by" placeholder="الاسم">' +
      '<label>البنود اللي المستند بيغطيها</label>' +
      '<input id="insp-doc-search" placeholder="دوّر برقم البند أو بكلمة منه">' +
      '<div class="insp-doclist" id="insp-doc-list">' + rowsHtml + '</div>' +
      '<div class="insp-doccount" id="insp-doc-count">مختار: 0 بند</div>' +
      '<div class="insp-sub" id="insp-doc-msg" style="margin-top:6px"></div>' +
      '<div class="insp-dlg-act">' +
        '<button class="insp-btn primary" data-ok="1">تأكيد</button>' +
        '<button class="insp-btn ghost" data-cancel="1">إلغاء</button>' +
      '</div></div>';
    el.appendChild(dlg);
    var list = dlg.querySelector('#insp-doc-list');
    var count = function () {
      var n = list.querySelectorAll('input:checked').length;
      dlg.querySelector('#insp-doc-count').textContent = 'مختار: ' + n + ' بند';
      return n;
    };
    list.addEventListener('change', count);
    dlg.querySelector('#insp-doc-search').addEventListener('input', function () {
      var q = String(this.value || '').trim();
      var kids = list.children, sec = null;
      for (var i = 0; i < kids.length; i++) {
        var k = kids[i];
        if (k.getAttribute('data-sec')) { sec = k; k.style.display = q ? 'none' : ''; continue; }
        var hit = !q || (k.getAttribute('data-txt') || '').indexOf(q) >= 0;
        k.style.display = hit ? '' : 'none';
        if (hit && sec) sec.style.display = '';
      }
    });
    dlg.querySelector('[data-cancel]').addEventListener('click', function () { dlg.remove(); });
    dlg.querySelector('[data-ok]').addEventListener('click', function () {
      var okBtn = dlg.querySelector('[data-ok]');
      var msg = dlg.querySelector('#insp-doc-msg');
      var fi = dlg.querySelector('#insp-doc-file');
      var nos = [].map.call(list.querySelectorAll('input:checked'), function (x) { return +x.value; });
      if (!fi || !fi.files || !fi.files[0]) { msg.textContent = 'اختار المستند الأول.'; msg.style.color = '#b42318'; return; }
      if (!nos.length) { msg.textContent = 'علّم بند واحد على الأقل.'; msg.style.color = '#b42318'; return; }
      okBtn.disabled = true;
      okBtn.textContent = 'بضغط المستند…';
      shrinkFile(fi.files[0], function (res) {
        if (!res) { dlg.remove(); render(el, ctx); return; }
        if (res.error) {
          msg.textContent = res.error; msg.style.color = '#b42318';
          okBtn.disabled = false; okBtn.textContent = 'تأكيد';
          if (ctx.on && ctx.on.reject) ctx.on.reject(res.error);
          return;
        }
        okBtn.textContent = 'برفع المستند…';
        var docNo = (dlg.querySelector('#insp-doc-no') || {}).value || '';
        var payload = {
          checklistId: id, itemNos: nos, file: res,
          kind: (dlg.querySelector('#insp-doc-kind') || {}).value || '',
          docNo: docNo,
          by: (dlg.querySelector('#insp-doc-by') || {}).value || '',
          note: docNo
        };
        var done = function () { dlg.remove(); render(el, ctx); };
        var pr = (ctx.on && ctx.on.doc) ? ctx.on.doc(payload) : null;
        if (pr && pr.then) pr.then(done, done); else done();
      });
    });
  }

  /* ---------- استكمال سجل ناقص ----------
     السجل الناقص ما يفضلش إشارة حمراء من غير طريق: الزر بيقول ناقص إيه،
     وبيفتح الحقول، ولازم اسم اللي عدّل — والتعديل بيتسجل باسمه. */
  var REPAIR_LABEL = {
    date: 'التاريخ', by: 'اللي عمله', who: 'اللي اتدرب', items: 'بنود الفحص',
    course: 'الموضوع', type: 'النوع', person: 'الشخص', action: 'الإجراء اللي اتاخد',
    participants: 'المشاركين', report: 'نتيجة التجربة', end: 'وقت الانتهاء',
    eqName: 'اسم المعدة', eqId: 'كود المعدة'
  };

  function repairTarget(it) {
    var b = (it.bindings || []).filter(function (x) { return x && x.recId && x.missing && x.missing.length; })[0];
    return b || null;
  }

  /* سطر واحد يقول إن السجل اتعدّل ومين عدّله — من غير ما حد يفتح سجل تغييرات */
  function editLine(it) {
    var b = (it.bindings || []).filter(function (x) { return x && x.edited; })[0];
    if (!b) return '';
    return '<div class="insp-sub" style="margin-top:4px;color:#475467">' + esc(b.edited.text || '') + '</div>';
  }

  function repairCell(it, ctx) {
    if (!ctx.on || !ctx.on.repair) return '';
    var b = repairTarget(it);
    if (!b) return '';
    var names = b.missing.map(function (k) { return REPAIR_LABEL[k] || k; }).join('، ');
    return '<div class="insp-sub" style="margin-top:6px;color:#b54708">ناقص في السجل: ' + esc(names) + '</div>' +
      '<div style="margin-top:6px"><button class="insp-btn sm" data-act="repair" data-store="' + esc(b.store || '') +
      '" data-id="' + esc(b.recId) + '" data-missing="' + esc(b.missing.join(',')) + '">استكمال السجل</button></div>';
  }

  function openRepairDialog(el, ctx, tgt) {
    var dlg = document.createElement('div');
    dlg.className = 'insp-dlg';
    var fields = (tgt.missing || []).map(function (k) {
      return '<label>' + esc(REPAIR_LABEL[k] || k) + '</label>' +
        '<input data-f="' + esc(k) + '" placeholder="' + esc(REPAIR_LABEL[k] || k) + '">';
    }).join('');
    dlg.innerHTML = '<div class="insp-dlg-in">' +
      '<h4>استكمال السجل الناقص</h4>' +
      '<div class="insp-sub" style="margin-bottom:8px">املأ اللي ناقص، واكتب اسمك. التعديل بيتسجل باسمك ووقته وإيه اللي اتغير.</div>' +
      fields +
      '<label>اسم اللي عدّل</label><input id="insp-repair-by" placeholder="اسمك أنت">' +
      '<div class="insp-sub" id="insp-repair-msg" style="margin-top:6px">اكتب اسمك أنت — اللي بيكمّل السجل مش بالضرورة صاحب الحساب. من غير اسم، التعديل ما بيتحفظش.</div>' +
      '<div class="insp-dlg-act">' +
        '<button class="insp-btn primary" data-ok="1">حفظ التعديل</button>' +
        '<button class="insp-btn ghost" data-cancel="1">إلغاء</button>' +
      '</div></div>';
    el.appendChild(dlg);
    dlg.querySelector('[data-cancel]').addEventListener('click', function () { dlg.remove(); });
    dlg.querySelector('[data-ok]').addEventListener('click', function () {
      var okBtn = dlg.querySelector('[data-ok]');
      var msg = dlg.querySelector('#insp-repair-msg');
      var by = ((dlg.querySelector('#insp-repair-by') || {}).value || '').trim();
      if (!by) { msg.textContent = 'اكتب اسمك الأول — التعديل من غير اسم ما بيتقبلش.'; msg.style.color = '#b42318'; return; }
      var values = {};
      dlg.querySelectorAll('[data-f]').forEach(function (inp) {
        var v = (inp.value || '').trim();
        if (v) values[inp.getAttribute('data-f')] = v;
      });
      if (!Object.keys(values).length) { msg.textContent = 'مفيش حقل اتغير.'; msg.style.color = '#b42318'; return; }
      okBtn.disabled = true; okBtn.textContent = 'بيحفظ…';
      var pr = ctx.on.repair({ store: tgt.store, id: tgt.id, values: values, by: by });
      var done = function (r) {
        if (r && r.ok === false) {
          msg.textContent = r.err || 'التعديل ما اتحفظش.';
          msg.style.color = '#b42318';
          okBtn.disabled = false; okBtn.textContent = 'حفظ التعديل';
          return;
        }
        dlg.remove();
        render(el, ctx);
      };
      if (pr && pr.then) pr.then(done, function () { done({ ok: false, err: 'التعديل ما اتحفظش.' }); }); else done(pr);
    });
  }

  function openDialog(el, ctx, id, item, isNA) {
    var dlg = document.createElement('div');
    dlg.className = 'insp-dlg';
    dlg.innerHTML = '<div class="insp-dlg-in">' +
      '<h4>' + (isNA ? 'البند لا ينطبق' : 'إثبات يدوي للبند') + ' ' + item.no + '</h4>' +
      '<div class="insp-sub" style="margin-bottom:8px">' + esc(item.text) + '</div>' +
      (isNA
        ? '<label>ليه مش منطبق؟</label><textarea id="insp-why" placeholder="مثال: المنشأة مش بتستخدم دورات مياه مشتركة..."></textarea>'
        : '<label>نوع الإثبات</label><input id="insp-kind" placeholder="صورة / معاينة / مستند مرفوع">' +
          '<label>الوصف أو رقم المرفق</label><textarea id="insp-note" placeholder="وصف قصير للإثبات ورقم المستند"></textarea>' +
          '<label>اللي أثبته</label><input id="insp-by" placeholder="الاسم">' +
          '<label>مرفق الإثبات (صورة أو PDF)</label>' +
          '<input id="insp-file" type="file" accept="image/*,application/pdf">' +
          '<div class="insp-sub" id="insp-file-msg" style="margin-top:4px">الصورة هي الإثبات. من غير مرفق، البند بيفضل كلام. الصور بتتضغط تلقائياً لحد 1600 بكسل عرض و2.5 م.ب، والـ PDF لحد 8 م.ب.</div>') +
      '<div class="insp-dlg-act">' +
        '<button class="insp-btn primary" data-ok="1">تأكيد</button>' +
        '<button class="insp-btn ghost" data-cancel="1">إلغاء</button>' +
      '</div></div>';
    el.appendChild(dlg);
    dlg.querySelector('[data-cancel]').addEventListener('click', function () { dlg.remove(); });
    dlg.querySelector('[data-ok]').addEventListener('click', function () {
      var okBtn = dlg.querySelector('[data-ok]');
      var payload = { checklistId: id, itemNo: item.no };
      if (isNA) {
        payload.na = true;
        payload.why = (dlg.querySelector('#insp-why') || {}).value || '';
        if (ctx.on && ctx.on.na) ctx.on.na(payload);
      } else {
        payload.verified = true;
        payload.kind = (dlg.querySelector('#insp-kind') || {}).value || '';
        payload.note = (dlg.querySelector('#insp-note') || {}).value || '';
        payload.by = (dlg.querySelector('#insp-by') || {}).value || '';
        var fi = dlg.querySelector('#insp-file');
        if (fi && fi.files && fi.files[0]) {
          if (okBtn) { okBtn.disabled = true; okBtn.textContent = 'بضغط المرفق…'; }
          return shrinkFile(fi.files[0], function (res) {
            if (!res) { dlg.remove(); render(el, ctx); return; }
            if (res.error) {
              var msg = dlg.querySelector('#insp-file-msg');
              if (msg) { msg.textContent = res.error; msg.style.color = '#b42318'; }
              if (okBtn) { okBtn.disabled = false; okBtn.textContent = 'تأكيد'; }
              /* الرفض لازم يفضل مكتوب على الشاشة كمان، مش جوه نافذة بتتقفل */
              if (ctx.on && ctx.on.reject) ctx.on.reject(res.error);
              return;
            }
            payload.file = res;
            if (okBtn) okBtn.textContent = 'برفع المرفق…';
            var done = function () { dlg.remove(); render(el, ctx); };
            var pr = (ctx.on && ctx.on.manual) ? ctx.on.manual(payload) : null;
            if (pr && pr.then) pr.then(done, done); else done();
          });
        }
        if (ctx.on && ctx.on.manual) ctx.on.manual(payload);
      }
      dlg.remove();
      render(el, ctx);
    });
  }

  function mount(el, ctx) {
    ctx = ctx || {};
    if (!ctx.catalog) throw new Error('InspScreen: لازم كتالوج');
    render(el, ctx);
    return {
      refresh: function (patch) { if (patch) { for (var k in patch) ctx[k] = patch[k]; } render(el, ctx); },
      getRun: function () { return E.run({ catalog: ctx.catalog, checklistId: ctx.checklistId, data: ctx.data, now: ctx.now }); }
    };
  }

  root.InspScreen = { mount: mount, render: render, esc: esc, pctTxt: pctTxt };
})(typeof window !== 'undefined' ? window : globalThis);
