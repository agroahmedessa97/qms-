-- QMS: المزامنة اللحظية محتاجة جدول qms_records يكون في publication الـrealtime،
-- و replica identity full عشان أحداث الحذف توصل بالصف القديم (RLS بتفلتر عليه).
-- الملف ده idempotent: يتشغّل أكتر من مرة من غير مشاكل.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'qms_records'
  ) then
    alter publication supabase_realtime add table public.qms_records;
  end if;
end $$;

alter table public.qms_records replica identity full;
