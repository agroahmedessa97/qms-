/* اختبارات المحرك — fixtures محلية، بدون شبكة. node test/engine.test.mjs */
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const E = require('./insp-engine.js');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
function eq(name, a, b) { ok(name + ' = ' + JSON.stringify(b), JSON.stringify(a) === JSON.stringify(b), a); }

const NOW = new Date('2026-12-10T09:00:00+02:00');

const catalog = {
  version: 'test',
  authorities: [{ id: 'nfsa', name: 'الهيئة القومية لسلامة الغذاء', short: 'سلامة الغذاء' }],
  checklists: [{
    id: 'nfsa-acc', authority: 'nfsa', title: 'اعتماد', active: true,
    scoring: { cats: { H: { min: 80, maxViol: 0 }, I: { min: 80, maxViol: 6 }, N: { min: 80, maxViol: 3 } } },
    classes: ['H', 'I', 'N'],
    items: [
      { no: 1, cls: 'H', sec: 's1', text: 'بند حرج مربوط بسجل يومي', owner: 'qa', ev: [{ kind: 'form', code: 'QA-F021', window: 'year' }] },
      { no: 2, cls: 'H', sec: 's1', text: 'بند حرج مستند', owner: 'qa', ev: [{ kind: 'doc', code: 'DOC-001' }] },
      { no: 3, cls: 'I', sec: 's1', text: 'بند مهم بسجل يومي', owner: 'sn', ev: [{ kind: 'form', code: 'SN-F002', window: 'period' }] },
      { no: 4, cls: 'I', sec: 's2', text: 'بند مهم يدوي', owner: 'maint', ev: [{ kind: 'manual' }] },
      { no: 5, cls: 'N', sec: 's2', text: 'بند عادي مش مربوط', owner: 'hr', ev: [] },
      { no: 6, cls: 'N', sec: 's2', text: 'بند لا ينطبق', owner: 'hr', na: true, ev: [{ kind: 'form', code: 'X' }] },
      { no: 7, cls: 'I', sec: 's2', text: 'بند any من اتنين', owner: 'wh', mode: 'any', ev: [{ kind: 'form', code: 'WH-F008', window: 'period' }, { kind: 'form', code: 'WH-F001', window: 'period' }] }
    ]
  }]
};

const data = {
  formFreq: { 'QA-F021': 'annual', 'SN-F002': 'daily', 'WH-F008': 'daily', 'WH-F001': 'per_use' },
  formTitles: { 'QA-F021': 'سجل تقييم مخاطر العمليات', 'SN-F002': 'سجل تنفيذ النظافة' },
  records: [
    { id: 'r1', kind: 'form', code: 'QA-F021', at: '2026-11-01', status: 'closed', complete: true },
    { id: 'r2', kind: 'form', code: 'SN-F002', at: '2026-12-10T06:00:00+02:00', status: 'closed', complete: true },
    { id: 'd1', kind: 'doc', code: 'DOC-001', at: '2027-06-01', status: 'valid' },
    { id: 'r3', kind: 'form', code: 'WH-F008', at: '2026-12-09', status: 'closed', complete: true }
  ],
  manual: {}
};

console.log('\n— التقييم الأساسي —');
const r = E.run({ catalog, checklistId: 'nfsa-acc', data, now: NOW });
eq('حالة البند 1', r.items[0].state, 'covered');
eq('حالة البند 2', r.items[1].state, 'covered');
eq('حالة البند 3', r.items[2].state, 'covered');
eq('حالة البند 4 (يدوي غير موثّق)', r.items[3].state, 'unverifiable');
eq('حالة البند 5 (بلا ربط)', r.items[4].state, 'unverifiable');
eq('حالة البند 6 (لا ينطبق)', r.items[5].state, 'na');
eq('حالة البند 7 (any)', r.items[6].state, 'covered');

eq('إجمالي البنود', r.totals.items, 7);
eq('مغطى', r.totals.covered, 4);
eq('مش قابل للتحقق', r.totals.unverifiable, 2);
eq('لا ينطبق', r.totals.na, 1);
/* المقام = البنود اللي تنطبق: 7 بنود − 1 لا ينطبق − 1 بلا أي طريق تحقق = 5 */
eq('المحتسب (المقام)', r.totals.scored, 5);
eq('والبند اليدوي المستني إثبات جوّه المقام', r.totals.waiting, 1);
eq('والبند اللي مالهوش طريق تحقق برّه المقام', r.totals.unverifiableOnly, 1);
eq('النسبة = 4 من 5', r.overall.pct, 80);

const H = r.classes.find(c => c.cls === 'H');
const I = r.classes.find(c => c.cls === 'I');
const N = r.classes.find(c => c.cls === 'N');
eq('حرج: محتسب', H.scored, 2);
eq('حرج: نسبة', H.pct, 100);
eq('حرج: pass', H.pass, true);
eq('مهم: محتسب (3 و4 و7)', I.scored, 3);
eq('مهم: نسبة 2 من 3', I.pct, 66.7);
eq('مهم: واحد مستني إثبات', I.waiting, 1);
eq('مهم: بس ما فيش مخالفة حقيقية', I.viol, 0);
eq('مهم: القاعدة بتتحاكم على اللي ليه حكم', I.pass, true);
eq('عادي: محتسب صفر → نسبة null', N.pct, null);
eq('الحكم: مش قادر أحكم عشان فيه بند مستني إثبات', r.overall.verdict, 'incomplete');
ok('والبند المستني مذكور في العنوان', /1 بند لسه مستني إثبات/.test(r.overall.headline), r.overall.headline);

console.log('\n— المستندات: منتهي / قرب ينتهي —');
const r2 = E.run({ catalog, checklistId: 'nfsa-acc', now: NOW, data: { ...data, records: data.records.map(x => x.code === 'DOC-001' ? { ...x, status: 'expired' } : x) } });
eq('بند المستند المنتهي', r2.items[1].state, 'missing');
ok('سبب النقص مذكور', /منتهي/.test(r2.items[1].bindings[0].why), r2.items[1].bindings[0].why);

const r3 = E.run({ catalog, checklistId: 'nfsa-acc', now: NOW, data: { ...data, records: data.records.map(x => x.code === 'DOC-001' ? { ...x, status: 'expiring' } : x) } });
eq('بند المستند قرب ينتهي', r3.items[1].state, 'partial');

console.log('\n— السجل القديم خارج النافذة —');
const r4 = E.run({ catalog, checklistId: 'nfsa-acc', now: NOW, data: { ...data, records: data.records.map(x => x.code === 'SN-F002' ? { ...x, at: '2026-12-01' } : x) } });
eq('سجل نظافة يومي من 9 أيام = ناقص', r4.items[2].state, 'missing');

console.log('\n— سجل ناقص البيانات = جزئي —');
const r5 = E.run({ catalog, checklistId: 'nfsa-acc', now: NOW, data: { ...data, records: data.records.map(x => x.code === 'QA-F021' ? { ...x, complete: false } : x) } });
eq('سجل ناقص', r5.items[0].state, 'partial');
eq('جزئي يتحسب مخالفة', r5.classes.find(c => c.cls === 'H').viol, 1);
eq('جزئي يفشّل الحرج (maxViol 0)', r5.classes.find(c => c.cls === 'H').pass, false);
eq('الحكم بعد النقص', r5.overall.verdict, 'fail');

console.log('\n— الإثبات اليدوي يقلب البند لمغطى —');
const r6 = E.run({ catalog, checklistId: 'nfsa-acc', now: NOW, data: { ...data, manual: { 'nfsa-acc:4': { verified: true, by: 'م. أحمد', evidenceId: 'photo-1' } } } });
eq('البند اليدوي بعد التوثيق', r6.items[3].state, 'covered');
eq('المحتسب فضل 5 (البند كان في المقام أصلاً)', r6.totals.scored, 5);
eq('ومفيش بند مستني إثبات', r6.totals.waiting, 0);
eq('والنسبة بقت 100', r6.overall.pct, 100);
eq('والحكم مطابق', r6.overall.verdict, 'pass');

console.log('\n— لا ينطبق لا يدخل المقام —');
const r7 = E.run({ catalog, checklistId: 'nfsa-acc', now: NOW, data: { ...data, itemNotes: { 'nfsa-acc:5': { na: true, why: 'النشاط مش بيستخدم' } } } });
eq('NA بالملاحظة', r7.items[4].state, 'na');
eq('المقام زاد واحد (البند اللي مالهوش طريق تحقق خرج)', r7.totals.scored, 5);
eq('NA بقى اتنين', r7.totals.na, 2);

console.log('\n— قاعدة الجهة مش متوسط —');
const cat2 = JSON.parse(JSON.stringify(catalog));
cat2.checklists[0].scoring.cats.H = { min: 100, maxViol: 0 };
cat2.checklists[0].items.push({ no: 8, cls: 'H', text: 'حرج تالت ناقص', owner: 'qa', ev: [{ kind: 'form', code: 'NOPE' }] });
const r8 = E.run({ catalog: cat2, checklistId: 'nfsa-acc', data, now: NOW });
eq('حرج 66.7% (بندان من تلاتة)', r8.classes.find(c => c.cls === 'H').pct, 66.7);
eq('فشل بسبب الحرج', r8.classes.find(c => c.cls === 'H').pass, false);
eq('النسبة العامة 4 من 6', r8.overall.pct, 66.7);
ok('ومع كده الحكم غير مطابق لأن قاعدة الحرج 100%', r8.overall.verdict === 'fail');
eq('الحكم fail', r8.overall.verdict, 'fail');

console.log('\n— الترتيب: الحرج الأول في الناقص —');
ok('أول ناقص حرج', r8.gaps[0].cls === 'H', r8.gaps.map(g => g.cls));

console.log('\n— تجميع المسؤولين والأقسام —');
const ownerQA = r8.byOwner.find(o => o.key === 'qa');
ok('مسؤول qa موجود', !!ownerQA);
const scoredOwners = r8.byOwner.filter(o => o.pct !== null);
ok('الأقل جاهزية الأول بين اللي ليهم نسبة', scoredOwners[0].pct === Math.min(...scoredOwners.map(o => o.pct)), r8.byOwner.map(o => o.key + ':' + o.pct));
ok('اللي مالوش نسبة بيتأخر', r8.byOwner[r8.byOwner.length - 1].pct === null);

console.log('\n— اللقطة والمقارنة —');
const s1 = E.snapshot(r5);
const s2 = E.snapshot(r);
const cmp = E.compare(s1, s2);
eq('الفرق +20', cmp.delta, 20);
eq('اتحسن: بند واحد', cmp.improved.length, 1);
eq('الحكم اتغير', cmp.verdict.from + '→' + cmp.verdict.to, 'fail→incomplete');

console.log('\n— الجملة التوضيحية —');
ok('فيها "مش حكم على الشغل"', /مش حكم على الشغل/.test(r.caveat), r.caveat);
ok('بتذكر البنود اليدوية', /2 بند محتاج إثبات يدوي/.test(r.caveat), r.caveat);
ok('بتذكر غير المنطبق', /1 بند مش منطبق/.test(r.caveat), r.caveat);

console.log('\n— محوّل QMS —');
const adapted = E.qmsAdapter({
  forms: [{ code: 'SN-F002', freq: 'daily', title: 'سجل تنفيذ النظافة' }],
  recs: [{ id: 'q1', kind: 'form', rec_key: 'SN-F002', data: { status: 'closed' }, saved_at: '2026-12-10T07:00:00+02:00' }],
  docState: { 'DOC-001': { state: 'valid', expiry: '2027-01-01' } },
  certs: {}
});
eq('سجلات مطبعة', adapted.records.length, 2);
eq('تردد النموذج', adapted.formFreq['SN-F002'], 'daily');
const r9 = E.run({ catalog, checklistId: 'nfsa-acc', data: adapted, now: NOW });
eq('البند 3 من بيانات QMS', r9.items[2].state, 'covered');
eq('البند 2 من مستند QMS', r9.items[1].state, 'covered');

console.log('\n— المتانة —');
try { E.run({ catalog, checklistId: 'ghost', data, now: NOW }); ok('قائمة غير موجودة ترمي خطأ', false); }
catch (e) { ok('قائمة غير موجودة ترمي خطأ', true); }
const r10 = E.run({ catalog, checklistId: 'nfsa-acc', data: {}, now: NOW });
eq('بيانات فاضية: نسبة 0 (ملفي مش بيثبت حاجة)', r10.overall.pct, 0);
eq('بيانات فاضية: الحكم غير مطابق مش خطأ', r10.overall.verdict, 'fail');
eq('بيانات فاضية: كل حاجة unverifiable أو missing', r10.totals.covered, 0);

const sum = E.summary(catalog, data, NOW);
eq('ملخص جهة واحدة', sum.length, 1);
eq('الملخص بيعرض النسبة', sum[0].pct, 80);


console.log('\n— مرفق فشل رفعه ما بيرفعش الرقم —');
{
  /* إثبات على البند اليدوي 4 برقم صح */
  const good = { manual: { 'nfsa-acc:4': { verified: true, by: 'مدير', at: '2026-12-10T08:00:00+02:00' } } };
  const r1 = E.run({ catalog, checklistId: 'nfsa-acc', data: good, now: NOW });
  const item1 = r1.items.filter(function (it) { return it.no === 4; })[0];
  eq('إثبات سليم = مغطى', item1.state, 'covered');

  /* نفس البند بمرفق فشل رفعه */
  const bad = { manual: { 'nfsa-acc:4': { verified: false, fileFailed: true, by: 'مدير', at: '2026-12-10T08:00:00+02:00' } } };
  const r2 = E.run({ catalog, checklistId: 'nfsa-acc', data: bad, now: NOW });
  const item2 = r2.items.filter(function (it) { return it.no === 4; })[0];
  eq('مرفق فشل = مش مغطى', item2.state, 'unverifiable');
  eq('وبيقول السبب', /المرفق ما اترفعش/.test(item2.bindings[0].why), true);
  eq('وما بيدخلش في النسبة', r2.totals.scored <= r1.totals.scored, true);

  /* ولو الصف جاله verified بالغلط ومعاه fileFailed، الفشل بيكسب */
  const both = { manual: { 'nfsa-acc:4': { verified: true, fileFailed: true, at: '2026-12-10T08:00:00+02:00' } } };
  const r3 = E.run({ catalog, checklistId: 'nfsa-acc', data: both, now: NOW });
  eq('fileFailed بيكسب verified', r3.items.filter(function (it) { return it.no === 4; })[0].state, 'unverifiable');
}

console.log('\n— الأخضر لازم يعني إن السيرفر عنده الورقة —');
{
  /* إثبات على الجهاز لسه ما وصلش للسجل العام */
  const pend = { manual: { 'nfsa-acc:4': { verified: true, pending: true, by: 'مدير', at: '2026-12-10T08:00:00+02:00' } } };
  const r1 = E.run({ catalog, checklistId: 'nfsa-acc', data: pend, now: NOW });
  const i1 = r1.items.filter(function (it) { return it.no === 4; })[0];
  eq('الصف المستني مش مغطي', i1.state, 'unverifiable');
  eq('والسبب مكتوب', /لسه ما وصلش للسجل العام/.test(i1.bindings[0].why), true);
  eq('والشاشة عارفة إنه على الجهاز', i1.bindings[0].pendingLocal, true);
  const base = E.run({ catalog, checklistId: 'nfsa-acc', data: {}, now: NOW });
  eq('وما بيدخلش في النسبة', r1.totals.scored, base.totals.scored);

  /* مفيش صف إثبات خالص، بس فيه علامة فشل رفع للبند */
  const fails = { fails: { 'nfsa-acc:4': { at: '2026-12-10T08:00:00+02:00', why: 'المرفق ما اترفعش' } } };
  const r2 = E.run({ catalog, checklistId: 'nfsa-acc', data: fails, now: NOW });
  const i2 = r2.items.filter(function (it) { return it.no === 4; })[0];
  eq('علامة الفشل لوحدها ما بتغطيش البند', i2.state, 'unverifiable');
  eq('وبتقول إن المرفق ما اترفعش', /المرفق ما اترفعش/.test(i2.bindings[0].why), true);
  eq('وما بتدخلش في النسبة', r2.totals.scored, base.totals.scored);

  /* صف قديم اتحفظ بالغلط: verified ومعاه fileError ومن غير مسار مرفق */
  const stale = { manual: { 'nfsa-acc:4': { verified: true, fileError: true, at: '2026-12-10T08:00:00+02:00' } } };
  const r3 = E.run({ catalog, checklistId: 'nfsa-acc', data: stale, now: NOW });
  eq('صف قديم بمرفق فاشل ما بيغطيش', r3.items.filter(function (it) { return it.no === 4; })[0].state, 'unverifiable');

  /* إثبات نصّي من غير مرفق (مش صورة) بيفضل صحيح */
  const text = { manual: { 'nfsa-acc:4': { verified: true, by: 'مدير', at: '2026-12-10T08:00:00+02:00' } } };
  const r4 = E.run({ catalog, checklistId: 'nfsa-acc', data: text, now: NOW });
  eq('إثبات مؤكد من السيرفر بيغطي', r4.items.filter(function (it) { return it.no === 4; })[0].state, 'covered');
}

console.log('\n— تاريخ الرقم —');
{
  /* قياس قديم: البند 3 مش مغطى، فالفئة I أقل من النهارده */
  const older = E.run({ catalog, checklistId: 'nfsa-acc', data: {}, now: new Date('2026-12-01T09:00:00+02:00') });
  const s1 = E.snapshot(older);
  const snaps = [s1];
  const rows1 = E.historyFor(snaps, 'nfsa-acc', older);
  eq('قياس واحد + النهارده', rows1.length, 1);
  eq('والنهارده مش مكرر لو نفس اليوم', rows1[0].delta, null);

  /* قياس تاني بعد يومين، الرقم أعلى */
  const newer = E.run({ catalog, checklistId: 'nfsa-acc', data: data, now: new Date('2026-12-05T09:00:00+02:00') });
  const rows2 = E.historyFor([s1, E.snapshot(newer)], 'nfsa-acc', newer);
  eq('صفين: القياسين', rows2.length, 2);
  eq('الأحدث الأول', new Date(rows2[0].at) > new Date(rows2[1].at), true);
  eq('الفرق محسوب بالعشري', typeof rows2[0].delta, 'number');
  eq('أكبر تغيير بيسمّي فئة', rows2[0].biggest && rows2[0].biggest.kind, 'class');
  eq('والتغيير موجب', rows2[0].biggest.points > 0, true);
  eq('القياس الأقدم مالوش فرق', rows2[1].delta, null);

  /* قياسين في نفس اليوم: واحد بس في التاريخ */
  const sameDay = E.run({ catalog, checklistId: 'nfsa-acc', data: {}, now: new Date('2026-12-05T18:00:00+02:00') });
  const rows3 = E.historyFor([s1, E.snapshot(newer)], 'nfsa-acc', sameDay);
  eq('نفس اليوم ما بيكررش', rows3.length, 2);
  eq('والقياس المحفوظ هو اللي بيتعرض', rows3[0].live === undefined, true);

  /* قائمة تانية ما بتتخلطش */
  eq('قائمة تانية مالهاش تاريخ هنا', E.historyFor([s1], 'cd-ida', older).length, 1);
}

console.log('\n— بنود الإثبات اليدوي —');
{
  const cat = { authorities: [{ id: 'hse', name: 'مكتب السلامة' }],
    checklists: [{ id: 'c', authority: 'hse', title: 'ق', active: true, classes: ['H'],
      scoring: { cats: { H: { min: 80, maxViol: 0 } } },
      items: [
        { no: 1, cls: 'H', text: 'بند بسجل', owner: 'hse', ev: [{ kind: 'form', code: 'HSE-EQ', window: 'month' }] },
        { no: 2, cls: 'H', text: 'سياسة مكتوبة', owner: 'hse', needsManual: true, ev: [{ kind: 'manual' }] },
        { no: 3, cls: 'H', text: 'حفظ السجلات', owner: 'hse', needsManual: true, ev: [{ kind: 'manual' }] }
      ] }] };
  const data = { records: [{ id: 'R1', kind: 'form', code: 'HSE-EQ', at: '2026-12-09', complete: true }], manual: {} };
  const r = E.run({ catalog: cat, checklistId: 'c', data, now: NOW });
  eq('عدد بنود الإثبات اليدوي', r.totals.manual, 2);
  eq('واللي لسه مفتوح منهم', r.totals.manualOpen, 2);
  eq('والبند متعلّم إنه يدوي', r.items.filter((i) => i.manual).map((i) => i.no), [2, 3]);
  ok('والبند اللي ليه سجل مش متعلّم يدوي', !r.items[0].manual);
  const data2 = { records: data.records, manual: { 'c:2': { verified: true, file: 'p.png', at: '2026-12-10' }, 'c:3': { verified: true, file: 'q.png', at: '2026-12-10' } } };
  const r2 = E.run({ catalog: cat, checklistId: 'c', data: data2, now: NOW });
  eq('بعد رفع الإثبات: مفيش يدوي مفتوح', r2.totals.manualOpen, 0);
  eq('بس العدد الكلي زي ما هو', r2.totals.manual, 2);
}

console.log('\n— مخزن على الجهاز بس (مش في المزامنة) —');
{
  const catLO = {
    version: 't', authorities: [{ id: 'x', name: 'X' }],
    checklists: [{ id: 'lo', authority: 'x', title: 'ق', active: true, classes: ['H'],
      scoring: { cats: { H: { min: 80, maxViol: 0 } } },
      items: [
        { no: 1, cls: 'H', text: 'مربوط بمخزن متزامن', owner: 'qa', ev: [{ kind: 'form', code: 'A', window: 'month' }] },
        { no: 2, cls: 'H', text: 'مربوط بمخزن على الجهاز', owner: 'qa', ev: [{ kind: 'form', code: 'B', window: 'month' }] }
      ] }]
  };
  const rLO = E.run({
    catalog: catLO, checklistId: 'lo', now: NOW,
    data: {
      records: [{ id: '1', kind: 'form', code: 'A', at: '2026-12-01', status: 'closed', complete: true }],
      localOnly: { B: 'الفحوصات على الجهاز بس — المخزن مش في المزامنة' }
    }
  });
  eq('البند المتزامن مغطى', rLO.items[0].state, 'covered');
  eq('بند المخزن المحلي مش متأكد', rLO.items[1].state, 'unverifiable');
  eq('وبيفضل في المقام', rLO.totals.scored, 2);
  eq('وبيتحسب مستني', rLO.totals.waiting, 1);
  eq('ومش مخالفة', rLO.classes[0].viol, 0);
  eq('والسبب مكتوب في سطر', /على الجهاز/.test(rLO.items[1].bindings[0].why), true);
  eq('وسطر الإغلاق مبيطلبش إثبات', /السبب في التطبيق/.test(rLO.items[1].close), true);
  eq('والبند ظاهر في الفجوات', rLO.gaps.filter((g) => g.no === 2).length, 1);
  eq('والرقم نزل بسببه', rLO.overall.pct, 50);
}

console.log('\n' + (fail ? '✗ فشل ' + fail + ' / نجح ' + pass : '✓ كل الاختبارات نجحت (' + pass + ')'));
process.exit(fail ? 1 : 0);
