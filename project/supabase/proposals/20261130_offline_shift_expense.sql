-- =====================================================================
-- مصروف نقدي من درج الوردية: ذرّي ومانع للتكرار (للعمل بلا إنترنت).
--  نفس منطق addShiftExpense: قيد (مدين مصروف / دائن الصندوق) + سطر في gl_pos_shift_expenses.
--  يستعمل offline_op_log القائم. يرفض إن كانت الوردية مغلقة أو من منشأة/فرع آخر.
--  لا تعديل ولا حذف لأي بيانات قائمة. الرجوع: 20261130_offline_shift_expense_rollback.sql
-- =====================================================================
create or replace function public.post_shift_expense(p_org bigint, p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_key uuid := nullif(p->>'idempotency_key','')::uuid;
  v_shift bigint := nullif(p->>'shift_id','')::bigint;
  v_date date := (p->>'date')::date;
  v_amt numeric := round(coalesce(nullif(p->>'amount','')::numeric,0),2);
  v_reason text := nullif(trim(p->>'reason'),'');
  v_eacc bigint := nullif(p->>'expense_account_id','')::bigint;
  v_cacc bigint := nullif(p->>'cash_account_id','')::bigint;
  v_sh record; v_old record; v_year int; v_eno int; v_entry bigint; v_id bigint; v_chk bigint;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode='42501'; end if;
  if v_key is null then raise exception 'idempotency_key is required' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('post_shift_expense:'||p_org||':'||v_key,0));
  select * into v_old from public.offline_op_log where organization_id=p_org and op_key=v_key;
  if found then return jsonb_build_object('ok',true,'duplicate',true,'id',v_old.ref_id); end if;
  if v_date is null or extract(year from v_date) not between 2000 and 2200 then raise exception 'Invalid expense date' using errcode='22007'; end if;
  if v_amt <= 0 then raise exception 'Amount must be greater than zero' using errcode='23514'; end if;
  if v_eacc is null or v_cacc is null or v_eacc = v_cacc then raise exception 'Expense and cash accounts are required and must differ' using errcode='23514'; end if;
  select * into v_sh from public.gl_pos_shifts where id=v_shift and organization_id=p_org;
  if not found then raise exception 'Shift not found' using errcode='23514'; end if;
  if v_sh.status <> 'open' then raise exception 'Shift is closed' using errcode='23514'; end if;
  if v_sh.branch_id is not null and not public.can_access_branch(v_sh.branch_id::integer) then raise exception 'Branch access denied' using errcode='42501'; end if;
  for v_chk in select unnest(array[v_eacc, v_cacc]) loop
    if not exists (select 1 from public.gl_accounts a where a.id=v_chk and a.organization_id=p_org and not a.is_group and a.is_active) then
      raise exception 'Account % is invalid for this organization', v_chk using errcode='23514'; end if;
  end loop;

  v_year := extract(year from v_date)::int;
  perform pg_advisory_xact_lock(hashtextextended('gl_entry_no:'||p_org||':'||v_year,0));
  select coalesce(max(entry_no),0)+1 into v_eno from public.gl_journal_entries where organization_id=p_org and entry_year=v_year;
  insert into public.gl_journal_entries (organization_id,entry_no,entry_year,date,description,branch_id,status,entry_type)
  values (p_org,v_eno,v_year,v_date,'مصروف نقدي من الصندوق — '||coalesce(v_reason,''),v_sh.branch_id,'draft','payment') returning id into v_entry;
  insert into public.gl_journal_lines (entry_id,account_id,debit,credit,branch_id) values (v_entry,v_eacc,v_amt,0,v_sh.branch_id),(v_entry,v_cacc,0,v_amt,v_sh.branch_id);
  update public.gl_journal_entries set status='posted' where id=v_entry;
  insert into public.gl_pos_shift_expenses (organization_id,shift_id,amount,reason,expense_account_id,entry_id) values (p_org,v_shift,v_amt,v_reason,v_eacc,v_entry) returning id into v_id;
  insert into public.offline_op_log (organization_id,op_key,kind,ref_id) values (p_org,v_key,'shift_expense',v_id);
  return jsonb_build_object('ok',true,'duplicate',false,'id',v_id,'entry_id',v_entry,'amount',v_amt);
end;
$function$;
revoke all on function public.post_shift_expense(bigint,jsonb) from public, anon;
grant execute on function public.post_shift_expense(bigint,jsonb) to authenticated;
