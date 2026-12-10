/* ============================================================
   011 — سلة المحذوفات (48 ساعة) + إشعار مسؤول النظام بكل مسح
   - أي حذف: الصف بيتشال من الشاشات بس، والبيانات بتروح qms_trash
   - مسؤول النظام بس يقدر يرجّعه (بضغطة) وده بيتسجل في سجل التغييرات
   - بعد 48 ساعة: مسح تام للصف وللمرفقات من السيرفر
   - كل مسح بيبعت إشعار لمسؤول النظام فيه مين مسح إيه وامتى،
     والإشعار فيه زرار «رجّع» (data.trash_id)
   ============================================================ */

/* ---------- 1) الجدول ---------- */
create table if not exists public.qms_trash (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references public.qms_companies(id) on delete cascade,
  kind             text not null,                        -- rec | doc | dept | form | ...
  rec_key          text not null,
  label            text,
  payload          jsonb not null default '{}'::jsonb,   -- بيانات الصف زي ما كانت قبل الحذف
  attachments      jsonb not null default '[]'::jsonb,   -- [{path:'...'}] ملفات السيرفر
  deleted_by       uuid,
  deleted_by_name  text,
  deleted_at       timestamptz not null default now(),
  purge_after      timestamptz not null default (now() + interval '48 hours'),
  restored_at      timestamptz,
  restored_by      uuid,
  restored_by_name text,
  purged_at        timestamptz
);
create index if not exists qms_trash_company_time on public.qms_trash (company_id, deleted_at desc);
create index if not exists qms_trash_due on public.qms_trash (purge_after) where purged_at is null and restored_at is null;
create unique index if not exists qms_trash_pending_uniq
  on public.qms_trash (company_id, kind, rec_key) where restored_at is null and purged_at is null;

alter table public.qms_trash enable row level security;
revoke all on public.qms_trash from anon, authenticated;

/* ---------- 2) الإشعارات: جمهور (كل التيم / مسؤول النظام بس) ---------- */
alter table public.qms_notifications add column if not exists audience text not null default 'all';

create or replace function public.qms_notif_feed(p_company uuid, p_limit int default 60)
returns table(key text, kind text, title text, body text, url text,
              created_at timestamptz, is_read boolean, pinned boolean, data jsonb)
language plpgsql stable security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid(); lim int := greatest(1, least(coalesce(p_limit,60),200));
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not exists (select 1 from qms_members m where m.company_id = p_company and m.user_id = me) then
    raise exception 'مش عضو في الشركة';
  end if;

  return query
  with ev as (
    select n.id::text as k, n.kind, n.title, n.body, n.url, n.created_at,
           exists (select 1 from qms_notification_reads r where r.user_id = me and r.key = n.id::text) as rd,
           false as pin, n.data
    from qms_notifications n
    where n.company_id = p_company
      and (coalesce(n.audience,'all') <> 'admin' or public.qms_is_admin(p_company))
      and coalesce((select p.enabled from qms_notif_prefs p
                    where p.user_id = me and p.company_id = p_company and p.kind = n.kind), true)
    order by n.created_at desc
    limit lim
  ), hot as (
    select 'risk:'||h.rec_id||':'||md5(h.hazard) as k, 'risk_high'::text as kind,
           'خطر عالي تحت المراقبة'::text as title,
           left(h.hazard,200) || ' — ' || h.form_code || ' • احتمال ' || coalesce(h.likelihood,'—') || ' × ' || coalesce(h.severity,'—')
             || case when coalesce(h.controls,'') <> '' then ' • الضابط: ' || left(h.controls,120) else ' • مفيش ضابط مكتوب' end
             || case when coalesce(h.residual,'') <> '' then ' • المتبقي: ' || h.residual else '' end as body,
           '#notif'::text as url, h.review_at as created_at,
           exists (select 1 from qms_notification_reads r
                   where r.user_id = me and r.key = 'risk:'||h.rec_id||':'||md5(h.hazard)) as rd,
           true as pin,
           jsonb_build_object('rec_id', h.rec_id, 'form', h.form_code, 'residual', h.residual, 'controls', h.controls) as data
    from public.qms_risk_hotspots(p_company) h
    where coalesce((select p.enabled from qms_notif_prefs p
                    where p.user_id = me and p.company_id = p_company and p.kind = 'risk_high'), true)
  )
  select z.k, z.kind, z.title, z.body, z.url, z.created_at, z.rd, z.pin, z.data
  from (select * from hot union all select * from ev) z
  order by z.pin desc, z.created_at desc
  limit lim;
end $fn$;

/* ---------- 3) الحذف: نقل للسلة + إشعار المسؤول ---------- */
create or replace function public.qms_soft_delete(
  p_company uuid, p_kind text, p_key text,
  p_label text default null, p_attachments jsonb default '[]'::jsonb
) returns uuid
language plpgsql security definer set search_path to 'public' as $fn$
declare
  me uuid := auth.uid();
  nm text;
  d jsonb;
  was_deleted boolean;
  tid uuid;
  lbl text;
  body_txt text;
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not exists (select 1 from qms_members m where m.company_id = p_company and m.user_id = me) then
    raise exception 'مش عضو في الشركة';
  end if;

  select r.data, r.deleted into d, was_deleted
  from public.qms_records r
  where r.company_id = p_company and r.kind = p_kind and r.rec_key = p_key;

  if d is null or was_deleted then return null; end if;   -- مفيش صف على السيرفر: مفيش حاجة تترجع

  select coalesce(nullif(m.name,''), m.email) into nm
  from qms_members m where m.company_id = p_company and m.user_id = me limit 1;
  nm := coalesce(nm, auth.jwt() ->> 'email', 'حد في التيم');

  lbl := coalesce(nullif(btrim(coalesce(p_label,'')), ''),
                  nullif(btrim(concat_ws(' ', coalesce(d->>'code',''), coalesce(d->>'no',''))), ''),
                  nullif(btrim(coalesce(d->>'title','')), ''),
                  p_key);

  insert into public.qms_trash (company_id, kind, rec_key, label, payload, attachments, deleted_by, deleted_by_name)
  values (p_company, p_kind, p_key, lbl, d, coalesce(p_attachments,'[]'::jsonb), me, nm)
  returning id into tid;

  /* الصف بيفضل كعلامة محذوفة، وبنسيب بياناته في السلة بس */
  update public.qms_records
     set deleted = true, data = '{}'::jsonb
   where company_id = p_company and kind = p_kind and rec_key = p_key;

  insert into public.qms_audit (company_id, actor_id, actor_name, kind, rec_key, action, meta)
  values (p_company, me, nm, p_kind, p_key, 'delete',
          jsonb_build_object('trash_id', tid, 'label', lbl, 'purge_after', now() + interval '48 hours'));

  body_txt := 'حذف: ' || lbl || ' — بواسطة ' || nm || ' • ' ||
              to_char(now() at time zone 'Africa/Cairo', 'YYYY-MM-DD HH24:MI') ||
              ' • في السلة 48 ساعة وتقدر ترجّعه بضغطة';

  insert into public.qms_notifications (company_id, kind, title, body, url, ref, data, audience)
  values (p_company, 'rec_deleted', 'سجل اتحذف — تقدر ترجّعه', left(body_txt, 900),
          '#trash', 'del:' || tid::text,
          jsonb_build_object('trash_id', tid, 'kind', p_kind, 'rec_key', p_key, 'label', lbl,
                             'by', nm, 'purge_after', now() + interval '48 hours'),
          'admin')
  on conflict (company_id, ref) do nothing;

  return tid;
end $fn$;
revoke all on function public.qms_soft_delete(uuid,text,text,text,jsonb) from anon;
grant execute on function public.qms_soft_delete(uuid,text,text,text,jsonb) to authenticated;

/* ---------- 4) السلة: عرض لمسؤول النظام ---------- */
create or replace function public.qms_trash_list(p_company uuid, p_include_done boolean default false)
returns table(id uuid, kind text, rec_key text, label text, deleted_at timestamptz,
              purge_after timestamptz, deleted_by_name text, hours_left numeric,
              restored_at timestamptz, purged_at timestamptz, attachments jsonb)
language plpgsql stable security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not public.qms_is_admin(p_company) then raise exception 'سلة المحذوفات لمسؤول النظام بس'; end if;
  return query
  select t.id, t.kind, t.rec_key, t.label, t.deleted_at, t.purge_after, t.deleted_by_name,
         round(greatest(0, extract(epoch from (t.purge_after - now())) / 3600.0), 1) as hours_left,
         t.restored_at, t.purged_at, t.attachments
  from public.qms_trash t
  where t.company_id = p_company
    and (p_include_done or (t.restored_at is null and t.purged_at is null))
  order by t.deleted_at desc
  limit 300;
end $fn$;
revoke all on function public.qms_trash_list(uuid,boolean) from anon;
grant execute on function public.qms_trash_list(uuid,boolean) to authenticated;

/* ---------- 5) الرجوع من السلة ---------- */
create or replace function public.qms_trash_restore(p_company uuid, p_id uuid)
returns jsonb
language plpgsql security definer set search_path to 'public' as $fn$
declare
  me uuid := auth.uid();
  nm text;
  t public.qms_trash;
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not public.qms_is_admin(p_company) then raise exception 'الرجوع من السلة لمسؤول النظام بس'; end if;

  select * into t from public.qms_trash where id = p_id and company_id = p_company;
  if t.id is null then raise exception 'الحاجة دي مش موجودة في السلة'; end if;
  if t.restored_at is not null then raise exception 'الحاجة دي رجعت قبل كده'; end if;
  if t.purged_at is not null or t.purge_after < now() then raise exception 'عدّت الـ48 ساعة واتمسحت خلاص'; end if;

  select coalesce(nullif(m.name,''), m.email) into nm
  from qms_members m where m.company_id = p_company and m.user_id = me limit 1;
  nm := coalesce(nm, auth.jwt() ->> 'email', 'مسؤول النظام');

  insert into public.qms_records (company_id, kind, rec_key, data, deleted)
  values (p_company, t.kind, t.rec_key, t.payload, false)
  on conflict (company_id, kind, rec_key)
  do update set data = excluded.data, deleted = false;

  update public.qms_trash
     set restored_at = now(), restored_by = me, restored_by_name = nm
   where id = p_id;

  insert into public.qms_audit (company_id, actor_id, actor_name, kind, rec_key, action, meta)
  values (p_company, me, nm, t.kind, t.rec_key, 'restore',
          jsonb_build_object('trash_id', t.id, 'label', t.label, 'deleted_by', t.deleted_by_name,
                             'deleted_at', t.deleted_at));

  return jsonb_build_object('ok', true, 'kind', t.kind, 'rec_key', t.rec_key, 'label', t.label);
end $fn$;
revoke all on function public.qms_trash_restore(uuid,uuid) from anon;
grant execute on function public.qms_trash_restore(uuid,uuid) to authenticated;

/* ---------- 6) المسح التام بعد 48 ساعة ---------- */
create or replace function public.qms_trash_purge(p_company uuid)
returns jsonb
language plpgsql security definer set search_path to 'public' as $fn$
declare
  me uuid := auth.uid();
  nm text;
  t record;
  n int := 0;
  paths jsonb := '[]'::jsonb;
  p text;
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not exists (select 1 from qms_members m where m.company_id = p_company and m.user_id = me) then
    raise exception 'مش عضو في الشركة';
  end if;
  select coalesce(nullif(m.name,''), m.email) into nm
  from qms_members m where m.company_id = p_company and m.user_id = me limit 1;

  for t in
    select * from public.qms_trash
    where company_id = p_company and restored_at is null and purged_at is null and purge_after < now()
    for update
  loop
    /* الصف نفسه */
    delete from public.qms_records
     where company_id = p_company and kind = t.kind and rec_key = t.rec_key;

    /* أي ربط ليه */
    delete from public.qms_links
     where company_id = p_company
       and ((a_kind = t.kind and a_key = t.rec_key) or (b_kind = t.kind and b_key = t.rec_key));

    /* مسارات المرفقات على السيرفر */
    for p in select value->>'path' from jsonb_array_elements(coalesce(t.attachments,'[]'::jsonb))
             where coalesce(value->>'path','') <> ''
    loop
      paths := paths || to_jsonb(p);
    end loop;

    update public.qms_trash set purged_at = now() where id = t.id;
    n := n + 1;
  end loop;

  if n > 0 then
    insert into public.qms_audit (company_id, actor_id, actor_name, kind, rec_key, action, meta)
    values (p_company, me, coalesce(nm,'—'), 'trash', 'purge', 'purge',
            jsonb_build_object('count', n, 'paths', paths));
  end if;

  return jsonb_build_object('purged', n, 'paths', paths);
end $fn$;
revoke all on function public.qms_trash_purge(uuid) from anon;
grant execute on function public.qms_trash_purge(uuid) to authenticated;
