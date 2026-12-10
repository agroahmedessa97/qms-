/* ============================================================
   009 — إشعار الطرف التاني عند أي تغيير في سجل مرتبط
   ============================================================ */
create or replace function public.qms_link_notify() returns trigger
language plpgsql security definer set search_path to 'public' as $fn$
declare
  me uuid := auth.uid();
  actor text;
  r record;
  label text;
  body_txt text;
begin
  if tg_op <> 'UPDATE' then return new; end if;
  if new.kind <> 'rec' then return new; end if;
  if new.data is not distinct from old.data then return new; end if;
  select coalesce(nullif(m.name,''), m.email) into actor from qms_members m
    where m.company_id = new.company_id and m.user_id = me limit 1;
  actor := coalesce(actor, 'حد في التيم');
  for r in
    select l.rel, rt.label_ar
    from qms_links l
    left join qms_rel_types rt on rt.company_id = l.company_id and rt.code = l.rel
    where l.company_id = new.company_id and not l.deleted
      and ((l.a_kind = 'rec' and l.a_key = new.rec_key) or (l.b_kind = 'rec' and l.b_key = new.rec_key))
  loop
    label := coalesce(r.label_ar, r.rel);
    body_txt := 'السجل ' || coalesce(new.data->>'code','') || coalesce(' ' || (new.data->>'no'), '') ||
                ' (' || label || ') اتغيّر — الحالة: ' || coalesce(new.data->>'status','—') ||
                ' • بواسطة ' || actor;
    perform public.qms_notify(new.company_id, 'link', 'تحديث في سجل مرتبط', body_txt,
      new.rec_key, '#rec?id=' || new.rec_key,
      jsonb_build_object('rel', r.rel, 'from', new.rec_key));
  end loop;
  return new;
end $fn$;

drop trigger if exists qms_link_notify_trg on public.qms_records;
create trigger qms_link_notify_trg after update on public.qms_records
for each row execute function public.qms_link_notify();
