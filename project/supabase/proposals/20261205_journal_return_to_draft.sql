-- =============================================================
-- مقترح (لم يُنفَّذ): إعادة قيد غير مُرحَّل إلى «مسودة» بعد إرساله للاعتماد أو اعتماده.
-- لا يمسّ أي قيد مُرحَّل ولا أي بيانات محاسبية: يغيّر approval_state فقط على قيود status = 'draft'.
-- القيد المُرحَّل يُصحَّح بقيد عكسي فقط (gl_journal_reverse). السبب مطلوب ويُسجَّل في gl_journal_audit.
-- يعتمد على: 20261127_journal_center.sql (الأعمدة والدوال gl__assert_org / gl__audit).
-- يحتاج موافقة صريحة قبل التطبيق على قاعدة البيانات الحقيقية. Rollback: 20261205_journal_return_to_draft_rollback.sql
-- =============================================================
begin;

create or replace function public.gl_journal_return_to_draft(p_id bigint, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare e public.gl_journal_entries%rowtype;
begin
  select * into e from public.gl_journal_entries where id = p_id for update;
  if not found then raise exception 'entry not found'; end if;
  perform public.gl__assert_org(e.organization_id);
  if e.status = 'posted' then raise exception 'posted entries cannot be returned to draft'; end if;
  if e.approval_state not in ('pending', 'approved') then raise exception 'entry is not pending or approved'; end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'reason is required'; end if;
  update public.gl_journal_entries
     set approval_state = 'none', approved_by = null, approved_at = null
   where id = p_id;
  perform public.gl__audit(e.organization_id, p_id, 'return_to_draft',
    jsonb_build_object('approval_state', e.approval_state, 'approved_by', e.approved_by, 'approved_at', e.approved_at),
    jsonb_build_object('approval_state', 'none'), btrim(p_reason));
end $$;

revoke execute on function public.gl_journal_return_to_draft(bigint, text) from public, anon;
grant execute on function public.gl_journal_return_to_draft(bigint, text) to authenticated;

commit;
