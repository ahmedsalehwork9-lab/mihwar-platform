-- =============================================================
-- سياسة الاعتماد: حد مبلغ + صلاحية معتمِد + مرفق عند الاعتماد
-- لم تُنفَّذ على قاعدة البيانات الحقيقية — تنتظر موافقة صريحة.
--  1) gl_journal_settings.approval_over: إن وُجد مع require_approval فالاعتماد يلزم للقيد الذي مجموع مدينه >= الحد فقط.
--  2) gl_journal_post يفرض ذلك في الخادم؛ القيد العكسي معفى.
--  3) gl_journal_approve يشترط has_perm('accounting','approve') (المدير يمر دائمًا) ومرفقًا عند تجاوز attachment_required_over.
-- لا تغيير على بيانات القيود الحالية ولا على أي دالة ترحيل أخرى.
-- =============================================================
alter table public.gl_journal_settings add column if not exists approval_over numeric;

create or replace function public.gl__entry_total(p_entry bigint) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(debit), 0) from public.gl_journal_lines where entry_id = p_entry
$$;
revoke execute on function public.gl__entry_total(bigint) from public, anon;
grant execute on function public.gl__entry_total(bigint) to authenticated;

create or replace function public.gl_journal_post(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare e public.gl_journal_entries%rowtype; s public.gl_journal_settings%rowtype; v_total numeric;
begin
  select * into e from public.gl_journal_entries where id = p_id for update; if not found then raise exception 'entry not found'; end if;
  perform public.gl__assert_org(e.organization_id);
  if e.status = 'posted' then raise exception 'entry is already posted'; end if;
  perform public.gl__check_period(e.organization_id, e.date);
  select * into s from public.gl_journal_settings where organization_id = e.organization_id;
  v_total := public.gl__entry_total(p_id);
  if coalesce(s.require_approval, false) and e.reversed_of is null
     and (s.approval_over is null or v_total >= s.approval_over)
     and e.approval_state <> 'approved' then
    raise exception 'approval is required before posting';
  end if;
  perform public.gl__check_lines(e.organization_id, (select coalesce(jsonb_agg(jsonb_build_object('account_id', account_id, 'debit', debit, 'credit', credit)), '[]'::jsonb) from public.gl_journal_lines where entry_id = p_id));
  update public.gl_journal_entries set status = 'posted', posted_by = auth.uid(), posted_at = now() where id = p_id;
  perform public.gl__audit(e.organization_id, p_id, 'post', null, null, null);
end $$;

create or replace function public.gl_journal_approve(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare e public.gl_journal_entries%rowtype; s public.gl_journal_settings%rowtype;
begin
  select * into e from public.gl_journal_entries where id = p_id for update; if not found then raise exception 'entry not found'; end if;
  perform public.gl__assert_org(e.organization_id);
  if e.status <> 'draft' or e.approval_state <> 'pending' then raise exception 'entry is not awaiting approval'; end if;
  if not public.has_perm('accounting', 'approve') then raise exception 'no approval permission' using errcode = '42501'; end if;
  if e.created_by is not null and e.created_by = auth.uid() and not public.is_admin() then raise exception 'creator cannot approve own entry'; end if;
  select * into s from public.gl_journal_settings where organization_id = e.organization_id;
  if s.attachment_required_over is not null and e.reversed_of is null and public.gl__entry_total(p_id) >= s.attachment_required_over
     and not exists (select 1 from public.gl_journal_attachments a where a.entry_id = p_id) then
    raise exception 'attachment is required before approval';
  end if;
  update public.gl_journal_entries set approval_state = 'approved', approved_by = auth.uid(), approved_at = now() where id = p_id;
  perform public.gl__audit(e.organization_id, p_id, 'approve', null, null, null);
end $$;
