/* insp-catalog-hse.js — كتالوج مكتب السلامة والصحة المهنية (HSE).
   البيانات دي هي اللي المحوّل insp-adapter-hse.js بيملاها، والمحرك insp-engine.js
   بيحسب منها. كل بند مأخوذ من قايمة الالتزام اللي جوه تطبيق السلامة نفسه،
   وكل مرجع قانوني زي ما هو مكتوب هناك.

   قاعدة الربط: البند بيتربط بسجل حقيقي من سجلات HSE (بالكود اللي في المحوّل).
   البند اللي مفيش له سجل في التطبيق بيتعلّم إثبات يدوي، ومكتوب جنبه إيه اللي
   يتعمل بالظبط — ما بنخترعش سجل عشان الرقم يطلع.

   قاعدة الحساب: مكتب السلامة ما نشرش قاعدة درجة منشورة، فالكتالوج بيستخدم
   قاعدة المحرك الافتراضية (٨٠٪ وصفر مخالفات للحرج) وده مكتوب هنا صريح
   لحد ما الجهة تنشر قاعدتها. */
(function (root) {
  'use strict';

  var CATALOG = {
    version: 'hse-1',
    ruleSource: 'مفيش قاعدة درجة منشورة من مكتب السلامة — المستخدم الحد الافتراضي (٨٠٪، وصفر مخالفات في الحرج) لحد ما الجهة تنشر قاعدتها.',
    authorities: [{ id: 'hse', name: 'مكتب السلامة والصحة المهنية', short: 'السلامة' }],
    checklists: [{
      id: 'hse-ohs',
      authority: 'hse',
      code: 'HSE-OHS',
      edition: '01',
      title: 'اشتراطات السلامة والصحة المهنية',
      active: true,
      classes: ['H', 'I'],
      scoring: {
        cats: { H: { min: 80, maxViol: 0 }, I: { min: 80, maxViol: 3 } },
        default: { min: 80, maxViol: 0 }
      },
      sections: [
        { id: 's1', title: 'الإخطار والإحصائيات', ref: 'قرار 248/2026' },
        { id: 's2', title: 'التدريب والفحص الطبي', ref: 'قرار 249/2026 وقانون العمل 14/2025' },
        { id: 's3', title: 'المخاطر والطوارئ', ref: 'قانون العمل 14/2025' },
        { id: 's4', title: 'الوقاية والحماية', ref: 'قانون العمل 14/2025 — الكتاب الرابع' },
        { id: 's5', title: 'التوثيق والحفظ', ref: 'قرار 248/2026' }
      ],
      items: [
        /* ---------- الإخطار والإحصائيات ---------- */
        { no: 1, cls: 'H', sec: 's1', owner: 'hse',
          text: 'إخطار الحادث الجسيم خلال ٢٤ ساعة (٤٨ ساعة لو بره المنشأة)',
          ref: 'قرار 248/2026 — المادة (4)',
          ev: [{ kind: 'form', code: 'HSE-INV', window: 'year' }] },
        { no: 2, cls: 'H', sec: 's1', owner: 'hse',
          text: 'إخطار المرض المهني خلال ٢٤ ساعة من ورود تقرير التأمين الصحي',
          ref: 'قرار 248/2026 — المادة (4)، نموذج 2',
          ev: [{ kind: 'form', code: 'HSE-FORM', window: 'year' }] },
        { no: 3, cls: 'H', sec: 's1', owner: 'hse',
          text: 'الإحصائية النصف سنوية (٣٠ عامل فأكثر) خلال النصف الأول من يناير ويوليو',
          ref: 'قرار 248/2026 — المادة (6)',
          ev: [{ kind: 'form', code: 'HSE-STAT', window: 'year' }] },
        { no: 4, cls: 'I', sec: 's1', owner: 'hse',
          text: 'تحليل الإحصائيات واستخلاص المؤشرات لخطط الوقاية',
          ref: 'قرار 248/2026 — المادتان (8) و(9)',
          ev: [{ kind: 'form', code: 'HSE-CA', window: 'quarter' }] },

        /* ---------- التدريب والفحص الطبي ---------- */
        { no: 5, cls: 'H', sec: 's2', owner: 'hse',
          text: 'تدريب العاملين على مخاطر شغلهم ووسائل الوقاية',
          ref: 'قرار 249/2026 — المادتان (19) و(20)',
          ev: [{ kind: 'form', code: 'HSE-TRN', window: 'year' }] },
        { no: 6, cls: 'I', sec: 's2', owner: 'hse',
          text: 'تدريب متقدم في السلامة يتجدد كل سنتين',
          ref: 'قرار 249/2026 — المادة (20)',
          ev: [{ kind: 'form', code: 'HSE-TRN', window: '24m' }] },
        { no: 7, cls: 'H', sec: 's2', owner: 'hse',
          text: 'الفحص الطبي الدوري للعاملين المعرضين للمخاطر',
          ref: 'قانون العمل 14/2025 — الكتاب الرابع',
          ev: [{ kind: 'form', code: 'HSE-MED', window: 'year' }] },
        { no: 8, cls: 'I', sec: 's2', owner: 'hse',
          text: 'لجنة السلامة واجتماعاتها (شهري للمتوسطة والعالية)',
          ref: 'قرار 249/2026 — المادة (9)',
          ev: [{ kind: 'form', code: 'HSE-TBT', window: 'month' }] },

        /* ---------- المخاطر والطوارئ ---------- */
        { no: 9, cls: 'H', sec: 's3', owner: 'hse',
          text: 'تقييم المخاطر لكل مهمة واعتماده',
          ref: 'قانون العمل 14/2025 — المادة (253)',
          ev: [{ kind: 'form', code: 'HSE-RISK', window: 'year' }] },
        { no: 10, cls: 'H', sec: 's3', owner: 'hse',
          text: 'خطة طوارئ مكتوبة واختبارها وإخطار الجهة المختصة بها',
          ref: 'قانون العمل 14/2025 — المادة (253)',
          ev: [{ kind: 'form', code: 'HSE-DRILL', window: 'year' }] },
        { no: 11, cls: 'H', sec: 's3', owner: 'hse',
          text: 'تصريح عمل مكتوب قبل أي عمل غير روتيني أو عالي الخطورة',
          ref: 'قرار 249/2026 — المادة (5) بند (8)',
          ev: [{ kind: 'form', code: 'HSE-PREQ', window: 'month' }] },
        { no: 12, cls: 'I', sec: 's3', owner: 'hse',
          text: 'القياس الدوري للضوضاء المستمرة والارتجاجية وتوثيق المطابقة',
          ref: 'قرار 250/2026 — المادة (11)',
          ev: [{ kind: 'form', code: 'HSE-ENV', window: 'year' }] },
        { no: 13, cls: 'I', sec: 's3', owner: 'hse',
          text: 'صحيفة سلامة (SDS) لكل مادة خطرة وتدريب العاملين عليها',
          ref: 'قرار 250/2026 — المادة (52) بند (5)',
          ev: [{ kind: 'form', code: 'HSE-CHEM', window: 'year' }] },

        /* ---------- الوقاية والحماية ---------- */
        { no: 14, cls: 'H', sec: 's4', owner: 'hse',
          text: 'توفير مهمات الوقاية مجانًا وتدريب العاملين على استعمالها',
          ref: 'قانون العمل 14/2025 — المادة (267)',
          ev: [{ kind: 'form', code: 'HSE-PPE', window: 'year' }] },
        { no: 15, cls: 'H', sec: 's4', owner: 'hse',
          text: 'الإسعافات الأولية: صندوق بمحتوياته وتواريخ صلاحيتها وممرض مؤهل لكل وردية',
          ref: 'قانون العمل 14/2025 — المادة (270)',
          ev: [{ kind: 'form', code: 'HSE-FIRSTAID', window: 'month' }] },
        { no: 16, cls: 'H', sec: 's4', owner: 'hse',
          text: 'الحماية من الحريق: طفايات صالحة وفحص دوري موثق',
          ref: 'قانون العمل 14/2025 — المادة (251)',
          ev: [{ kind: 'form', code: 'HSE-EXT', window: 'month' }] },
        { no: 17, cls: 'H', sec: 's4', owner: 'hse',
          text: 'سجل فحص يومي لكل وردية',
          ref: 'قانون العمل 14/2025 — المادة (269)',
          ev: [{ kind: 'form', code: 'HSE-ROUND', window: 'day' }] },
        { no: 18, cls: 'I', sec: 's4', owner: 'hse',
          text: 'فحص دوري موثق لكل معدة قبل الاستخدام',
          ref: 'سجل المعدات — ممارسة داخلية',
          ev: [{ kind: 'form', code: 'HSE-EQ', window: 'month' }] },

        /* ---------- التوثيق والحفظ ---------- */
        { no: 19, cls: 'I', sec: 's5', owner: 'hse',
          text: 'نسختان موثقتان من الإحصائية عند الطلب خلال ١٥ يوم + نسخة محفوظة',
          ref: 'قرار 248/2026 — المادة (6)',
          ev: [{ kind: 'form', code: 'HSE-FILING', window: 'year' }] },
        { no: 20, cls: 'H', sec: 's5', owner: 'hse',
          text: 'حفظ سجلات السلامة ثلاث سنوات وإتاحتها للمفتش',
          ref: 'قرار 248/2026 — المادة (7)',
          needsManual: true,
          manualNote: 'مفيش سجل في التطبيق بيثبت الحفظ نفسه. الإثبات: صورة من أرشيف السجلات أو محضر إتاحة للمفتش.',
          ev: [{ kind: 'manual' }] },
        { no: 21, cls: 'I', sec: 's5', owner: 'hse',
          text: 'سياسة سلامة وصحة مهنية مكتوبة ومعتمدة من صاحب العمل',
          ref: 'قرار 249/2026 — المادة (3) بند (2)',
          needsManual: true,
          manualNote: 'السياسة موجودة في بيانات المنشأة بس مش سجل. الإثبات: صورة السياسة موقعة من صاحب العمل.',
          ev: [{ kind: 'manual' }] },
        { no: 22, cls: 'I', sec: 's5', owner: 'hse',
          text: 'سياسة مكتوبة لمنع العنف والتحرش وقناة تبليغ سرية',
          ref: 'قرارات 2026 — حماية العاملين',
          needsManual: true,
          manualNote: 'مفيش سجل ليها في التطبيق. الإثبات: صورة السياسة وقناة التبليغ.',
          ev: [{ kind: 'manual' }] }
      ]
    }]
  };

  root.INSP_HSE_CATALOG = CATALOG;
  if (typeof module !== 'undefined' && module.exports) module.exports = CATALOG;
})(typeof window !== 'undefined' ? window : globalThis);
