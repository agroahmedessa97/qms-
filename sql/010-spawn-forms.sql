/* 010 — ربط العلاقات اللي بتولّد سجل جديد بنماذج الكتالوج
   مخالفة ← إجراء تصحيحي: QA-F012 • إجراء ← تحقق من الفاعلية: QA-F014 */
update public.qms_rel_types set spawn = jsonb_build_object('enabled', true, 'mode', 'spawn', 'form_code', 'QA-F012')
 where code = 'nc_capa';
update public.qms_rel_types set spawn = jsonb_build_object('enabled', true, 'mode', 'spawn', 'form_code', 'QA-F014')
 where code = 'capa_verify';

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
      jsonb_build_object('enabled', true, 'mode', 'spawn', 'form_code', 'QA-F012')),
    (p_company,'capa_verify','إجراء تصحيحي ← تحقق من الفاعلية','Corrective action → effectiveness check','تحقق من إجراء', true, true, 'other_owner',
      jsonb_build_object('enabled', true, 'mode', 'spawn', 'form_code', 'QA-F014')),
    (p_company,'risk_action','خطر ← إجراء','Risk → action','إجراء لخطر', true, false, 'other_owner', '{}'::jsonb),
    (p_company,'doc_rec','مستند ← سجل','Document → record','سجل لمستند', true, false, 'other_owner', '{}'::jsonb),
    (p_company,'complaint_nc','شكوى ← مخالفة','Complaint → nonconformity','مخالفة لشكوى', true, false, 'other_owner', '{}'::jsonb);
  get diagnostics n = row_count;
  return n;
end $fn$;
