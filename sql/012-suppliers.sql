/* ============================================================
   012 — الموردين كسجل مستقل (kind = 'sup')
   المورد بيتحفظ في qms_records زي أي سجل، فبياخد السلة والتدقيق
   والمزامنة والروابط من غير أي جدول جديد.
   ============================================================ */

alter table public.qms_records drop constraint if exists qms_records_kind_check;
alter table public.qms_records add constraint qms_records_kind_check
  check (kind = any (array['settings','dept','cat','form','rec','doctype','doc','sup']));

create index if not exists qms_records_sup on public.qms_records (company_id, updated_at desc) where kind = 'sup';
