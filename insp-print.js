/* insp-print.js — ملف التفتيش المطبوع بترتيب المفتش + تصدير CSV */
(function (root) {
  'use strict';
  var E = root.InspEngine;
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function pct(p) { return p === null || p === undefined ? '—' : (Math.round(p * 10) / 10) + '%'; }
  function st(s) { return (E.STATE_LABEL || {})[s] || s; }

  /* بنود الإثبات اليدوي في الملف المطبوع: المفتش لازم يشوفها بالاسم جنب الرقم */
  function manualNote(run) {
    var open = (run.items || []).filter(function (it) {
      return it.manual && it.state !== 'covered' && it.state !== 'na';
    });
    if (!open.length) return '';
    var names = open.map(function (it) { return 'بند ' + it.no + ': ' + it.text; }).join(' · ');
    return '<div class="note" style="border-right:3px solid #f0b429;padding-right:8px">' +
      '<b>' + open.length + ' من ' + (run.totals.items || 0) + ' بند مش بيتقفلوا غير بإثبات يدوي</b> — ' +
      esc(names) + ' — الرقم مش بيعتبرهم مكمّلين.</div>';
  }

  function docHTML(ctx, checklistId) {
    var run = E.run({ catalog: ctx.catalog, checklistId: checklistId, data: ctx.data, now: ctx.now });
    var cl = E.findChecklist(ctx.catalog, checklistId);
    var secs = cl.sections || [];
    var bySec = {};
    run.items.forEach(function (it) { (bySec[it.sec] = bySec[it.sec] || []).push(it); });

    var rows = '';
    var n = 0;
    secs.forEach(function (s) {
      var list = (bySec[s.id] || []).sort(function (a, b) { return a.no - b.no; });
      if (!list.length) return;
      rows += '<tr class="sec"><td colspan="6">' + esc(s.title) + (s.ref ? ' — ' + esc(s.ref) : '') + '</td></tr>';
      list.forEach(function (it) {
        n++;
        rows += '<tr>' +
          '<td class="c">' + esc(it.docNo || it.no) + '</td>' +
          '<td class="c"><b>' + it.cls + '</b></td>' +
          '<td>' + esc(it.text) + '</td>' +
          '<td class="c">' + esc(st(it.state)) + '</td>' +
          '<td class="ev">' + it.bindings.map(function (b) {
            if (b.kind === 'manual' || b.state === 'unverifiable') return 'يدوي';
            return esc(b.code || 'يدوي') + (b.state === 'covered' ? ' ✓' : b.state === 'partial' ? ' !' : ' ✗');
          }).join(' · ') +
            (function () {
              var e = ((ctx.data && ctx.data.manual) || {})[checklistId + ':' + it.no];
              if (!e) return '';
              var url = (e.file && (ctx.files || {})[e.file.path]) || '';
              var img = url ? '<br><img src="' + esc(url) + '" alt="" style="max-width:100%;max-height:110px;margin-top:4px">' : '';
              var shared = (e.covers && e.covers.length > 1)
                ? '<br>مستند مشترك بيغطي ' + e.covers.length + ' بند' : '';
              var docNo = e.docNo ? '<br>' + esc(e.docNo) : '';
              if (!e.file) return shared + docNo;
              return img + '<br>مرفق: ' + esc(e.file.name || '') +
                (url ? '' : ' (محفوظ على السيرفر — يفتح من التطبيق)') + shared + docNo;
            })() + '</td>' +
          '<td class="nt"></td>' +
          '</tr>';
      });
    });

    var cls = run.classes.map(function (c) {
      return '<tr><td>' + c.label + ' (' + c.cls + ')</td><td>' + c.scored + '</td><td>' + pct(c.pct) +
        '</td><td>' + c.viol + '</td><td>' + (c.pct === null ? 'مش محتسب' : c.pass ? 'مطابق' : 'غير مطابق') + '</td></tr>';
    }).join('');

    return '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
      '<title>ملف التفتيش — ' + esc(ctx.company || '') + ' — ' + esc(cl.title) + '</title>' +
      '<style>' +
      '@page{size:A4;margin:12mm}' +
      'body{font-family:"Cairo","Tajawal",sans-serif;color:#101828;font-size:11pt;line-height:1.6;margin:0}' +
      'h1{font-size:16pt;margin:0 0 4px}h2{font-size:12pt;margin:18px 0 6px}' +
      '.meta{display:flex;flex-wrap:wrap;gap:14px;font-size:9.5pt;color:#475467;border-bottom:2px solid #101828;padding-bottom:8px}' +
      '.kpi{display:flex;gap:16px;margin:12px 0;font-size:10pt}' +
      '.kpi div{border:1px solid #d0d5dd;border-radius:8px;padding:6px 12px}' +
      '.kpi b{display:block;font-size:15pt}' +
      'table{width:100%;border-collapse:collapse;font-size:9pt;table-layout:fixed}' +
      'th,td{border:1px solid #98a2b3;padding:4px 5px;vertical-align:top;text-align:right;' +
      'word-wrap:break-word;overflow-wrap:anywhere;white-space:normal}' +
      'th{background:#eef0f3;font-size:8.5pt}' +
      'tr.sec td{background:#dbe4f0;font-weight:700;font-size:9.5pt}' +
      'td.c{text-align:center}td.nt{font-size:8pt}td.ev{font-size:8pt;color:#475467}' +
      '.note{font-size:8.5pt;color:#475467;margin:8px 0}' +
      '.sign{display:flex;gap:30px;margin-top:26px;font-size:9.5pt}' +
      '.sign div{flex:1;border-top:1px solid #101828;padding-top:6px}' +
      '.hdr{display:flex;align-items:center;gap:12px;border-bottom:2px solid #101828;padding-bottom:8px}' +
      '.hdr.nologo{padding-right:12px;border-right:5px solid #0f766e}' +
      '.hdr.nologo .co{font-size:15pt;letter-spacing:-0.2px}' +
      '.hdr img{height:46px;width:auto;object-fit:contain}' +
      '.hdr .co{font-size:13pt;font-weight:800;line-height:1.3}' +
      '.hdr .sub{font-size:9pt;color:#475467}' +
      'thead{display:table-header-group}' +
      '</style></head><body>' +
      '<div class="hdr' + (ctx.logo ? '' : ' nologo') + '">' +
        (ctx.logo ? '<img src="' + esc(ctx.logo) + '" alt="" onerror="this.style.display=\'none\'">' : '') +
        '<div><div class="co">' + esc(ctx.company || '') + '</div>' +
        '<div class="sub">ملف التفتيش — ' + esc(cl.title) + '</div></div></div>' +
      '<div class="meta"><span>الجهة: ' + esc((ctx.catalog.authorities.filter(function (a) { return a.id === cl.authority; })[0] || {}).name || '') + '</span>' +
      '<span>القائمة: ' + esc(cl.code || '') + ' إصدار ' + esc(cl.edition || '01') + '</span>' +
      '<span>تاريخ الطباعة: ' + esc(new Date(run.at).toLocaleDateString('ar-EG')) + '</span></div>' +
      /* الرقم الأول حكم بالكلام، والنسبة تحته باتجاهها */
      '<div class="kpi"><div><b>' + (run.totals.scored ? run.totals.covered + ' من ' + run.totals.scored : 'لسه ما اترفعش إثبات') + '</b>' +
        (run.totals.scored ? 'بند متثبت من اللي ينطبق' : 'بند متأكد') + '</div>' +
      '<div><b>' + (run.totals.scored ? pct(run.overall.pct) : '—') + '</b>النسبة (الأعلى أحسن)</div>' +
      '<div><b>' + run.gaps.length + '</b>بند ناقص</div>' +
      '<div><b>' + (run.totals.manual || 0) + '</b>بند إثبات يدوي</div>' +
      '<div><b>' + run.totals.unverifiable + '</b>مش قابل للتحقق</div>' +
      '<div><b>' + (run.overall.verdict === 'pass' ? 'مطابق' : run.overall.verdict === 'fail' ? 'غير مطابق' : (run.totals.scored ? 'غير مكتمل' : 'لسه ما بدأتش')) + '</b>الحكم</div></div>' +
      manualNote(run) +
      '<div class="note">' + esc(run.caveat) + '</div>' +
      '<h2>نتيجة الفئات حسب قاعدة الجهة</h2>' +
      '<table><colgroup><col style="width:28%"><col style="width:16%"><col style="width:18%"><col style="width:16%"><col style="width:22%"></colgroup>' +
      '<thead><tr><th>الفئة</th><th>المحتسب</th><th>الاستيفاء</th><th>مخالفات</th><th>النتيجة</th></tr></thead><tbody>' + cls + '</tbody></table>' +
      '<h2>البنود بترتيب المفتش</h2>' +
      '<table><colgroup><col style="width:5%"><col style="width:5%"><col style="width:45%"><col style="width:11%"><col style="width:16%"><col style="width:18%"></colgroup>' +
      '<thead><tr><th>م</th><th>فئة</th><th>البند</th><th>الحالة</th><th>الدليل في الملف</th><th>ملاحظة المفتش</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table>' +
      '<div class="note">' + esc(ctx.catalog.caveat || '') + '</div>' +
      '<div class="sign"><div>مفتش الهيئة</div><div>ممثل المنشأة</div><div>التاريخ</div></div>' +
      '</body></html>';
  }

  /* الطباعة: لو فيه صور إثبات، بنجهّزها الأول (data URL) وبعدين بنكتب الملف.
     النافذة بتتفتح في نفس لمحة الزرار عشان المتصفح ما يمنعهاش، وبنكتب فيها بعدين. */
  function print(ctx, checklistId, onDone) {
    var done = function () { if (typeof onDone === 'function') { try { onDone(); } catch (e) {} } };
    var w = null;
    try { w = root.open('', '_blank'); } catch (e) { w = null; }
    var write = function () {
      var html = docHTML(ctx, checklistId);
      if (w && w.document) {
        w.document.open(); w.document.write(html); w.document.close();
        setTimeout(function () { try { w.focus(); w.print(); } catch (e) {} }, 350);
        done();
        return true;
      }
      var f = root.document.createElement('iframe');
      f.style.cssText = 'position:fixed;inset:0;width:0;height:0;border:0;';
      root.document.body.appendChild(f);
      f.onload = function () {
        try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) {}
        setTimeout(function () { f.remove(); }, 2000);
      };
      f.srcdoc = html;
      done();
      return true;
    };
    var p = (typeof ctx.filesFor === 'function') ? ctx.filesFor(checklistId) : null;
    if (p && typeof p.then === 'function') {
      if (w && w.document) {
        try { w.document.write('<!doctype html><meta charset="utf-8"><p style="font-family:sans-serif;padding:24px">بجهّز الملف…</p>'); } catch (e) {}
      }
      p.then(function (map) {
        if (map) { ctx.files = ctx.files || {}; for (var k in map) { if (map[k]) ctx.files[k] = map[k]; } }
        write();
      }).catch(function () { write(); });
      return true;
    }
    return write();
  }

  function csv(run) {
    var head = ['م', 'الفئة', 'القسم', 'البند', 'الحالة', 'المسؤول', 'الدليل', 'إزاي يتقفل'];
    var lines = [head.join(',')];
    function q(v) { v = String(v == null ? '' : v); return '"' + v.replace(/"/g, '""') + '"'; }
    run.items.forEach(function (it) {
      lines.push([it.docNo || it.no, it.cls, it.sec || '', q(it.text), q(st(it.state)), it.owner,
        q(it.bindings.map(function (b) { return (b.code || 'يدوي') + ':' + st(b.state); }).join(' | ')),
        q(it.close || '')].join(','));
    });
    var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = root.document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'insp-' + run.checklistId + '-' + new Date().toISOString().slice(0, 10) + '.csv';
    root.document.body.appendChild(a); a.click(); a.remove();
    return lines.length - 1;
  }

  root.InspPrint = { print: print, csv: csv, docHTML: docHTML };
})(typeof window !== 'undefined' ? window : globalThis);
