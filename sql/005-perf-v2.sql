/* ============================================================
   005 — لوحة الأداء v2: حد أدنى للبيانات، مكوّنات مفهومة، فتح لكل عضو
   ============================================================ */

/* مين يقدر يشوف شاشات مسؤول النظام: مسؤول النظام نفسه، أو عضو اتفتحله بالاسم */
create or replace function public.qms_can_admin_view(p_company uuid) returns boolean
language plpgsql stable security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid(); d jsonb;
begin
  if me is null then return false; end if;
  if public.qms_is_admin(p_company) then return true; end if;
  select data into d from public.qms_company_settings where company_id = p_company;
  if d is null then return false; end if;
  return coalesce((d->'openTo') ? me::text, false);
end $fn$;
grant execute on function public.qms_can_admin_view(uuid) to authenticated;

create or replace function public.qms_grant_get(p_company uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $fn$
declare d jsonb;
begin
  if auth.uid() is null then raise exception 'مش مسجل دخول'; end if;
  if not public.qms_is_member(p_company) then raise exception 'مش عضو في الشركة'; end if;
  select data into d from qms_company_settings where company_id = p_company;
  return coalesce(d, '{}'::jsonb) || jsonb_build_object(
    'isAdmin', public.qms_is_admin(p_company),
    'canView', public.qms_can_admin_view(p_company));
end $fn$;
grant execute on function public.qms_grant_get(uuid) to authenticated;

create or replace function public.qms_grant_set(p_company uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid(); nm text; d jsonb; ids jsonb;
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not public.qms_is_admin(p_company) then raise exception 'الحاجة دي لمسؤول النظام بس'; end if;
  /* بنقبل بس أعضاء الشركة في قايمة الفتح */
  select coalesce(jsonb_agg(m.user_id::text), '[]'::jsonb) into ids
  from jsonb_array_elements_text(coalesce(p_data->'openTo','[]'::jsonb)) t(v)
  join qms_members m on m.company_id = p_company and m.user_id::text = t.v;
  d := jsonb_build_object('openTo', ids);
  insert into qms_company_settings (company_id, data, updated_at, updated_by)
  values (p_company, d, now(), me)
  on conflict (company_id) do update set data = excluded.data, updated_at = now(), updated_by = me;
  select coalesce(nullif(m.name,''), m.email) into nm from qms_members m
    where m.company_id = p_company and m.user_id = me limit 1;
  insert into qms_audit (company_id, actor_id, actor_name, kind, rec_key, action, meta)
  values (p_company, me, coalesce(nm, auth.jwt() ->> 'email'), 'perm', 'access', 'grant',
          jsonb_build_object('openTo', ids, 'count', jsonb_array_length(ids)));
  return d;
end $fn$;
grant execute on function public.qms_grant_set(uuid,jsonb) to authenticated;

/* السجل الكامل */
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
  if not public.qms_can_admin_view(p_company) then
    raise exception 'سجل التغييرات الكامل لمسؤول النظام بس';
  end if;
  return query
  select a.id, a.at, coalesce(nullif(a.actor_name,''), case when a.actor_id is null then 'النظام' else '—' end) as actor,
         a.kind, a.rec_key, a.action,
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
grant execute on function public.qms_audit_feed(uuid,text,int) to authenticated;

/* لوحة الأداء v2 */
drop function if exists public.qms_team_perf(uuid);
create or replace function public.qms_team_perf(p_company uuid)
returns table(user_id uuid, name text, email text, role text,
              moves bigint, creates bigint, updates bigint, deletes bigint, approves bigint,
              denied bigint, post_approval bigint, active_days bigint, last_at timestamptz,
              rec_total bigint, rec_approved bigint,
              s_clean int, s_approved int, score int, enough boolean,
              need_moves bigint, need_days bigint, used_components text[])
language plpgsql stable security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not public.qms_is_member(p_company) then raise exception 'مش عضو في الشركة'; end if;
  if not public.qms_can_admin_view(p_company) then
    raise exception 'لوحة أداء التيم لمسؤول النظام بس';
  end if;
  return query
  with a as (
    select x.actor_id, x.action, x.at, x.kind, x.rec_key
    from public.qms_audit x
    where x.company_id = p_company and x.actor_id is not null
  ),
  per as (
    select a.actor_id as uid, count(*) as mv,
           count(*) filter (where a.action = 'create') as cr,
           count(*) filter (where a.action = 'update') as up,
           count(*) filter (where a.action = 'delete') as dl,
           count(*) filter (where a.action = 'approve') as ap,
           count(*) filter (where a.action = 'denied') as dn,
           count(distinct (a.at at time zone 'Africa/Cairo')::date) as ad,
           max(a.at) as la
    from a group by 1
  ),
  post as (
    select a.actor_id as uid, count(*) as n
    from a
    where a.action = 'update' and a.kind = 'rec'
      and (select y.action from public.qms_audit y
           where y.company_id = p_company and y.kind = 'rec' and y.rec_key = a.rec_key
             and y.action in ('approve','unlock') and y.at <= a.at
           order by y.at desc limit 1) = 'approve'
    group by 1
  ),
  rp as (
    select r.updated_by as uid, count(*) as tot,
           count(*) filter (where (r.data->>'locked') = 'true') as app
    from public.qms_records r
    where r.company_id = p_company and r.kind = 'rec' and not r.deleted and r.updated_by is not null
    group by 1
  ),
  j as (
    select m.user_id as uid, coalesce(nullif(m.name,''), m.email) as nm, m.email as em, m.role as rl,
           coalesce(per.mv,0) mv, coalesce(per.cr,0) cr, coalesce(per.up,0) up, coalesce(per.dl,0) dl,
           coalesce(per.ap,0) ap, coalesce(per.dn,0) dn, coalesce(post.n,0) pa,
           coalesce(per.ad,0) ad, per.la,
           coalesce(rp.tot,0) rt, coalesce(rp.app,0) ra
    from public.qms_members m
    left join per on per.uid = m.user_id
    left join post on post.uid = m.user_id
    left join rp on rp.uid = m.user_id
    where m.company_id = p_company
  ),
  sc as (
    select j.*,
      greatest(0, least(100, round(100.0 * (1 - ((j.dn + j.pa)::numeric / greatest(j.mv,1))))))::int as clean,
      case when j.rt > 0 then greatest(0, least(100, round(100.0 * j.ra / j.rt)))::int else null end as appr,
      (j.mv >= 10 and j.ad >= 7) as ok
    from j
  ),
  fin as (
    select sc.*,
      /* الدرجة من المكوّنات المتاحة بس، بأوزان متناسبة مع الموجود */
      case when not sc.ok then null
           when sc.appr is null then sc.clean
           else round((0.6 * sc.clean) + (0.4 * sc.appr))::int
      end as final_score,
      case when sc.appr is null then array['نضافة الحركة']::text[]
           else array['نضافة الحركة','نسبة السجلات المعتمدة']::text[] end as used
    from sc
  )
  select fin.uid, fin.nm, fin.em, fin.rl, fin.mv, fin.cr, fin.up, fin.dl, fin.ap, fin.dn, fin.pa, fin.ad, fin.la,
         fin.rt, fin.ra, fin.clean, fin.appr, fin.final_score, fin.ok,
         greatest(0, 10 - fin.mv), greatest(0, 7 - fin.ad), fin.used
  from fin
  order by (fin.final_score is null), fin.final_score desc, fin.mv desc;
end $fn$;
grant execute on function public.qms_team_perf(uuid) to authenticated;
