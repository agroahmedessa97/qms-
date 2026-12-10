/* insp-editor.js — شاشة التحرير: جهات وقوائم وبنود واستيراد CSV وفحص قبل النشر.
   بتشتغل على نفس شكل الكتالوج اللي المحرك بيفهمه. مفيش أي كود جديد لما تضيف جهة. */
(function (root) {
  'use strict';
  var E = root.InspEngine;

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  var ROLE_LABEL = { qa: 'مدير الجودة', qc: 'مراقب الجودة', prod: 'الإنتاج', maint: 'الصيانة والهندسة', sn: 'النظافة والمكافحة', hr: 'الموارد البشرية', wh: 'المخازن والنقل', pu: 'المشتريات', lab: 'المعمل', safety: 'السلامة والصحة المهنية', top: 'الإدارة العليا' };

  function bindText(ev) {
    return (ev || []).map(function (b) {
      if (b.kind === 'manual') return 'M';
      return (b.kind === 'form' ? 'F:' : 'D:') + b.code;
    }).join(' ');
  }

  function parseBind(txt) {
    var out = [];
    String(txt || '').split(/[\s,،]+/).forEach(function (p) {
      if (!p) return;
      var s = p.trim().toUpperCase();
      if (s === 'M' || s === 'يدوي') out.push({ kind: 'manual', label: 'إثبات يدوي: صورة أو معاينة أو مستند مرفوع' });
      else if (s.indexOf('F:') === 0) out.push({ kind: 'form', code: s.slice(2), window: 'period' });
      else if (s.indexOf('D:') === 0) out.push({ kind: 'doc', code: s.slice(2) });
      else if (/^(QA|QC|PR|SN|WH|HR|MT|TR|PU|LB|TM|HS|SL|DC|LM|LC|LE|LP|LI)-F\d+/.test(s)) out.push({ kind: 'form', code: s, window: 'period' });
      else if (/^DOC-\d+/.test(s)) out.push({ kind: 'doc', code: s });
    });
    return out;
  }

  /* ---------- فحص النشر ---------- */
  function validate(cat, opts) {
    var formCodes = (opts && opts.formCodes) || {};
    var docCodes = (opts && opts.docCodes) || {};
    var errs = [], warns = [];
    if (!cat.authorities || !cat.authorities.length) errs.push('مفيش أي جهة في الكتالوج.');
    (cat.checklists || []).forEach(function (cl) {
      var tag = cl.title || cl.id;
      if (!cl.id) errs.push('قائمة بدون معرّف: ' + tag);
      if (!cl.authority) errs.push(tag + ': القائمة مش مربوطة بجهة.');
      if (!cl.items || !cl.items.length) errs.push(tag + ': القائمة مفيهاش بنود.');
      var seen = {};
      (cl.items || []).forEach(function (it) {
        var t = tag + ' / بند ' + it.no;
        if (!it.text || it.text.trim().length < 8) errs.push(t + ': النص فاضي أو قصير.');
        if (['H', 'I', 'N'].indexOf(it.cls) < 0) errs.push(t + ': فئة غير معروفة (' + it.cls + ').');
        if (!it.owner) warns.push(t + ': مفيش مسؤول محدد.');
        if (seen[it.no]) errs.push(t + ': رقم مكرر.');
        seen[it.no] = 1;
        if (!it.ev || !it.ev.length) errs.push(t + ': مفيش ربط ولا إثبات يدوي — هيطلع «مش قابل للتحقق» للأبد.');
        (it.ev || []).forEach(function (b) {
          if (b.kind === 'form' && !formCodes[b.code]) errs.push(t + ': النموذج ' + b.code + ' مش موجود في الأبلكيشن.');
          if (b.kind === 'doc' && !docCodes[b.code]) errs.push(t + ': المستند ' + b.code + ' مش موجود في الأبلكيشن.');
          if (b.kind === 'form' && !b.window) warns.push(t + ': النموذج ' + b.code + ' من غير نافذة زمنية (هيتحسب بالفترة الافتراضية).');
        });
      });
      var sc = (cl.scoring && cl.scoring.cats) || {};
      ['H', 'I', 'N'].forEach(function (c) {
        if (!sc[c]) warns.push(tag + ': قاعدة الفئة ' + c + ' مش محددة — هيتحسب 80% وصفر مخالفة افتراضي.');
      });
    });
    return { errors: errs, warnings: warns };
  }

  /* ---------- الشاشة ---------- */
  function mount(el, ctx) {
    ctx = ctx || {};
    var cat = clone(ctx.catalog);
    var st = { clId: (cat.checklists[0] || {}).id, tab: 'items', msg: null };
    if (ctx.persisted) { try { cat = clone(ctx.persisted); } catch (e) {} }

    function cl() { return E.findChecklist(cat, st.clId) || cat.checklists[0]; }
    function sections(cll) { return (cll && cll.sections) || []; }

    function render() {
      var cll = cl();
      var auths = (cat.authorities || []).map(function (a) {
        return '<option value="' + esc(a.id) + '">' + esc(a.name) + '</option>';
      }).join('');
      var cls = (cat.checklists || []).map(function (c) {
        return '<option value="' + esc(c.id) + '"' + (c.id === (cll && cll.id) ? ' selected' : '') + '>' + esc(c.title) + ' (' + (c.items || []).length + ' بند)</option>';
      }).join('');

      var html = '<div class="insp-wrap">' +
        '<div class="insp-h"><div><h2>تحرير قوائم التفتيش</h2>' +
          '<div class="insp-sub">أي جهة أو قائمة أو بند يتضاف من هنا. مفيش برمجة.</div></div>' +
          '<div class="insp-toolbar">' +
            '<button class="insp-btn" data-act="newAuth">جهة جديدة</button>' +
            '<button class="insp-btn" data-act="newCl">قائمة جديدة</button>' +
            '<button class="insp-btn" data-act="check">فحص قبل النشر</button>' +
            '<button class="insp-btn primary" data-act="save">حفظ ونشر</button>' +
          '</div></div>' +
        '<div class="insp-chips">' +
          '<select id="clSel" class="insp-btn">' + cls + '</select>' +
          '<button class="insp-btn" data-act="addSec">قسم جديد</button>' +
          '<button class="insp-btn" data-act="addItem">بند جديد</button>' +
          '<button class="insp-btn" data-act="import">استيراد CSV</button>' +
          '<button class="insp-btn" data-act="dupCl" title="ابدأ من قائمة موجودة بدل ما تكتب البنود من الأول">نسخ القائمة</button>' +
          '<button class="insp-btn" data-act="editAuth">تعديل الجهة</button>' +
        '</div>' +
        (ctx.msg || st.msg ? '<div class="insp-banner">' + esc(ctx.msg || st.msg) + '</div>' : '') +
        (cll ? clHeader(cll) + (st.tab === 'csv' ? csvPanel(cll) : itemsTable(cll)) : '<div class="insp-empty">مفيش قوائم لسه. اضغط «قائمة جديدة».</div>') +
        '<div id="inspDlgHost"></div>' +
        '</div>';

      el.innerHTML = html;
      wire(cll);
    }

    function clHeader(cll) {
      var sc = (cll.scoring && cll.scoring.cats) || {};
      function row(c, label) {
        var r = sc[c] || { min: 80, maxViol: 0 };
        return '<tr><td><span class="insp-cls ' + c + '">' + c + '</span> ' + label + '</td>' +
          '<td><input class="insp-inp" data-sc="' + c + ':min" value="' + r.min + '" style="width:70px"></td>' +
          '<td><input class="insp-inp" data-sc="' + c + ':viol" value="' + r.maxViol + '" style="width:70px"></td>' +
          '<td>' + (cll.items || []).filter(function (i) { return i.cls === c; }).length + ' بند</td></tr>';
      }
      return '<div class="insp-card"><h3>' + esc(cll.title) + '</h3>' +
        '<div class="insp-grid" style="margin:0">' +
        '<div><label class="insp-sub">اسم القائمة</label><input class="insp-inp" data-cl="title" value="' + esc(cll.title) + '">' +
        '<label class="insp-sub">كود القائمة عند الجهة</label><input class="insp-inp" data-cl="code" value="' + esc(cll.code || '') + '">' +
        '<label class="insp-sub">الجهة</label><select class="insp-inp" data-cl="authority">' +
        (cat.authorities || []).map(function (a) { return '<option value="' + esc(a.id) + '"' + (a.id === cll.authority ? ' selected' : '') + '>' + esc(a.name) + '</option>'; }).join('') +
        '</select></div>' +
        '<div><table class="insp-tbl"><thead><tr><th>الفئة</th><th>أقل نسبة</th><th>أقصى مخالفات</th><th>بنود</th></tr></thead><tbody>' +
        row('H', 'حرج') + row('I', 'مهم') + row('N', 'عادي') + '</tbody></table>' +
        '<div class="insp-note">ده شرط الجهة نفسه، وهو اللي بيحدد «مطابق / غير مطابق». مش متوسط.</div></div>' +
        '</div></div>';
    }

    function itemsTable(cll) {
      var rows = (cll.items || []).map(function (it) {
        return '<tr><td>' + it.no + '</td>' +
          '<td><span class="insp-cls ' + it.cls + '">' + it.cls + '</span></td>' +
          '<td>' + esc(it.text) + '</td>' +
          '<td class="insp-rule">' + esc(ROLE_LABEL[it.owner] || it.owner || '—') + '</td>' +
          '<td class="insp-rule">' + esc(bindText(it.ev)) + '</td>' +
          '<td><button class="insp-btn sm" data-edit="' + it.no + '">تعديل</button> ' +
          '<button class="insp-btn sm ghost" data-del="' + it.no + '">حذف</button></td></tr>';
      }).join('');
      return '<div class="insp-card"><h3>البنود (' + (cll.items || []).length + ')</h3>' +
        '<div class="insp-tblwrap"><table class="insp-tbl"><thead><tr><th>م</th><th>فئة</th><th>البند</th><th>المسؤول</th><th>الربط</th><th></th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="6" class="insp-empty">مفيش بنود</td></tr>') + '</tbody></table></div></div>';
    }

    function csvPanel(cll) {
      return '<div class="insp-card"><h3>استيراد بنود من CSV</h3>' +
        '<div class="insp-note">الأعمدة بالترتيب: <b>م، الفئة، القسم، النص، المرجع، المسؤول، الربط</b>. الفئة H/I/N. الربط زي <code>F:QA-F021 D:DOC-019</code> أو <code>M</code> للإثبات اليدوي. سيب رقم «م» فاضي والنظام يرقّم.</div>' +
        '<textarea id="csvIn" class="insp-inp" style="min-height:140px;width:100%" placeholder=",H,s1,وجود خطة تحليل مخاطر ونقاط التحكم الحرجة,م41,F:QA-F031"></textarea>' +
        '<div class="insp-toolbar"><button class="insp-btn primary" data-act="doImport">استورد البنود</button>' +
        '<button class="insp-btn ghost" data-act="cancelImport">إلغاء</button></div></div>';
    }

    function wire(cll) {
      el.querySelectorAll('[data-act]').forEach(function (b) {
        b.onclick = function () {
          var a = b.getAttribute('data-act');
          if (a === 'newAuth') return newAuth();
          if (a === 'newCl') return newCl();
          if (a === 'addItem') return itemDialog(null);
          if (a === 'import') { st.tab = 'csv'; return render(); }
          if (a === 'cancelImport') { st.tab = 'items'; return render(); }
          if (a === 'doImport') return doImport(cl());
          if (a === 'addSec') return newSec();
          if (a === 'dupCl') return dupCl();
          if (a === 'editAuth') return editAuth();
          if (a === 'check') return runCheck();
          if (a === 'save') return doSave();
        };
      });
      var sel = el.querySelector('#clSel');
      if (sel) sel.onchange = function () { st.clId = sel.value; st.tab = 'items'; render(); };
      el.querySelectorAll('[data-cl]').forEach(function (inp) {
        inp.onchange = function () {
          var k = inp.getAttribute('data-cl');
          cl()[k] = inp.value;
        };
      });
      el.querySelectorAll('[data-sc]').forEach(function (inp) {
        inp.onchange = function () {
          var parts = inp.getAttribute('data-sc').split(':');
          var c = cl();
          c.scoring = c.scoring || { mode: 'categories', cats: {} };
          c.scoring.cats[parts[0]] = c.scoring.cats[parts[0]] || { min: 80, maxViol: 0 };
          if (parts[1] === 'min') c.scoring.cats[parts[0]].min = +inp.value || 0;
          else c.scoring.cats[parts[0]].maxViol = +inp.value || 0;
        };
      });
      el.querySelectorAll('[data-edit]').forEach(function (b) {
        b.onclick = function () { itemDialog(+b.getAttribute('data-edit')); };
      });
      el.querySelectorAll('[data-del]').forEach(function (b) {
        b.onclick = function () {
          var no = +b.getAttribute('data-del');
          var c = cl();
          c.items = c.items.filter(function (i) { return i.no !== no; });
          render();
        };
      });
    }

    function dialog(html, onOk) {
      var host = el.querySelector('#inspDlgHost');
      var d = document.createElement('div');
      d.className = 'insp-dlg';
      d.innerHTML = '<div class="insp-dlg-in">' + html +
        '<div class="insp-dlg-act"><button class="insp-btn primary" data-ok="1">حفظ</button>' +
        '<button class="insp-btn ghost" data-cancel="1">إلغاء</button></div></div>';
      host.appendChild(d);
      d.querySelector('[data-cancel]').onclick = function () { d.remove(); };
      d.querySelector('[data-ok]').onclick = function () { onOk(d); d.remove(); };
    }

    function newAuth() {
      dialog('<h4>جهة تفتيش جديدة</h4>' +
        '<label>اسم الجهة</label><input id="aName" placeholder="مثال: مكتب السلامة والصحة المهنية">' +
        '<label>الاختصار</label><input id="aShort" placeholder="السلامة">' +
        '<label>الأبلكيشن اللي بتحكم عليه</label><input id="aApps" value="qms" placeholder="qms أو hse أو qms,hse">', function (d) {
        var name = d.querySelector('#aName').value.trim();
        if (!name) return;
        var id = 'a' + (cat.authorities.length + 1) + '-' + Date.now().toString(36).slice(-4);
        cat.authorities.push({ id: id, name: name, short: d.querySelector('#aShort').value.trim() || name, apps: (d.querySelector('#aApps').value || 'qms').split(','), active: true });
        st.msg = 'اتضافت الجهة: ' + name;
        render();
      });
    }

    function newCl() {
      var opts = (cat.authorities || []).map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(a.name) + '</option>'; }).join('');
      dialog('<h4>قائمة فحص جديدة</h4>' +
        '<label>اسم القائمة</label><input id="cTitle" placeholder="مثال: قائمة فحص السلامة المهنية">' +
        '<label>الجهة</label><select id="cAuth">' + opts + '</select>' +
        '<label>كود القائمة عند الجهة (اختياري)</label><input id="cCode">' +
        '<label>شرط النجاح (نسبة % / أقصى مخالفات) للحرج</label>' +
        '<div style="display:flex;gap:8px"><input id="cMin" value="80" style="width:80px"><input id="cViol" value="0" style="width:80px"></div>', function (d) {
        var t = d.querySelector('#cTitle').value.trim();
        if (!t) return;
        var min = +d.querySelector('#cMin').value || 80, viol = +d.querySelector('#cViol').value || 0;
        var id = 'cl-' + Date.now().toString(36).slice(-5);
        cat.checklists.push({
          id: id, authority: d.querySelector('#cAuth').value, title: t, code: d.querySelector('#cCode').value.trim(),
          edition: '01', active: true, classes: ['H', 'I', 'N'],
          scoring: { mode: 'categories', cats: { H: { min: min, maxViol: viol }, I: { min: min, maxViol: viol + 6 }, N: { min: min, maxViol: viol + 3 } } },
          sections: [], items: []
        });
        st.clId = id; st.msg = 'اتضافت القائمة: ' + t;
        render();
      });
    }

    function dupCl() {
      var src = cl();
      if (!src) return;
      dialog('<h4>نسخ قائمة: ' + esc(src.title) + '</h4>' +
        '<div class="insp-note">كل البنود والأقسام وشرط الجهة هيتنقلوا زي ما هما. عدّل بعدها اللي يخصك.</div>' +
        '<label>اسم القائمة الجديدة</label><input id="dTitle" value="' + esc(src.title + ' (نسخة)') + '">' +
        '<label>الجهة</label><select id="dAuth">' +
        (cat.authorities || []).map(function (a) { return '<option value="' + esc(a.id) + '"' + (a.id === src.authority ? ' selected' : '') + '>' + esc(a.name) + '</option>'; }).join('') +
        '</select>' +
        '<label>كود القائمة عند الجهة</label><input id="dCode" value="' + esc((src.code || '') + '-COPY') + '">', function (d) {
        var t = d.querySelector('#dTitle').value.trim();
        if (!t) return;
        var cp = clone(src);
        cp.id = 'cl-' + Date.now().toString(36).slice(-5);
        cp.title = t;
        cp.authority = d.querySelector('#dAuth').value;
        cp.code = d.querySelector('#dCode').value.trim();
        cp.items = (cp.items || []).map(function (i) { return i; });
        cat.checklists.push(cp);
        st.clId = cp.id; st.tab = 'items'; st.msg = 'اتنسخت القائمة: ' + t + ' (' + (cp.items || []).length + ' بند)';
        render();
      });
    }

    function editAuth() {
      var c = cl();
      if (!c) return;
      var a = (cat.authorities || []).filter(function (x) { return x.id === c.authority; })[0];
      if (!a) return;
      dialog('<h4>تعديل الجهة: ' + esc(a.name) + '</h4>' +
        '<label>اسم الجهة</label><input id="aName" value="' + esc(a.name) + '">' +
        '<label>لينك المصدر الرسمي</label><input id="aUrl" value="' + esc(a.url || '') + '">' +
        '<label>تاريخ آخر مراجعة للمصدر</label><input id="aVer" value="' + esc(a.verifiedAt || '') + '" placeholder="2026-12-10">' +
        '<div class="insp-note">القوائم اللي بتتبع الجهة دي بتظهر في شاشة الجاهزية باسمها.</div>', function (d) {
        a.name = d.querySelector('#aName').value.trim() || a.name;
        a.url = d.querySelector('#aUrl').value.trim();
        a.verifiedAt = d.querySelector('#aVer').value.trim();
        st.msg = 'اتعدلت الجهة: ' + a.name;
        render();
      });
    }

    function newSec() {
      var c = cl();
      dialog('<h4>قسم جديد في ' + esc(c.title) + '</h4><label>عنوان القسم</label><input id="sTitle">' +
        '<label>المرجع القانوني (اختياري)</label><input id="sRef">', function (d) {
        var t = d.querySelector('#sTitle').value.trim();
        if (!t) return;
        c.sections = c.sections || [];
        c.sections.push({ id: 's' + (c.sections.length + 1), title: t, ref: d.querySelector('#sRef').value.trim() });
        render();
      });
    }

    function itemDialog(no) {
      var c = cl();
      var it = no ? (c.items || []).filter(function (x) { return x.no === no; })[0] : { no: (c.items || []).reduce(function (m, x) { return Math.max(m, +x.no || 0); }, 0) + 1, cls: 'I', sec: ((c.sections || [])[0] || {}).id, text: '', owner: 'qa', mode: 'all', ev: [] };
      var secOpts = (c.sections || []).map(function (s) { return '<option value="' + esc(s.id) + '"' + (s.id === it.sec ? ' selected' : '') + '>' + esc(s.title) + '</option>'; }).join('');
      var roleOpts = Object.keys(ROLE_LABEL).map(function (k) { return '<option value="' + k + '"' + (k === it.owner ? ' selected' : '') + '>' + ROLE_LABEL[k] + '</option>'; }).join('');
      dialog('<h4>' + (no ? 'تعديل بند ' + no : 'بند جديد') + '</h4>' +
        '<label>نص البند</label><textarea id="iText">' + esc(it.text) + '</textarea>' +
        '<div style="display:flex;gap:8px"><div style="flex:1"><label>الفئة</label><select id="iCls">' +
        ['H', 'I', 'N'].map(function (x) { return '<option value="' + x + '"' + (x === it.cls ? ' selected' : '') + '>' + x + ' — ' + ({ H: 'حرج', I: 'مهم', N: 'عادي' })[x] + '</option>'; }).join('') +
        '</select></div><div style="flex:1"><label>المسؤول</label><select id="iOwner">' + roleOpts + '</select></div></div>' +
        '<label>القسم</label><select id="iSec">' + secOpts + '</select>' +
        '<label>الربط بالسجلات (F:كود نموذج / D:كود مستند / M إثبات يدوي — مسافة بين كل واحد)</label>' +
        '<input id="iBind" value="' + esc(bindText(it.ev)) + '" placeholder="F:SN-F002 D:DOC-019">' +
        '<label>يكفي واحد منهم؟</label><select id="iMode"><option value="all"' + (it.mode !== 'any' ? ' selected' : '') + '>لازم الكل</option><option value="any"' + (it.mode === 'any' ? ' selected' : '') + '>يكفي واحد</option></select>' +
        '<label>إزاي يتقفل (اختياري)</label><input id="iClose" value="' + esc(it.close || '') + '">', function (d) {
        var txt = d.querySelector('#iText').value.trim();
        if (!txt) return;
        var ev = parseBind(d.querySelector('#iBind').value);
        var obj = {
          no: it.no, cls: d.querySelector('#iCls').value, sec: d.querySelector('#iSec').value,
          text: txt, owner: d.querySelector('#iOwner').value, mode: d.querySelector('#iMode').value, ev: ev
        };
        var cl2 = d.querySelector('#iClose').value.trim();
        if (cl2) obj.close = cl2;
        var idx = (c.items || []).findIndex(function (x) { return x.no === it.no; });
        c.items = c.items || [];
        if (idx >= 0) c.items[idx] = obj; else c.items.push(obj);
        c.items.sort(function (a, b) { return a.no - b.no; });
        render();
      });
    }

    function doImport(c) {
      var raw = (el.querySelector('#csvIn') || {}).value || '';
      var lines = raw.split(/\r?\n/).filter(function (l) { return l.trim(); });
      var added = 0;
      c.items = c.items || [];
      lines.forEach(function (l) {
        var cells = l.split(',').map(function (s) { return s.trim(); });
        if (cells.length < 4) return;
        var no = parseInt(cells[0], 10);
        if (!no) no = (c.items.length ? Math.max.apply(null, c.items.map(function (x) { return x.no; })) : 0) + 1;
        var it = {
          no: no, cls: (cells[1] || 'I').toUpperCase().slice(0, 1), sec: cells[2] || ((c.sections || [])[0] || {}).id,
          text: cells[3], ref: cells[4] || '', owner: cells[5] || 'qa', mode: 'all', ev: parseBind(cells[6] || 'M')
        };
        var idx = c.items.findIndex(function (x) { return x.no === no; });
        if (idx >= 0) c.items[idx] = it; else c.items.push(it);
        added++;
      });
      c.items.sort(function (a, b) { return a.no - b.no; });
      st.tab = 'items';
      st.msg = 'اتضاف/اتحدّث ' + added + ' بند من CSV.';
      render();
    }

    function runCheck() {
      var r = validate(cat, ctx);
      var msg = r.errors.length
        ? 'مش هينفع ينشر: ' + r.errors.length + ' خطأ — أولهم: ' + r.errors.slice(0, 3).join(' · ')
        : 'جاهز للنشر. ' + (r.warnings.length ? r.warnings.length + ' تحذير (مش مانع): ' + r.warnings.slice(0, 3).join(' · ') : 'مفيش تحذيرات.');
      st.msg = msg;
      render();
    }

    function doSave() {
      var r = validate(cat, ctx);
      if (r.errors.length) { st.msg = 'فيه ' + r.errors.length + ' خطأ لازم يتصلح قبل النشر: ' + r.errors.slice(0, 3).join(' · '); return render(); }
      cat.version = 'edited-' + new Date().toISOString().slice(0, 10);
      if (ctx.onSave) ctx.onSave(cat);
      st.msg = 'اتحفظ ونُشر. القوائم بقت ' + cat.checklists.length + ' والبنود ' + cat.checklists.reduce(function (n, c) { return n + (c.items || []).length; }, 0) + '.';
      render();
    }

    render();
    return { getCatalog: function () { return cat; }, validate: function () { return validate(cat, ctx); } };
  }

  root.InspEditor = { mount: mount, validate: validate, parseBind: parseBind, bindText: bindText, ROLE_LABEL: ROLE_LABEL };
})(typeof window !== 'undefined' ? window : globalThis);
