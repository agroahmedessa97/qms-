-- 013: نوع insp_evidence في qms_records
-- مرفق الإثبات بيروح الباكِت على المسار company/<qms_records id>/<file>،
-- وسياسة الرفع بتتحقق إن الجزء التاني ده صف qms_records موجود.
-- القيد qms_records_kind_check كان بيسمح بأنواع محدودة، فصف المرساة بيترفض
-- والرفع ما بيحصلش. السطرين دول بيضيفوا النوع من غير ما يلمسوا أي نوع تاني.
alter table public.qms_records drop constraint if exists qms_records_kind_check;
alter table public.qms_records add constraint qms_records_kind_check
  check (kind = any (array['settings','dept','cat','form','rec','doctype','doc','sup','insp_evidence']));
