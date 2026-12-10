/* ============================================================
   006 — محرك الربط العام: كتالوج علاقات + روابط + قاعدة الإغلاق
   مفيش أي نوع سجل مذكور هنا؛ المخالفة ← إجراء تصحيحي مجرد بذرة في الكتالوج.
   ============================================================ */

create table if not exists public.qms_rel_types (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.qms_companies(id) on delete cascade,
  code text not null,
  label_ar text not null default '',
  label_en text not null default '',
  inverse_ar text not null default '',
  directed boolean not null default false,
  default_blocking boolean not null default false,
  notify text not null default 'other_owner',
  spawn jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (company_id, code)
);
alter table public.qms_rel_types enable row level security;
drop policy if exists qms_rel_read on public.qms_rel_types;
create policy qms_rel_read on public.qms_rel_types for select using (public.qms_is_member(company_id));
drop policy if exists qms_rel_write on public.qms_rel_types;
create policy qms_rel_write on public.qms_rel_types for all
  using (public.qms_can_manage(company_id)) with check (public.qms_can_manage(company_id));

create table if not exists public.qms_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.qms_companies(id) on delete cascade,
  a_kind text not null, a_key text not null,
  b_kind text not null, b_key text not null,
  rel text not null,
  blocking boolean not null default false,
  meta jsonb not null default '{}'::jsonb,
  deleted boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index if not exists qms_links_uniq on public.qms_links (company_id, a_kind, a_key, b_kind, b_key, rel) where not deleted;
create index if not exists qms_links_a on public.qms_links (company_id, a_kind, a_key) where not deleted;
create index if not exists qms_links_b on public.qms_links (company_id, b_kind, b_key) where not deleted;
alter table public.qms_links enable row level security;
drop policy if exists qms_links_read on public.qms_links;
create policy qms_links_read on public.qms_links for select using (public.qms_is_member(company_id));
drop policy if exists qms_links_write on public.qms_links;
create policy qms_links_write on public.qms_links for all using (public.qms_is_member(company_id)) with check (public.qms_is_member(company_id));

/* ---------- بذرة كتالوج العلاقات لأي شركة لسه مفيهاش كتالوج ---------- */
create or replace function public.qms_rel_seed(p_company uuid) returns int
language plpgsql security definer set search_path to 'public' as $fn$
declare n int := 0;
begin
  if auth.uid() is null then raise exception 'مش مسجل دخول'; end if;
  if not public.qms_is_member(p_company) then raise exception 'مش عضو في الشركة'; end if;
  if exists (select 1 from qms_rel_types where company_id = p_company) then return 0; end if;
  insert into qms_rel_types (company_id, code, label_ar, label_en, inverse_ar, directed, default_blocking, notify, spawn)
  values
    (p_company,'nc_capa','مخالفة ← إجراء تصحيحي','Nonconformity → corrective action','إجراء تصحيحي لمخالفة', true, true, 'other_owner',
      jsonb_build_object('enabled', true, 'mode', 'spawn')),
    (p_company,'capa_verify','إجراء تصحيحي ← تحقق من الفاعلية','Corrective action → effectiveness check','تحقق من إجراء', true, true, 'other_owner',
      jsonb_build_object('enabled', true, 'mode', 'spawn')),
    (p_company,'risk_action','خطر ← إجراء','Risk → action','إجراء لخطر', true, false, 'other_owner', '{}'::jsonb),
    (p_company,'doc_rec','مستند ← سجل','Document → record','سجل لمستند', true, false, 'other_owner', '{}'::jsonb),
    (p_company,'complaint_nc','شكوى ← مخالفة','Complaint → nonconformity','مخالفة لشكوى', true, false, 'other_owner', '{}'::jsonb);
  get diagnostics n = row_count;
  return n;
end $fn$;
grant execute on function public.qms_rel_seed(uuid) to authenticated;

/* ---------- ربط وفصل، وكل حركة بتتسجل في سجل التغييرات ---------- */
create or replace function public.qms_link_add(
  p_company uuid, p_a_kind text, p_a_key text, p_b_kind text, p_b_key text, p_rel text, p_blocking boolean default null
) returns uuid
language plpgsql security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid(); nm text; rid uuid; rel_row qms_rel_types; blk boolean;
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not exists (select 1 from qms_members m where m.company_id = p_company and m.user_id = me) then
    raise exception 'مش عضو في الشركة';
  end if;
  if p_a_kind = p_b_kind and p_a_key = p_b_key then raise exception 'مش منطقي تربط السجل بنفسه'; end if;
  select * into rel_row from qms_rel_types where company_id = p_company and code = p_rel;
  blk := coalesce(p_blocking, rel_row.default_blocking, false);
  insert into qms_links (company_id, a_kind, a_key, b_kind, b_key, rel, blocking, created_by)
  values (p_company, p_a_kind, p_a_key, p_b_kind, p_b_key, p_rel, blk, me)
  on conflict (company_id, a_kind, a_key, b_kind, b_key, rel) where not deleted
  do update set blocking = excluded.blocking, deleted = false, deleted_at = null
  returning id into rid;
  select coalesce(nullif(m.name,''), m.email) into nm from qms_members m
    where m.company_id = p_company and m.user_id = me limit 1;
  insert into qms_audit (company_id, actor_id, actor_name, kind, rec_key, action, meta)
  values (p_company, me, coalesce(nm, auth.jwt() ->> 'email'), 'rec',
          case when p_a_kind = 'rec' then p_a_key else p_b_key end, 'link',
          jsonb_build_object('rel', p_rel, 'a', p_a_kind || ':' || p_a_key, 'b', p_b_kind || ':' || p_b_key, 'blocking', blk));
  return rid;
end $fn$;
grant execute on function public.qms_link_add(uuid,text,text,text,text,text,boolean) to authenticated;

create or replace function public.qms_link_remove(p_company uuid, p_id uuid) returns boolean
language plpgsql security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid(); nm text; l qms_links;
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not exists (select 1 from qms_members m where m.company_id = p_company and m.user_id = me) then
    raise exception 'مش عضو في الشركة';
  end if;
  select * into l from qms_links where id = p_id and company_id = p_company and not deleted;
  if l.id is null then return false; end if;
  update qms_links set deleted = true, deleted_at = now() where id = p_id;
  select coalesce(nullif(m.name,''), m.email) into nm from qms_members m
    where m.company_id = p_company and m.user_id = me limit 1;
  insert into qms_audit (company_id, actor_id, actor_name, kind, rec_key, action, meta)
  values (p_company, me, coalesce(nm, auth.jwt() ->> 'email'), 'rec',
          case when l.a_kind = 'rec' then l.a_key else l.b_key end, 'unlink',
          jsonb_build_object('rel', l.rel, 'a', l.a_kind || ':' || l.a_key, 'b', l.b_kind || ':' || l.b_key));
  return true;
end $fn$;
grant execute on function public.qms_link_remove(uuid,uuid) to authenticated;

/* ---------- قايمة كل المرتبط بسجل، في الاتجاهين ---------- */
create or replace function public.qms_links_of(p_company uuid, p_kind text, p_key text)
returns table(link_id uuid, rel text, rel_label text, dir text, blocking boolean,
              other_kind text, other_key text, other_code text, other_no text, other_title text,
              other_status text, other_locked boolean, other_owner text, other_dept text)
language plpgsql stable security definer set search_path to 'public' as $fn$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'مش مسجل دخول'; end if;
  if not public.qms_is_member(p_company) then raise exception 'مش عضو في الشركة'; end if;
  return query
  select l.id, l.rel, coalesce(rt.label_ar, l.rel),
         case when l.a_kind = p_kind and l.a_key = p_key then 'out' else 'in' end,
         l.blocking,
         case when l.a_kind = p_kind and l.a_key = p_key then l.b_kind else l.a_kind end,
         case when l.a_kind = p_kind and l.a_key = p_key then l.b_key else l.a_key end,
         coalesce(r.data->>'code',''), coalesce(r.data->>'no',''), coalesce(r.data->>'title',''),
         coalesce(r.data->>'status',''), coalesce((r.data->>'locked') = 'true', false),
         coalesce(r.owner_email, r.data->>'by',''), coalesce(r.dept, r.data->>'dept','')
  from qms_links l
  left join qms_rel_types rt on rt.company_id = l.company_id and rt.code = l.rel
  left join qms_records r
    on r.company_id = l.company_id
   and r.kind = case when l.a_kind = p_kind and l.a_key = p_key then l.b_kind else l.a_kind end
   and r.rec_key = case when l.a_kind = p_kind and l.a_key = p_key then l.b_key else l.a_key end
  where l.company_id = p_company and not l.deleted
    and ((l.a_kind = p_kind and l.a_key = p_key) or (l.b_kind = p_kind and l.b_key = p_key))
  order by l.created_at desc;
end $fn$;
grant execute on function public.qms_links_of(uuid,text,text) to authenticated;

/* ---------- قاعدة الإغلاق: مفيش إغلاق وفي طرف مرتبط لسه مفتوح ---------- */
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
    on r.company_id = l.company_id
   and r.kind = case when l.a_kind = 'rec' and l.a_key = new.rec_key then l.b_kind else l.a_kind end
   and r.rec_key = case when l.a_kind = 'rec' and l.a_key = new.rec_key then l.b_key else l.a_key end
  where l.company_id = new.company_id and not l.deleted and l.blocking
    and ((l.a_kind = 'rec' and l.a_key = new.rec_key) or (l.b_kind = 'rec' and l.b_key = new.rec_key))
    and coalesce(r.data->>'status','') not in ('closed','approved')
    and not r.deleted;
  if coalesce(open_cnt,0) > 0 then
    raise exception 'مش ممكن إغلاق السجل: فيه طرف مرتبط لسه مفتوح (%) — اقفله الأول، أو إغلاق إجباري من مسؤول النظام بسبب.', coalesce(first_open,'—');
  end if;
  return new;
end $fn$;

drop trigger if exists qms_link_close_guard_trg on public.qms_records;
create trigger qms_link_close_guard_trg before update on public.qms_records
for each row execute function public.qms_link_close_guard();
