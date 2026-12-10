/* ============================================================
   008 — الإغلاق الإجباري: مسؤول النظام بس، بسبب إجباري، وحركة مسجلة
   ============================================================ */
create or replace function public.qms_force_close(p_company uuid, p_rec_key text, p_reason text)
returns boolean
language plpgsql security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid(); nm text; r public.qms_records; why text := btrim(coalesce(p_reason,''));
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not public.qms_is_admin(p_company) then raise exception 'الإغلاق الإجباري لمسؤول النظام بس'; end if;
  if length(why) < 5 then raise exception 'لازم سبب واضح للإغلاق الإجباري'; end if;
  select * into r from public.qms_records where company_id = p_company and kind = 'rec' and rec_key = p_rec_key and not deleted;
  if r.rec_key is null then raise exception 'السجل مش موجود'; end if;
  update public.qms_records
     set data = coalesce(data,'{}'::jsonb) || jsonb_build_object(
         'status','closed','forceClosed',true,'forceReason',why,
         'forceBy', coalesce((select coalesce(nullif(m.name,''), m.email) from qms_members m where m.company_id=p_company and m.user_id=me limit 1), auth.jwt()->>'email'),
         'forceAt', now()::text),
         updated_at = now(), updated_by = me
   where id = r.id;
  select coalesce(nullif(m.name,''), m.email) into nm from qms_members m
    where m.company_id = p_company and m.user_id = me limit 1;
  insert into qms_audit (company_id, actor_id, actor_name, kind, rec_key, action, meta)
  values (p_company, me, coalesce(nm, auth.jwt() ->> 'email'), 'rec', p_rec_key, 'force',
          jsonb_build_object('reason', why, 'code', r.data->>'code', 'no', r.data->>'no'));
  return true;
end $fn$;
grant execute on function public.qms_force_close(uuid,text,text) to authenticated;
