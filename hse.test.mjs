/* اختبارات محوّل HSE — أشكال السجلات من كود hse.html نفسه، بدون شبكة.
   node test/hse.test.mjs */
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const E = require('./insp-engine.js');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
function eq(name, a, b) { ok(name + ' = ' + JSON.stringify(b), JSON.stringify(a) === JSON.stringify(b), a); }

/* سجلات بالشكل الحقيقي: id بحرف، date بصيغة YYYY-MM-DD، by، وبعضها فيه next */
const HSE_STORES = {
  'log/trn': [
    { id: 'Tk3f9a', who: 'كل الفريق', course: 'التوك بوكس: الوقاية من السقوط', date: '2026-12-08', next: '', note: 'توك ١٥ دقيقة', by: 'owner@hse' },
    { id: 'Tk3f9b', who: 'ورشة اللحام', course: 'أعمال اللحام الساخنة', date: '2026-02-11', next: '', note: '', by: 'owner@hse' }
  ],
  'log/eq': [
    { id: 'EIk3f9c', eqId: 'EQ-12', eqName: 'رافعة شوكية', lib: 'معدات', date: '2026-12-09', by: 'owner@hse', note: 'سليمة', items: { brake: true, horn: true }, upd: false, nx: '2026-12-16' },
    { id: 'EIk3f9d', eqId: 'EQ-13', eqName: 'ونش يدوي', lib: 'معدات', date: '2026-12-09', by: 'owner@hse', note: 'الفرامل ضعيفة', items: { brake: false, horn: true }, upd: true, nx: '2026-12-16' }
  ],
  'log/round': [{ id: 'Rk3f9e', date: '2026-12-10', by: 'owner@hse', note: 'جولة الوردية الصبح' }],
  'log/drill': [{ id: 'Dk3f9f', type: 'إخلاء', date: '2026-11-20', by: 'owner@hse' }],
  'risk/list': [{ p: 4, s: 3, hazard: 'سقوط من ارتفاع', date: '2026-12-01' }],
  'log/inc': [{ id: 'Ik3f9g', date: '2026-12-05', status: 'closed', note: 'إصابة بسيطة' }]
};

function loadHse(stores) {
  const store = {};
  globalThis.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  };
  globalThis.getJ = (k) => {
    const v = stores[k];
    return v === undefined ? null : JSON.parse(JSON.stringify(v));
  };
  /* الدور زي ما التطبيق بيحطه: window.CLOUD.role من صف العضو */
  globalThis.CLOUD = { company: { id: 'co-hse', name: 'مصنع الرواد' }, role: stores.__role || '', me: { name: 'أحمد' } };
  delete require.cache[require.resolve('./insp-adapter-hse.js')];
  require('./insp-adapter-hse.js');
  return globalThis.InspHse;
}

const H = loadHse(HSE_STORES);

console.log('\n— خريطة الحقول —');
const map = H.map();
eq('كل مفتاح HSE ليه كود', map.filter((m) => !m.code).length, 0);
eq('التدريب', map.filter((m) => m.store === 'log/trn')[0].code, 'HSE-TRN');
eq('المعدات', map.filter((m) => m.store === 'log/eq')[0].code, 'HSE-EQ');
eq('مفيش كود مكرر', new Set(map.map((m) => m.code)).size, map.length);

console.log('\n— تحويل السجل —');
const trn = H.norm('log/trn', HSE_STORES['log/trn'][0]);
eq('الكود', trn.code, 'HSE-TRN');
eq('التاريخ من date', trn.at, '2026-12-08');
eq('العنوان من course', trn.label, 'التوك بوكس: الوقاية من السقوط');
eq('اللي عمله من by', trn.by, 'owner@hse');
eq('سجل كامل افتراضياً', trn.complete, true);
const eq1 = H.norm('log/eq', HSE_STORES['log/eq'][0]);
eq('المعدات: كود', eq1.code, 'HSE-EQ');
eq('المعدات: الفحص الجاي من nx', eq1.due, '2026-12-16');
eq('المعدات: الاسم من eqName', eq1.label, 'رافعة شوكية');
eq('فحص بند ناقص = جزئي', H.norm('log/eq', HSE_STORES['log/eq'][1]).complete, false);

console.log('\n— البيانات اللي المحرك بياخدها —');
const d = H.data();
eq('تمانية سجلات من ستة مفاتيح', d.records.length, 8);
eq('كلها من نوع form', d.records.filter((r) => r.kind === 'form').length, 8);
eq('مفيش إثبات يدوي من HSE', Object.keys(d.manual).length, 0);
eq('عناوين الأكواد موجودة', !!d.formTitles['HSE-TRN'], true);

console.log('\n— المحرك بيقرا سجلات HSE صح —');
const catalog = {
  authorities: [{ id: 'hse', name: 'مكتب السلامة والصحة المهنية' }],
  checklists: [{
    id: 'hse-ohs', authority: 'hse', title: 'اشتراطات السلامة', active: true,
    classes: ['H'], scoring: { cats: { H: { min: 80, maxViol: 3 } } },
    items: [
      { no: 1, cls: 'H', sec: 's1', text: 'تدريب العاملين موثّق', owner: 'hse', ev: [{ kind: 'form', code: 'HSE-TRN', window: 'year' }] },
      { no: 2, cls: 'H', sec: 's1', text: 'فحص المعدات', owner: 'hse', ev: [{ kind: 'form', code: 'HSE-EQ', window: 'period' }] },
      { no: 3, cls: 'H', sec: 's1', text: 'جولة تفتيش لكل وردية', owner: 'hse', ev: [{ kind: 'form', code: 'HSE-ROUND', window: 'period' }] },
      { no: 4, cls: 'H', sec: 's1', text: 'سجل المخلفات', owner: 'hse', ev: [{ kind: 'form', code: 'HSE-WASTE', window: 'period' }] }
    ]
  }]
};
const NOW = new Date('2026-12-10T09:00:00+02:00');
const run = E.run({ catalog, checklistId: 'hse-ohs', data: d, now: NOW });
eq('التدريب مغطى (سجل داخل السنة)', run.items[0].state, 'covered');
eq('فحص المعدات مغطى (سجل النهاردة)', run.items[1].state, 'covered');
eq('الجولة مغطاة', run.items[2].state, 'covered');
eq('سجل المخلفات ناقص (مفيش سجلات)', run.items[3].state, 'missing');
eq('النسبة 3 من 4', run.overall.pct, 75);
eq('المخالفة واحدة', run.classes[0].viol, 1);
ok('البند الناقص في القائمة', run.gaps.filter((g) => g.no === 4).length === 1);

console.log('\n— السجل القديم ما بيغطيش —');
const stale = { records: d.records.filter((r) => r.code !== 'HSE-ROUND'), manual: {}, fails: {}, formFreq: {}, formTitles: {}, docTitles: {}, itemNotes: {} };
stale.records.push({ id: 'Rold', kind: 'form', code: 'HSE-ROUND', at: '2026-08-01', complete: true, label: 'جولة قديمة' });
const run2 = E.run({ catalog, checklistId: 'hse-ohs', data: stale, now: NOW });
eq('جولة من ٤ شهور ما بتغطيش الوردية', run2.items[2].state, 'missing');

console.log('\n— المحوّل ما بيكتبش —');
const api = Object.keys(globalThis.InspHse);
eq('مفيش أي دالة كتابة في السطح المصدَّر', api.filter((k) => /save|push|write|delete|sync|upload/i.test(k)), []);
ok('مفيش نداء سيرفر', typeof globalThis.sbFetch === 'undefined');

console.log('\n— القراءة من التخزين المحلي لما getJ مش موجودة —');
{
  const store = { 'hse_sys_v1:log/waste': JSON.stringify([{ id: 'Wk3f9h', date: '2026-12-10', type: 'زيوت' }]) };
  globalThis.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  };
  delete globalThis.getJ;
  delete require.cache[require.resolve('./insp-adapter-hse.js')];
  require('./insp-adapter-hse.js');
  const d2 = globalThis.InspHse.data();
  eq('سجل المخلفات اتقرا من التخزين', d2.records.filter((r) => r.code === 'HSE-WASTE').length, 1);
  eq('وبكود المخلفات', d2.records[0].code, 'HSE-WASTE');
  eq('وما كتبش أي مفتاح', Object.keys(store).length, 1);
}

console.log('\n— كتالوج مكتب السلامة —');
{
  global.window = global;
  require('./insp-catalog-hse.js');
  require('./insp-editor.js');
  const CAT = globalThis.INSP_HSE_CATALOG;
  const H2 = loadHse(HSE_STORES);
  const codes = {};
  H2.map().forEach((m) => { codes[m.code] = 1; });
  const v = globalThis.InspEditor.validate(CAT, { formCodes: codes, docCodes: {} });
  eq('الكتالوج سليم: مفيش أخطاء', v.errors, []);
  const items = CAT.checklists[0].items;
  eq('عدد البنود', items.length, 24);
  eq('كل بند ليه ربط أو إثبات يدوي', items.filter((i) => !i.ev || !i.ev.length).length, 0);
  eq('البنود اللي محتاجة إثبات يدوي متعلّمة', items.filter((i) => i.needsManual).length, 3);
  eq('وكل واحد منهم مكتوب جنبه يتعمل إيه', items.filter((i) => i.needsManual && !i.manualNote).length, 0);
  eq('كل بند مربوط بكود موجود في المحوّل', items.filter((i) => i.ev[0].kind === 'form' && !codes[i.ev[0].code]).length, 0);
  eq('كل بند حرج له مرجع قانوني', items.filter((i) => i.cls === 'H' && !i.ref).length, 0);
  ok('قاعدة الحساب مكتوبة ومصدرها صريح', /مفيش قاعدة درجة منشورة/.test(CAT.ruleSource), CAT.ruleSource);

  /* المحرك بيحسب الكتالوج ده على سجلات HSE الحقيقية */
  const runH = E.run({ catalog: CAT, checklistId: 'hse-ohs', data: H2.data(), now: NOW });
  eq('البنود كلها داخلة الحساب أو متعلّمة', runH.totals.items, 24);
  ok('فيه بنود مغطاة من السجلات', runH.totals.covered >= 3, runH.totals);
  ok('وفيه نواقص مسمّاة', runH.gaps.length > 0);
  ok('والرقم مش مية', runH.overall.pct === null || runH.overall.pct < 100, runH.overall.pct);
  eq('والحكم مش مطابق', runH.overall.verdict === 'fail', true);
}

console.log('\n— الشد على الحقول: مقفول افتراضياً —');
{
  const H3 = loadHse({
    'log/trn': [{ id: 'T1', course: 'الوقاية من السقوط', date: '2026-12-08' }]   /* من غير who */
  });
  const cat = {
    authorities: [{ id: 'hse', name: 'مكتب السلامة' }],
    checklists: [{ id: 'c', authority: 'hse', title: 'ق', active: true, classes: ['H'],
      scoring: { cats: { H: { min: 80, maxViol: 3 } } },
      items: [{ no: 1, cls: 'H', text: 'تدريب موثّق', owner: 'hse', ev: [{ kind: 'form', code: 'HSE-TRN', window: 'year' }] }] }]
  };
  const off = H3.data();
  eq('من غير شد: السجل كامل', off.records[0].complete, true);
  eq('من غير شد: البند مغطى', E.run({ catalog: cat, checklistId: 'c', data: off, now: NOW }).items[0].state, 'covered');

  const on = H3.data({ strict: ['log/trn'] });
  eq('بالشد: السجل ناقص', on.records[0].complete, false);
  ok('وبيقول ناقص إيه بالعربي', /اللي اتدرب/.test(on.records[0].partialWhy || ''), on.records[0].partialWhy);
  const runOn = E.run({ catalog: cat, checklistId: 'c', data: on, now: NOW });
  eq('وبالشدة: البند جزئي', runOn.items[0].state, 'partial');
  eq('وبالشدة: مخالفة', runOn.classes[0].viol, 1);

  /* الشد على نوع ما بيمسش نوع تاني */
  const H4 = loadHse({ 'log/eq': [{ id: 'E1', eqName: 'رافعة', date: '2026-12-09', by: 'x', items: { brake: true } }] });
  eq('مفتاح تاني ما بيتأثرش', H4.data({ strict: ['log/trn'] }).records[0].complete, true);
  eq('ولما يتسمى هو، بيتأثر', H4.data({ strict: ['log/eq'] }).records[0].complete, true);  /* الفحص ده كامل فعلاً */
  const H5 = loadHse({ 'log/eq': [{ id: 'E2', eqName: 'ونش', date: '2026-12-09', items: { brake: true } }] });  /* من غير by */
  eq('فحص من غير اللي عمله = ناقص', H5.data({ strict: ['log/eq'] }).records[0].complete, false);

  /* جدول الحقول المطلوبة نفسه */
  const rm = H3.requiredMap();
  eq('سبعة أنواع', rm.length, 7);
  eq('الأنواع', rm.map((x) => x.store), ['log/eqinsp', 'log/eq', 'log/trn', 'log/inc', 'inv/list', 'log/drill', 'log/perm']);
  const inc = rm.filter((x) => x.store === 'log/inc')[0];
  eq('حقول الحادث المسجل من شكل السجل', inc.fields.filter((f) => f.source === 'shape').length, 3);
  const inv = rm.filter((x) => x.store === 'inv/list')[0];
  eq('حقول التحقيق من شكل السجل', inv.fields.filter((f) => f.source === 'shape').length, 4);
  eq('والسبب الجذري والإجراءات مطلوبين للقفل', inv.fields.filter((f) => f.rule).length, 2);
  const eqf = rm.filter((x) => x.store === 'log/eqinsp')[0];
  eq('حقول الفحص من شكل السجل', eqf.fields.filter((f) => f.source === 'shape').length, 4);
  const card = rm.filter((x) => x.store === 'log/eq')[0];
  eq('حقول بطاقة المعدة من شكل السجل', card.fields.map((f) => f.field), ['name', 'last', 'by']);
}

console.log('\n— استكمال السجل الناقص —');
{
  const H6 = loadHse({
    'log/eq': [{ id: 'E9', eqName: 'رافعة شوكية', date: '2026-12-09', items: { brake: true } }]  /* من غير by */
  });
  const opts = { strict: ['log/eq'] };
  const plan = H6.repairPlan('log/eq', 'E9', opts);
  eq('الخطة بتقول ناقص إيه', plan.missing, [{ field: 'by', label: 'اللي عمله' }]);
  eq('ومفيش مسار حفظ في الاختبار', plan.canRepair, false);

  /* من غير اسم ما بيتقبلش */
  const noName = await H6.applyRepair({ store: 'log/eq', id: 'E9', values: { by: 'م. سامي' }, opts });
  eq('من غير اسم: مرفوض', noName.ok, false);
  ok('وبيقول السبب', /اسم اللي عدّل/.test(noName.err), noName.err);

  /* من غير مسار حفظ في التطبيق ما بنكتبش */
  const noHook = await H6.applyRepair({ store: 'log/eq', id: 'E9', values: { by: 'م. سامي' }, by: 'م. سامي', opts });
  eq('من غير مسار حفظ: مرفوض', noHook.ok, false);
  ok('وبيقول إن التعديل لازم يمر على التطبيق', /تطبيق السلامة/.test(noHook.err), noHook.err);
  ok('وبيرجّع سجل التعديل جاهز', !!(noHook.log && noHook.log.by === 'م. سامي'), noHook.log);

  /* مسار الحفظ موجود: بيتنادى التطبيق، والتعديل بيتسجل */
  const calls = [];
  globalThis.hseApplyPatch = (p) => { calls.push(p); return { ok: true }; };
  const done = await H6.applyRepair({ store: 'log/eq', id: 'E9', values: { by: 'م. سامي' }, by: 'م. سامي', opts });
  eq('اتحفظ', done.ok, true);
  eq('التطبيق هو اللي اتحفظ', calls.length, 1);
  eq('التعديل فيه اللي عمله', done.log.by, 'م. سامي');
  ok('وفيه وقته', !!Date.parse(done.log.at), done.log.at);
  eq('وفيه اللي اتغير', done.log.changes.by.to, 'م. سامي');
  eq('والسجل بيتسجل كتعديل استكمال', done.log.kind, 'insp-repair');

  /* تعديل من غير تغيير حقيقي ما بيتحفظش */
  const same = await H6.applyRepair({ store: 'log/eq', id: 'E9', values: { eqName: 'رافعة شوكية' }, by: 'م. سامي', opts });
  eq('من غير تغيير: مرفوض', same.ok, false);
  eq('وما نداش التطبيق', calls.length, 1);

  /* سجل مش موجود */
  const ghost = await H6.applyRepair({ store: 'log/eq', id: 'nope', values: { by: 'x' }, by: 'x', opts });
  eq('سجل مش موجود: مرفوض', ghost.ok, false);

  delete globalThis.hseApplyPatch;
}

console.log('\n— السجل الناقص بيبان في المحرك كسجل قابل للاستكمال —');
{
  const H7 = loadHse({ 'log/eq': [{ id: 'E7', eqName: 'ونش', date: '2026-12-09', items: { brake: true } }] });
  const cat = {
    authorities: [{ id: 'hse', name: 'مكتب السلامة' }],
    checklists: [{ id: 'c', authority: 'hse', title: 'ق', active: true, classes: ['H'],
      scoring: { cats: { H: { min: 80, maxViol: 3 } } },
      items: [{ no: 1, cls: 'H', text: 'فحص المعدات موثق', owner: 'hse', ev: [{ kind: 'form', code: 'HSE-EQ', window: 'month' }] }] }]
  };
  const r = E.run({ catalog: cat, checklistId: 'c', data: H7.data({ strict: ['log/eq'] }), now: NOW });
  const b = r.items[0].bindings[0];
  eq('الحالة جزئي', b.state, 'partial');
  eq('ومعاه رقم السجل', b.recId, 'E7');
  eq('والمفتاح', b.store, 'log/eq');
  eq('وناقص إيه', b.missing, ['by']);
  ok('والسبب بيقول الناقص بالعربي', /ناقص: اللي عمله/.test(b.why), b.why);
}

console.log('\n— مسار الحفظ اللي التطبيق وفّره (HSE_SAVE_PATCH) —');
{
  const H = loadHse({ 'log/eq': [{ id: 'E9', eqName: 'ونش', date: '2026-12-09', items: { brake: true } }] });
  /* التطبيق بيحفظ ويرجع وقت واسم */
  let got = null;
  globalThis.HSE_SAVE_PATCH = (a) => {
    got = a;
    if (!a.editedBy) return { ok: false, error: 'الاسم مطلوب' };
    return { ok: true, at: '2026-12-10T10:00:00+02:00', store: a.store, id: a.id, by: a.editedBy, fields: a.patch };
  };
  const r = await H.applyRepair({ store: 'log/eq', id: 'E9', values: { by: 'م. سامي' }, by: 'م. سامي' });
  eq('الحفظ نجح', r.ok, true);
  eq('بنفس توقيع الدالة: store', got.store, 'log/eq');
  eq('وid', got.id, 'E9');
  eq('والباتش فيه الحقل اللي اتغير بس', got.patch, { by: 'م. سامي' });
  eq('والاسم من اللي كتبه', got.editedBy, 'م. سامي');
  ok('والدور بيتبعت كحقل موجود', 'role' in got, Object.keys(got));
  eq('ووقت التعديل اللي رجع اتسجل', r.log.at, '2026-12-10T10:00:00+02:00');

  /* الرفض بيوصل بنصه العربي مش برسالة عامة */
  globalThis.HSE_SAVE_PATCH = () => ({ ok: false, error: 'مفيش صلاحية تعديل' });
  const r2 = await H.applyRepair({ store: 'log/eq', id: 'E9', values: { by: 'م. هدى' }, by: 'م. هدى' });
  eq('رفض التطبيق بيتبعت زي ما هو', r2.err, 'مفيش صلاحية تعديل');

  /* من غير اسم: المحوّل بيرفض قبل ما ينادي التطبيق */
  let called = 0;
  globalThis.HSE_SAVE_PATCH = () => { called++; return { ok: true }; };
  const r3 = await H.applyRepair({ store: 'log/eq', id: 'E9', values: { by: 'س' }, by: '  ' });
  eq('من غير اسم: مرفوض', r3.ok, false);
  eq('والتطبيق ما اتناداش', called, 0);

  /* من غير دالة حفظ: بيرفض وبيقول السبب، ما بيكتبش بنفسه */
  delete globalThis.HSE_SAVE_PATCH;
  const r4 = await H.applyRepair({ store: 'log/eq', id: 'E9', values: { by: 'م. سامي' }, by: 'م. سامي' });
  eq('من غير مسار حفظ: مرفوض', r4.ok, false);
  ok('والسبب بيقول إن مسار الحفظ مش متاح', /مسار الحفظ مش متاح/.test(r4.err), r4.err);
}

console.log('\n— أثر التعديل جوه السجل نفسه —');
{
  /* التطبيق بيكتب أثر التعديل في خاصية اسمها editLog بالحرف:
     {at, by, role, fields:{اسم الحقل:{from,to}}} */
  const H = loadHse({
    'log/eq': [{
      id: 'E10', eqName: 'ونش', date: '2026-12-09', items: { brake: true }, by: 'م. سامي',
      editLog: [{ at: '2026-12-10T11:00:00+02:00', by: 'م. سامي', role: 'editor', fields: { by: { from: null, to: 'م. سامي' } } }]
    }]
  });
  const d = H.data({ strict: ['log/eq'] });
  const rec = d.records.filter((r) => r.id === 'E10')[0];
  eq('التعديل اللي في editLog اتقرا', rec.edited.by, 'م. سامي');
  eq('وحقله', rec.edited.changed, ['by']);
  eq('والدور اتترجم', rec.edited.role, 'editor');
  ok('والسطر فيه الدور بالعربي', /محرر/.test(rec.edited.text), rec.edited.text);
  ok('والسطر بيقول مين وامتى', /اتعدّل بواسطة م. سامي/.test(rec.edited.text), rec.edited.text);

  /* مصفوفة فيها by مش editLog ما بتتقريش كأثر تعديل */
  const H2 = loadHse({
    'log/eq': [{ id: 'E11', eqName: 'ونش', date: '2026-12-09', items: { brake: true },
      notes: [{ by: 'حد', fields: { by: { to: 'حد' } } }] }]
  });
  eq('مصفوفة تانية مش أثر تعديل', H2.data().records[0].edited, null);

  /* الدور من مكانه الوحيد، والفاضي بيتكتب «دور غير مسجل» */
  /* CLOUD في التطبيق const على مستوى الصفحة مش على window؛ في الاختبار بنحطه
     على globalThis، والقراءة بالاسم الأول هي اللي بتشتغل في الحالتين. */
  eq('الدور من CLOUD.role', H.roleOf(), '');
  eq('والفاضي بيتقال صريح', H.roleLabel(''), 'دور غير مسجل');
  eq('والدور المعروف بالعربي', H.roleLabel('owner'), 'مالك');
  const H3b = loadHse({ 'log/eq': [], __role: 'owner' });
  eq('الدور لما العضو مسجل', H3b.roleOf(), 'owner');
}

console.log('\n— أثر التعديل بيبان مع السجل —');
{
  /* التطبيق عنده سجل تغييرات فيه تعديل استكمال على السجل E7 */
  const H8 = loadHse({
    'log/eq': [{ id: 'E7', eqName: 'ونش', date: '2026-12-09', by: 'م. سامي', items: { brake: true } }],
    'log/audit': [{ kind: 'insp-repair', at: '2026-12-10T09:30:00+02:00', by: 'م. سامي', store: 'log/eq', id: 'E7',
      changes: { by: { from: null, to: 'م. سامي' } } }]
  });
  const d = H8.data({ strict: ['log/eq'] });
  const rec = d.records.filter((r) => r.id === 'E7')[0];
  eq('التعديل متقرا مع السجل', rec.edited.by, 'م. سامي');
  eq('ووقته', rec.edited.at, '2026-12-10T09:30:00+02:00');
  eq('واللي اتغير', rec.edited.changed, ['by']);
  ok('والسطر مكتوب بالعربي', /اتعدّل بواسطة م. سامي/.test(rec.edited.text), rec.edited.text);
  ok('وفيه اللي اتغير باسمه العربي', /اللي عمله/.test(rec.edited.text), rec.edited.text);

  /* السجل اللي ما اتعدلش ما لوش سطر */
  eq('سجل ما اتعدلش: مفيش أثر', H8.editsFor('log/eq', 'E404'), null);

  /* والمحرك بيوصل الأثر للشاشة */
  const cat = {
    authorities: [{ id: 'hse', name: 'مكتب السلامة' }],
    checklists: [{ id: 'c', authority: 'hse', title: 'ق', active: true, classes: ['H'],
      scoring: { cats: { H: { min: 80, maxViol: 3 } } },
      items: [{ no: 1, cls: 'H', text: 'فحص المعدات موثق', owner: 'hse', ev: [{ kind: 'form', code: 'HSE-EQ', window: 'month' }] }] }]
  };
  const r = E.run({ catalog: cat, checklistId: 'c', data: d, now: NOW });
  eq('البند بقى مغطى بعد الاستكمال', r.items[0].state, 'covered');
  eq('والأثر واصل للربط', r.items[0].bindings[0].edited.by, 'م. سامي');

  /* التعديلات بتتقرا من دالة التطبيق لو موجودة */
  delete globalThis.hseEditLog;
  globalThis.hseEditLog = () => [{ kind: 'insp-repair', at: '2026-12-10', by: 'م. هدى', store: 'log/eq', id: 'E7', changes: { by: { to: 'م. هدى' } } }];
  const H9 = loadHse({ 'log/eq': [{ id: 'E7', eqName: 'ونش', date: '2026-12-09', items: { brake: true } }] });
  eq('بيقرا من دالة التطبيق الأول', H9.data().records[0].edited.by, 'م. هدى');
  delete globalThis.hseEditLog;
}

console.log('\n— مخزن مش متزامن —');
{
  delete globalThis.SY_MAP;
  const Hlo = loadHse(HSE_STORES);
  eq('مخزن الفحص متعلّم إنه على الجهاز بس', Object.keys(Hlo.data().localOnly), ['HSE-EQINSP']);
  const cat = {
    authorities: [{ id: 'hse', name: 'مكتب السلامة' }],
    checklists: [{ id: 'c', authority: 'hse', title: 'ق', active: true, classes: ['H'],
      scoring: { cats: { H: { min: 80, maxViol: 3 } } },
      items: [{ no: 18, cls: 'H', text: 'فحص دوري لكل معدة', owner: 'hse', ev: [{ kind: 'form', code: 'HSE-EQINSP', window: 'month' }] }] }]
  };
  const r = E.run({ catalog: cat, checklistId: 'c', data: Hlo.data(), now: NOW });
  eq('البند مش متأكد', r.items[0].state, 'unverifiable');
  eq('وبيفضل في المقام', r.totals.scored, 1);
  eq('والسبب بيقول المزامنة', /مزامنة/.test(r.items[0].bindings[0].why), true);

  /* لو التطبيق ضاف المخزن لخريطة المزامنة، العلامة تتشال لوحدها */
  globalThis.SY_MAP = { 'log/eqinsp': true };
  const Hsync = loadHse(HSE_STORES);
  eq('بعد المزامنة مفيش علامة', Object.keys(Hsync.data().localOnly), []);
  delete globalThis.SY_MAP;
}

console.log(fail ? ('✗ فشل ' + fail + ' من ' + (pass + fail)) : ('✓ كل الاختبارات نجحت (' + pass + ')'));
process.exit(fail ? 1 : 0);
