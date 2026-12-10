/* ============================================================
   004 — مسؤول النظام: قفل إداري على مستوى السيرفر + لوحة أداء التيم
   ============================================================ */

/* مسؤول النظام = مدير عام الجودة (qgm) أو مالك الشركة */
create or replace function public.qms_is_admin(p_company uuid) returns boolean
language sql stable security definer set search_path to 'public' as $fn$
  select exists (
    select 1 from qms_companies c where c.id = p_company and c.owner_id = auth.uid()
  ) or exists (
    select 1 from qms_members m
    where m.company_id = p_company and m.user_id = auth.uid() and m.role = 'qgm'
  );
$fn$;
grant execute on function public.qms_is_admin(uuid) to authenticated;

/* إعدادات حساسة للشركة — القراءة للأعضاء، الكتابة لمسؤول النظام بس */
create table if not exists public.qms_company_settings (
  company_id uuid primary key references public.qms_companies(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.qms_company_settings enable row level security;
drop policy if exists qms_cs_read on public.qms_company_settings;
create policy qms_cs_read on public.qms_company_settings for select using (public.qms_is_member(company_id));
drop policy if exists qms_cs_write on public.qms_company_settings;
create policy qms_cs_write on public.qms_company_settings for all
  using (public.qms_is_admin(company_id)) with check (public.qms_is_admin(company_id));

/* قراءة المفتاح */
create or replace function public.qms_grant_get(p_company uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $fn$
declare d jsonb;
begin
  if auth.uid() is null then raise exception 'مش مسجل دخول'; end if;
  if not public.qms_is_member(p_company) then raise exception 'مش عضو في الشركة'; end if;
  select data into d from qms_company_settings where company_id = p_company;
  return coalesce(d, '{}'::jsonb) || jsonb_build_object('isAdmin', public.qms_is_admin(p_company));
end $fn$;
grant execute on function public.qms_grant_get(uuid) to authenticated;

/* فتح/قفل — لمسؤول النظام بس، وكل حركة بتتسجل «فتح صلاحية» */
create or replace function public.qms_grant_set(p_company uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid(); nm text; d jsonb;
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not public.qms_is_admin(p_company) then raise exception 'الحاجة دي لمسؤول النظام بس'; end if;
  insert into qms_company_settings (company_id, data, updated_at, updated_by)
  values (p_company, coalesce(p_data,'{}'::jsonb), now(), me)
  on conflict (company_id) do update set data = excluded.data, updated_at = now(), updated_by = me
  returning data into d;
  select coalesce(nullif(m.name,''), m.email) into nm from qms_members m
    where m.company_id = p_company and m.user_id = me limit 1;
  insert into qms_audit (company_id, actor_id, actor_name, kind, rec_key, action, meta)
  values (p_company, me, coalesce(nm, auth.jwt() ->> 'email'), 'perm', 'access', 'grant',
          jsonb_build_object('data', d));
  return d;
end $fn$;
grant execute on function public.qms_grant_set(uuid,jsonb) to authenticated;

/* سجل التغييرات: مسؤول النظام، أو مفتوح لكل الأعضاء لو المفتاح اتفتح */
create or replace function public.qms_audit_feed(
  p_company uuid, p_rec_key text default null, p_limit int default 200
) returns table(id bigint, at timestamptz, actor text, kind text, rec_key text,
                action text, rec_code text, rec_no text, rec_title text, meta jsonb)
language plpgsql stable security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid(); lim int := greatest(1, least(coalesce(p_limit,200),500)); open_log boolean;
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not exists (select 1 from qms_members m where m.company_id = p_company and m.user_id = me) then
    raise exception 'مش عضو في الشركة';
  end if;
  open_log := coalesce((select (data->>'openLog')::boolean from qms_company_settings where company_id = p_company), false);
  if not (public.qms_is_admin(p_company) or open_log) then
    raise exception 'سجل التغييرات الكامل لمسؤول النظام بس';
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
grant execute on function public.qms_audit_feed(uuid,text,int) to authenticated;

/* القفل: كل محاولة تعديل على سجل معتمد بتتسجل «مرفوض» قبل ما تترفض */
create or replace function public.qms_record_lock_guard() returns trigger
language plpgsql security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid(); nm text;
begin
  if tg_op <> 'UPDATE' then return new; end if;
  if new.deleted then return new; end if;
  if coalesce(old.data->>'locked','false') <> 'true' then return new; end if;
  if new.data is not distinct from old.data then return new; end if;
  if coalesce(new.data->>'rev','') is distinct from coalesce(old.data->>'rev','') then return new; end if;
  begin
    select coalesce(nullif(m.name,''), m.email) into nm from qms_members m
      where m.company_id = new.company_id and m.user_id = me limit 1;
    insert into qms_audit (company_id, actor_id, actor_name, kind, rec_key, action, meta)
    values (new.company_id, me, coalesce(nm, 'غير معروف'), 'rec', new.rec_key, 'denied',
            jsonb_build_object('rev', old.data->>'rev'));
  exception when others then null;
  end;
  raise exception 'السجل معتمد ومقفول — افتح إصدار جديد قبل أي تعديل';
end $fn$;

/* لوحة أداء التيم — أرقام حقيقية من السجل والبيانات، وبتتحسب مش بتتخزن */
create or replace function public.qms_team_perf(p_company uuid)
returns table(user_id uuid, name text, email text, role text,
              moves bigint, creates bigint, updates bigint, deletes bigint, approves bigint,
              denied bigint, post_approval bigint, active_days bigint, last_at timestamptz,
              score int, s_activity int, s_fresh int, s_clean int)
language plpgsql stable security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid(); open_log boolean;
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not public.qms_is_member(p_company) then raise exception 'مش عضو في الشركة'; end if;
  open_log := coalesce((select (data->>'openLog')::boolean from qms_company_settings where company_id = p_company), false);
  if not (public.qms_is_admin(p_company) or open_log) then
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
  j as (
    select m.user_id as uid, coalesce(nullif(m.name,''), m.email) as nm, m.email as em, m.role as rl,
           coalesce(per.mv,0) mv, coalesce(per.cr,0) cr, coalesce(per.up,0) up, coalesce(per.dl,0) dl,
           coalesce(per.ap,0) ap, coalesce(per.dn,0) dn, coalesce(post.n,0) pa,
           coalesce(per.ad,0) ad, per.la
    from public.qms_members m
    left join per on per.uid = m.user_id
    left join post on post.uid = m.user_id
    where m.company_id = p_company
  ),
  mx as (select greatest(coalesce(max(mv),0),1) as mxv from j),
  sc as (
    select j.*,
      (40.0 * j.mv / (select mxv from mx)) as act,
      (25.0 * greatest(0, 1 - (least(coalesce(extract(epoch from (now() - j.la)) / 86400, 60), 60) / 60.0))) as fr,
      (35.0 * greatest(0, 1 - ((j.dn + j.pa)::numeric / greatest(j.mv, 1)))) as cl
    from j
  )
  select sc.uid, sc.nm, sc.em, sc.rl, sc.mv, sc.cr, sc.up, sc.dl, sc.ap, sc.dn, sc.pa, sc.ad, sc.la,
         (sc.act + sc.fr + sc.cl)::int, sc.act::int, sc.fr::int, sc.cl::int
  from sc
  order by (sc.act + sc.fr + sc.cl) desc, sc.mv desc;
end $fn$;
grant execute on function public.qms_team_perf(uuid) to authenticated;
