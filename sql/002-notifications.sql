/* ============================================================
   منظومة إدارة الجودة — إشعارات حقيقية (Web Push) + مركز إشعارات
   نفس بنية منظومة السلامة (hse_notifications / hse_notify / hse_push_send)
   بس بأسماء qms_ على قاعدة الجودة، ومخاطر الجودة نصية (عالي/متوسط/منخفض)
   مش درجات رقمية.
   ============================================================ */

create extension if not exists pg_net;

/* ---------- 0) أدوات مساعدة ---------- */
create or replace function public.qms_high(p text) returns boolean
language sql immutable as $fn$
  select coalesce(lower(trim(p)) in ('عالي','عالية','مرتفع','مرتفعة','high'), false)
$fn$;

/* ---------- 1) الجداول ---------- */
create table if not exists public.qms_notifications (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null,
  kind        text not null,          -- rec_new | rec_incomplete | rec_nc | rec_deleted | risk_high | risk_watch | docs_missing | docs_soon | cert_expiring | risk_task | team | test
  title       text not null,
  body        text,
  url         text not null default '#notif',
  ref         text not null,          -- مفتاح منع التكرار
  data        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create unique index if not exists qms_notifications_ref_uniq on public.qms_notifications (company_id, ref);
create index if not exists qms_notifications_company_time on public.qms_notifications (company_id, created_at desc);

create table if not exists public.qms_notification_reads (
  user_id  uuid not null,
  key      text not null,
  read_at  timestamptz not null default now(),
  primary key (user_id, key)
);

create table if not exists public.qms_notif_prefs (
  user_id    uuid not null,
  company_id uuid not null,
  kind       text not null,
  enabled    boolean not null default true,
  primary key (user_id, company_id, kind)
);

/* اشتراكات الـWeb Push: كل جهاز صف واحد */
create table if not exists public.qms_push_subs (
  endpoint    text primary key,
  user_id     uuid not null,
  company_id  uuid not null,
  p256dh      text not null,
  auth        text not null,
  ua          text,
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz,
  fail_count  int not null default 0
);
create index if not exists qms_push_subs_company on public.qms_push_subs (company_id, user_id);

alter table public.qms_notifications      enable row level security;
alter table public.qms_notification_reads enable row level security;
alter table public.qms_notif_prefs        enable row level security;
alter table public.qms_push_subs          enable row level security;

drop policy if exists qms_notif_sel on public.qms_notifications;
create policy qms_notif_sel on public.qms_notifications for select to authenticated
  using (exists (select 1 from public.qms_members m where m.company_id = qms_notifications.company_id and m.user_id = auth.uid()));

drop policy if exists qms_reads_own on public.qms_notification_reads;
create policy qms_reads_own on public.qms_notification_reads for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists qms_prefs_own on public.qms_notif_prefs;
create policy qms_prefs_own on public.qms_notif_prefs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists qms_subs_own on public.qms_push_subs;
create policy qms_subs_own on public.qms_push_subs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.qms_notifications       from anon, authenticated;
revoke all on public.qms_notification_reads  from anon, authenticated;
revoke all on public.qms_notif_prefs         from anon, authenticated;
revoke all on public.qms_push_subs           from anon, authenticated;

/* ---------- 2) إرسال البوش: نفس مسار السلامة (دالة qms-push في مشروع الجودة) ---------- */
create or replace function public.qms_push_send(
  p_company uuid, p_title text, p_body text,
  p_url text default '#notif', p_tag text default 'qms', p_kind text default null
) returns bigint
language plpgsql security definer set search_path to 'public' as $fn$
declare v_key text; v_req bigint;
begin
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'qms_push_key' limit 1;
  if v_key is null then return null; end if;
  select net.http_post(
    url := 'https://dzfimacaatxmhsbznbgi.supabase.co/functions/v1/qms-push',
    body := jsonb_build_object('company_id', p_company, 'title', p_title, 'body', p_body,
                               'url', p_url, 'tag', p_tag, 'kind', p_kind),
    headers := jsonb_build_object('Content-Type','application/json','x-push-key', v_key),
    timeout_milliseconds := 10000
  ) into v_req;
  return v_req;
end $fn$;

/* ---------- 3) تسجيل إشعار + إرساله ---------- */
create or replace function public.qms_notify(
  p_company uuid, p_kind text, p_title text, p_body text, p_ref text,
  p_url text default '#notif', p_data jsonb default '{}'::jsonb
) returns uuid
language plpgsql security definer set search_path to 'public' as $fn$
declare v_id uuid;
begin
  insert into qms_notifications (company_id, kind, title, body, url, ref, data)
  values (p_company, p_kind, left(p_title,160), left(coalesce(p_body,''),900),
          coalesce(p_url,'#notif'), p_ref, coalesce(p_data,'{}'::jsonb))
  on conflict (company_id, ref) do nothing
  returning id into v_id;

  if v_id is null then return null; end if;   -- مكرر: متبعتش تاني
  perform public.qms_push_send(p_company, p_title, coalesce(p_body,''), coalesce(p_url,'#notif'), p_kind, p_kind);
  return v_id;
end $fn$;

/* ---------- 4) المخاطر العالية الحالية (بتفضل ظاهرة حتى بعد نقاط التحكم) ---------- */
create or replace function public.qms_risk_hotspots(p_company uuid)
returns table(rec_id text, form_code text, hazard text, likelihood text, severity text,
              controls text, residual text, owner text, review_at timestamptz)
language sql stable security definer set search_path to 'public' as $fn$
  with risk_recs as (
    select r.id::text as rid, r.data, r.updated_at
    from public.qms_records r
    where r.company_id = p_company
      and r.deleted = false
      and coalesce(r.data->>'code','') in ('QA-F021','QA-F031','HS-F001','TM-F007')
  ), rows as (
    select rr.rid, coalesce(rr.data->>'code','') as fcode, rr.updated_at,
           row_data
    from risk_recs rr
    cross join lateral jsonb_array_elements(coalesce(rr.data->'rows','[]'::jsonb)) as row_data
  )
  select rid, fcode,
         coalesce(nullif(row_data->>'risk_or_opportunity',''), nullif(row_data->>'hazard',''),
                  nullif(row_data->>'step',''), nullif(row_data->>'control_point',''), 'بند بدون وصف'),
         coalesce(row_data->>'likelihood',''),
         coalesce(nullif(row_data->>'impact',''), nullif(row_data->>'severity',''), nullif(row_data->>'rating','')),
         coalesce(nullif(row_data->>'controls',''), nullif(row_data->>'action',''), nullif(row_data->>'decision','')),
         coalesce(nullif(row_data->>'residual_rating',''), nullif(row_data->>'status','')),
         coalesce(nullif(row_data->>'owner',''), ''),
         updated_at
  from rows
  where (public.qms_high(row_data->>'likelihood') and public.qms_high(coalesce(nullif(row_data->>'impact',''), nullif(row_data->>'severity',''), nullif(row_data->>'rating',''))))
     or public.qms_high(row_data->>'risk_rating')
$fn$;

/* ---------- 5) واجهات التطبيق ---------- */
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

create or replace function public.qms_notif_mark(p_company uuid, p_keys text[])
returns int
language plpgsql security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid(); n int;
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not exists (select 1 from qms_members m where m.company_id = p_company and m.user_id = me) then
    raise exception 'مش عضو في الشركة';
  end if;
  insert into qms_notification_reads (user_id, key)
  select me, k from unnest(p_keys) as k where k is not null and length(k) < 200
  on conflict (user_id, key) do nothing;
  get diagnostics n = row_count;
  return n;
end $fn$;

create or replace function public.qms_notif_prefs_get(p_company uuid)
returns table(kind text, enabled boolean)
language sql stable security definer set search_path to 'public' as $fn$
  select k.kind, coalesce(p.enabled, true)
  from (values ('rec_new'),('rec_incomplete'),('rec_nc'),('rec_deleted'),
               ('risk_high'),('risk_watch'),('docs_missing'),('docs_soon'),
               ('cert_expiring'),('risk_task'),('team')) as k(kind)
  left join qms_notif_prefs p
    on p.kind = k.kind and p.user_id = auth.uid() and p.company_id = p_company
  order by 1
$fn$;

create or replace function public.qms_notif_prefs_set(p_company uuid, p_kind text, p_enabled boolean)
returns boolean
language plpgsql security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not exists (select 1 from qms_members m where m.company_id = p_company and m.user_id = me) then
    raise exception 'مش عضو في الشركة';
  end if;
  insert into qms_notif_prefs (user_id, company_id, kind, enabled)
  values (me, p_company, p_kind, coalesce(p_enabled,true))
  on conflict (user_id, company_id, kind) do update set enabled = excluded.enabled;
  return true;
end $fn$;

/* تسجيل اشتراك جهاز (بيتنادى من التطبيق بعد ما المستخدم يسمح بالإشعارات) */
create or replace function public.qms_push_subscribe(p_company uuid, p_sub jsonb, p_ua text default null)
returns boolean
language plpgsql security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not exists (select 1 from qms_members m where m.company_id = p_company and m.user_id = me) then
    raise exception 'مش عضو في الشركة';
  end if;
  if coalesce(p_sub->>'endpoint','') = '' or coalesce(p_sub->>'p256dh','') = '' or coalesce(p_sub->>'auth','') = '' then
    raise exception 'اشتراك ناقص';
  end if;
  insert into qms_push_subs (endpoint, user_id, company_id, p256dh, auth, ua)
  values (p_sub->>'endpoint', me, p_company, p_sub->>'p256dh', p_sub->>'auth', left(coalesce(p_ua,''),300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, company_id = excluded.company_id,
        p256dh = excluded.p256dh, auth = excluded.auth, ua = excluded.ua, fail_count = 0;
  return true;
end $fn$;

create or replace function public.qms_push_unsubscribe(p_endpoint text)
returns boolean
language plpgsql security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  delete from qms_push_subs where endpoint = p_endpoint and user_id = me;
  return true;
end $fn$;

create or replace function public.qms_notif_test()
returns uuid
language plpgsql security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid(); c uuid;
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  select company_id into c from qms_members where user_id = me order by created_at limit 1;
  if c is null then raise exception 'مش عضو في أي شركة'; end if;
  return public.qms_notify(c, 'test', 'إشعار تجريبي من منظومة الجودة',
    'لو الإشعار ده وصل على الجهاز وانت قافل التطبيق، يبقى الإشعارات شغالة تمام. الساعة ' ||
    to_char(now() at time zone 'Africa/Cairo','HH24:MI:SS'),
    'test:'||gen_random_uuid(), '#notif', '{}'::jsonb);
end $fn$;

revoke all on function public.qms_high(text) from anon;
revoke all on function public.qms_notif_feed(uuid,int) from anon;
revoke all on function public.qms_notif_mark(uuid,text[]) from anon;
revoke all on function public.qms_notif_prefs_get(uuid) from anon;
revoke all on function public.qms_notif_prefs_set(uuid,text,boolean) from anon;
revoke all on function public.qms_push_subscribe(uuid,jsonb,text) from anon;
revoke all on function public.qms_push_unsubscribe(text) from anon;
revoke all on function public.qms_notif_test() from anon;
revoke all on function public.qms_notify(uuid,text,text,text,text,text,jsonb) from anon, authenticated;
revoke all on function public.qms_push_send(uuid,text,text,text,text,text) from anon, authenticated;
revoke all on function public.qms_risk_hotspots(uuid) from anon;

/* ---------- 6) التريجرز: سجل جديد + خطر عالي ---------- */
create or replace function public.qms_record_notify() returns trigger
language plpgsql security definer set search_path to 'public' as $fn$
begin
  if new.deleted then return new; end if;
  if new.kind <> 'rec' then return new; end if;
  if tg_op = 'INSERT' then
    perform public.qms_notify(
      new.company_id, 'rec_new',
      'سجل جديد من التيم: ' || coalesce(nullif(new.data->>'code',''),'سجل'),
      concat_ws(' — ', nullif(new.data->>'title',''), nullif('رقم '||(new.data->>'no'),'رقم '), nullif(new.owner_email,'')),
      'rec_new:'||new.rec_key, '#rec?id='||new.rec_key,
      jsonb_build_object('rec', new.rec_key, 'code', new.data->>'code'));
  end if;
  return new;
end $fn$;

drop trigger if exists qms_record_notify_ins on public.qms_records;
create trigger qms_record_notify_ins after insert on public.qms_records
for each row execute function public.qms_record_notify();

create or replace function public.qms_risk_notify() returns trigger
language plpgsql security definer set search_path to 'public' as $fn$
declare r jsonb; rid text;
begin
  if new.deleted then return new; end if;
  if coalesce(new.data->>'code','') not in ('QA-F021','QA-F031','HS-F001','TM-F007') then return new; end if;

  for r in select * from jsonb_array_elements(coalesce(new.data->'rows','[]'::jsonb)) loop
    if (public.qms_high(r->>'likelihood') and public.qms_high(coalesce(nullif(r->>'impact',''), nullif(r->>'severity',''), nullif(r->>'rating',''))))
       or public.qms_high(r->>'risk_rating') then
      rid := md5(coalesce(nullif(r->>'risk_or_opportunity',''), nullif(r->>'hazard',''), r::text));
      perform public.qms_notify(
        new.company_id, 'risk_high',
        'خطر عالي جديد: ' || coalesce(new.data->>'code',''),
        left(coalesce(nullif(r->>'risk_or_opportunity',''), nullif(r->>'hazard',''), 'بند بدون وصف'),200)
          || ' — احتمال ' || coalesce(r->>'likelihood','—') || ' × '
          || coalesce(nullif(r->>'impact',''), nullif(r->>'severity',''), nullif(r->>'rating',''), '—'),
        'risk:'||new.company_id||':'||new.rec_key||':'||rid,
        '#rec?id='||new.rec_key,
        jsonb_build_object('rec', new.rec_key, 'risk_id', rid));
    end if;
  end loop;
  return new;
end $fn$;

drop trigger if exists qms_risk_notify_trg on public.qms_records;
create trigger qms_risk_notify_trg after insert or update of data on public.qms_records
for each row execute function public.qms_risk_notify();
