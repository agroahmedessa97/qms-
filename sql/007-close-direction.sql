/* ============================================================
   007 — تصحيح اتجاه قاعدة الإغلاق
   الربط الاتجاهي: الطرف b هو اللي المفروض يتقفل الأول، وa هو اللي بيستنى.
   مثال: مخالفة(a) ← إجراء تصحيحي(b): المخالفة ما تتقفلش قبل الإجراء،
   والإجراء يقدر يتقفل لوحده. (قبل التصحيح كان كل طرف بيمنع التاني.)
   ============================================================ */
create or replace function public.qms_link_close_guard() returns trigger
language plpgsql security definer set search_path to 'public' as $fn$
declare open_cnt int; first_open text;
begin
  if tg_op <> 'UPDATE' then return new; end if;
  if new.kind <> 'rec' then return new; end if;
  if coalesce(new.data->>'status','') not in ('closed','approved') then return new; end if;
  if coalesce(old.data->>'status','') in ('closed','approved') then return new; end if;
  if coalesce((new.data->>'forceClosed')::boolean, false) then return new; end if;
  select count(*), min(coalesce(r.data->>'code','') || ' ' || coalesce(r.data->>'no',''))
    into open_cnt, first_open
  from qms_links l
  join qms_records r
    on r.company_id = l.company_id and r.kind = l.b_kind and r.rec_key = l.b_key
  where l.company_id = new.company_id and not l.deleted and l.blocking
    and l.a_kind = 'rec' and l.a_key = new.rec_key
    and coalesce(r.data->>'status','') not in ('closed','approved')
    and not r.deleted;
  if coalesce(open_cnt,0) > 0 then
    raise exception 'مش ممكن إغلاق السجل: مستني طرف مرتبط لسه مفتوح (%) — اقفله الأول، أو إغلاق إجباري من مسؤول النظام بسبب.', coalesce(first_open,'—');
  end if;
  return new;
end $fn$;
