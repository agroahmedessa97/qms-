/* ============================================================
   003 — سجل التغييرات (شاشة) + التوقيع والاعتماد وقفل السجل
   ============================================================ */

alter table public.qms_audit add column if not exists meta jsonb not null default '{}'::jsonb;
create index if not exists qms_audit_company_time on public.qms_audit (company_id, at desc);
create index if not exists qms_audit_rec on public.qms_audit (company_id, kind, rec_key, at desc);

/* قايمة سجل التغييرات: بترجع كود ورقم السجل مع كل حركة */
create or replace function public.qms_audit_feed(
  p_company uuid, p_rec_key text default null, p_limit int default 200
) returns table(id bigint, at timestamptz, actor text, kind text, rec_key text,
                action text, rec_code text, rec_no text, rec_title text, meta jsonb)
language plpgsql stable security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid(); lim int := greatest(1, least(coalesce(p_limit,200),500));
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not exists (select 1 from qms_members m where m.company_id = p_company and m.user_id = me) then
    raise exception 'مش عضو في الشركة';
  end if;
  return query
  select a.id, a.at, coalesce(nullif(a.actor_name,''), '—') as actor, a.kind, a.rec_key, a.action,
         coalesce(r.data->>'code',''), coalesce(r.data->>'no',''), coalesce(r.data->>'title',''),
         coalesce(a.meta,'{}'::jsonb)
  from public.qms_audit a
  left join public.qms_records r
    on r.company_id = a.company_id and r.kind = a.kind and r.rec_key = a.rec_key
  where a.company_id = p_company
    and (p_rec_key is null or (a.kind = 'rec' and a.rec_key = p_rec_key))
  order by a.at desc
  limit lim;
end $fn$;
revoke all on function public.qms_audit_feed(uuid,text,int) from anon;
grant execute on function public.qms_audit_feed(uuid,text,int) to authenticated;

/* تسجيل حركة يدوية (اعتماد / فتح إصدار / إلغاء اعتماد) */
create or replace function public.qms_audit_log(
  p_company uuid, p_rec_key text, p_action text, p_meta jsonb default '{}'::jsonb
) returns bigint
language plpgsql security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid(); nm text; newid bigint;
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not exists (select 1 from qms_members m where m.company_id = p_company and m.user_id = me) then
    raise exception 'مش عضو في الشركة';
  end if;
  select coalesce(nullif(m.name,''), m.email) into nm
  from qms_members m where m.company_id = p_company and m.user_id = me limit 1;
  insert into public.qms_audit (company_id, actor_id, actor_name, kind, rec_key, action, meta)
  values (p_company, me, coalesce(nm, auth.jwt() ->> 'email'), 'rec', p_rec_key,
          left(coalesce(p_action,'update'),40), coalesce(p_meta,'{}'::jsonb))
  returning qms_audit.id into newid;
  return newid;
end $fn$;
revoke all on function public.qms_audit_log(uuid,text,text,jsonb) from anon;
grant execute on function public.qms_audit_log(uuid,text,text,jsonb) to authenticated;

/* قفل السجل المعتمد: مفيش تعديل على البيانات إلا بإصدار جديد */
create or replace function public.qms_record_lock_guard() returns trigger
language plpgsql security definer set search_path to 'public' as $fn$
begin
  if tg_op <> 'UPDATE' then return new; end if;
  if new.deleted then return new; end if;
  if coalesce(old.data->>'locked','false') <> 'true' then return new; end if;
  if new.data is not distinct from old.data then return new; end if;
  if coalesce(new.data->>'rev','') is distinct from coalesce(old.data->>'rev','') then return new; end if;
  raise exception 'السجل معتمد ومقفول — افتح إصدار جديد قبل أي تعديل';
end $fn$;

drop trigger if exists qms_record_lock_guard_trg on public.qms_records;
create trigger qms_record_lock_guard_trg before update on public.qms_records
for each row execute function public.qms_record_lock_guard();
