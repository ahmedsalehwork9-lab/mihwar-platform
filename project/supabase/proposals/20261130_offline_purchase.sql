-- =====================================================================
-- فاتورة مشتريات ذرّية ومانعة للتكرار (للعمل بلا إنترنت). نفس منطق createPurchaseInvoice:
--  قيد (مدين مخزون/مصروف/أصل + ضريبة مدخلات = دائن خزنة + مورد) + فاتورة + استلام مخزون بالمتوسط المرجّح.
--  يستعمل offline_op_log القائم لمنع التكرار (لا تغيير على جداول قائمة). لا يمسّ بيانات تاريخية.
--  الرجوع: 20261130_offline_purchase_rollback.sql
-- =====================================================================
create or replace function public.post_purchase_invoice(p_org bigint, p jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid    uuid := auth.uid();
  v_key    uuid := nullif(p->>'idempotency_key','')::uuid;
  v_branch bigint := nullif(p->>'branch_id','')::bigint;
  v_date   date := (p->>'date')::date;
  v_due    date := nullif(p->>'due_date','')::date;
  v_party  bigint := nullif(p->>'party_id','')::bigint;
  v_sname  text := nullif(trim(p->>'supplier_name'),'');
  v_sinv   text := nullif(trim(p->>'supplier_invoice_no'),'');
  v_kind   text := coalesce(nullif(p->>'purchase_kind',''),'inventory');
  v_dacc   bigint := nullif(p->>'debit_account_id','')::bigint;
  v_tacc   bigint := nullif(p->>'tax_account_id','')::bigint;
  v_ptype  text := coalesce(nullif(p->>'payment_type',''),'credit');
  v_tre    bigint := nullif(p->>'treasury_account_id','')::bigint;
  v_sacc   bigint := nullif(p->>'supplier_account_id','')::bigint;
  v_rate   numeric := coalesce(nullif(p->>'tax_rate','')::numeric, 0);
  v_incl   boolean := coalesce((p->>'tax_inclusive')::boolean, false);
  v_paidin numeric := coalesce(nullif(p->>'paid_amount','')::numeric, 0);
  v_notes  text := nullif(trim(p->>'notes'),'');
  v_items  jsonb := coalesce(p->'items','[]'::jsonb);
  v_year integer; v_gross numeric := 0; v_sub numeric; v_tax numeric; v_total numeric;
  v_paid numeric; v_due2 numeric; v_factor numeric;
  v_no integer; v_eno integer; v_entry bigint; v_inv bigint; v_old record;
  it jsonb; v_pid bigint; v_q numeric; v_uc numeric; v_unit numeric;
  v_cq integer; v_cc numeric; v_nq numeric; v_nc numeric; v_chk bigint;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then
    raise exception 'Organization access denied' using errcode = '42501'; end if;
  if v_key is null then raise exception 'idempotency_key is required' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('post_purchase_invoice:' || p_org || ':' || v_key, 0));
  select * into v_old from public.offline_op_log where organization_id = p_org and op_key = v_key;
  if found then
    select invoice_no, invoice_year, entry_id into v_no, v_year, v_entry from public.gl_purchase_invoices where id = v_old.ref_id;
    return jsonb_build_object('ok', true, 'duplicate', true, 'id', v_old.ref_id, 'invoice_no', v_no, 'invoice_year', v_year, 'entry_id', v_entry);
  end if;

  if v_date is null or extract(year from v_date) not between 2000 and 2200 then raise exception 'Invalid invoice date' using errcode = '22007'; end if;
  if v_due is not null and v_due < v_date then raise exception 'Due date is before invoice date' using errcode = '23514'; end if;
  if v_rate < 0 or v_rate > 100 then raise exception 'Invalid tax rate' using errcode = '23514'; end if;
  if v_kind not in ('inventory','expense','asset') then raise exception 'Invalid purchase kind' using errcode = '23514'; end if;
  if v_ptype not in ('cash','credit','partial','card') then raise exception 'Invalid payment type' using errcode = '23514'; end if;
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then raise exception 'Items are required' using errcode = '23514'; end if;
  if v_branch is not null then
    if not exists (select 1 from public.shops s where s.id = v_branch and s.organization_id = p_org) then
      raise exception 'Branch does not belong to this organization' using errcode = '23514'; end if;
    if not public.can_access_branch(v_branch::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  end if;
  if v_dacc is null then raise exception 'Debit account is required' using errcode = '23514'; end if;

  for it in select * from jsonb_array_elements(v_items) loop
    v_gross := v_gross + coalesce((it->>'qty')::numeric,0) * coalesce((it->>'unit_cost')::numeric,0);
  end loop;
  v_gross := round(v_gross, 2);
  if v_incl then v_total := v_gross; v_sub := round(v_gross/(1+v_rate/100), 2); v_tax := round(v_total - v_sub, 2);
  else v_sub := v_gross; v_tax := round(v_gross*v_rate/100, 2); v_total := round(v_sub + v_tax, 2); end if;
  if v_total <= 0 then raise exception 'Invoice total is zero' using errcode = '23514'; end if;

  v_paid := case when v_ptype in ('cash','card') then v_total when v_ptype = 'credit' then 0
                 else least(greatest(v_paidin,0), v_total) end;
  v_due2 := round(v_total - v_paid, 2);
  if v_paid > 0 and v_tre is null then raise exception 'Treasury account is required' using errcode = '23514'; end if;
  if v_due2 > 0 and v_sacc is null then raise exception 'Supplier account is required' using errcode = '23514'; end if;
  if v_tax > 0 and v_tacc is null then raise exception 'Input VAT account is required' using errcode = '23514'; end if;

  for v_chk in select x from unnest(array[v_dacc, case when v_tax>0 then v_tacc end, case when v_paid>0 then v_tre end, case when v_due2>0 then v_sacc end]) x where x is not null loop
    if not exists (select 1 from public.gl_accounts a where a.id = v_chk and a.organization_id = p_org and not a.is_group and a.is_active) then
      raise exception 'Account % is invalid for this organization', v_chk using errcode = '23514'; end if;
  end loop;
  if v_party is not null and not exists (select 1 from public.gl_parties gp where gp.id = v_party and gp.organization_id = p_org) then
    raise exception 'Party does not belong to this organization' using errcode = '23514'; end if;

  v_year := extract(year from v_date)::integer;
  perform pg_advisory_xact_lock(hashtextextended('gl_entry_no:' || p_org || ':' || v_year, 0));
  select coalesce(max(entry_no),0)+1 into v_eno from public.gl_journal_entries where organization_id = p_org and entry_year = v_year;
  insert into public.gl_journal_entries (organization_id, entry_no, entry_year, date, description, branch_id, status, entry_type, notes)
  values (p_org, v_eno, v_year, v_date, 'فاتورة مشتريات — ' || coalesce(v_sname,'مورد نقدي'), v_branch, 'draft', 'purchases', v_notes)
  returning id into v_entry;
  insert into public.gl_journal_lines (entry_id, account_id, debit, credit, branch_id) values (v_entry, v_dacc, v_sub, 0, v_branch);
  if v_tax > 0 then insert into public.gl_journal_lines (entry_id, account_id, debit, credit, branch_id) values (v_entry, v_tacc, v_tax, 0, v_branch); end if;
  if v_paid > 0 then insert into public.gl_journal_lines (entry_id, account_id, debit, credit, branch_id) values (v_entry, v_tre, 0, v_paid, v_branch); end if;
  if v_due2 > 0 then insert into public.gl_journal_lines (entry_id, account_id, debit, credit, branch_id, party_id, due_date) values (v_entry, v_sacc, 0, v_due2, v_branch, v_party, v_due); end if;
  update public.gl_journal_entries set status = 'posted' where id = v_entry;

  perform pg_advisory_xact_lock(hashtextextended('gl_purchase_no:' || p_org || ':' || v_year, 0));
  select coalesce(max(invoice_no),0)+1 into v_no from public.gl_purchase_invoices where organization_id = p_org and invoice_year = v_year;
  insert into public.gl_purchase_invoices (organization_id, branch_id, invoice_no, invoice_year, date, due_date, supplier_invoice_no, party_id, supplier_name,
      purchase_kind, debit_account_id, tax_account_id, payment_type, treasury_account_id, supplier_account_id, paid_amount, subtotal, tax_rate, tax_amount,
      tax_inclusive, total, items, notes, entry_id, status)
  values (p_org, v_branch, v_no, v_year, v_date, v_due, v_sinv, v_party, v_sname, v_kind, v_dacc, v_tacc, v_ptype, v_tre, v_sacc, v_paid, v_sub, v_rate, v_tax,
      v_incl, v_total, v_items, v_notes, v_entry, 'posted') returning id into v_inv;

  if v_kind = 'inventory' then
    v_factor := case when v_gross > 0 then v_sub / v_gross else 1 end;
    for it in select * from jsonb_array_elements(v_items) loop
      v_pid := nullif(it->>'product_id','')::bigint; v_q := coalesce((it->>'qty')::numeric,0);
      continue when v_pid is null or v_q <= 0;
      v_uc := coalesce((it->>'unit_cost')::numeric,0);
      v_unit := round(v_uc * v_factor, 4);
      select quantity, price into v_cq, v_cc from public.products where id = v_pid and organization_id = p_org for update;
      if not found then raise exception 'Product % does not belong to this organization', v_pid using errcode = '23514'; end if;
      v_cq := coalesce(v_cq,0); v_cc := coalesce(v_cc,0); v_nq := v_cq + v_q;
      v_nc := case when v_nq > 0 then round((v_cq*v_cc + v_q*v_unit)/v_nq, 2) else v_cc end;
      update public.products set quantity = round(v_nq)::integer, price = v_nc where id = v_pid;
      if v_nc is distinct from v_cc then
        insert into public.gl_price_history (organization_id, product_id, old_cost, new_cost, source, changed_by) values (p_org, v_pid, v_cc, v_nc, 'purchase', v_uid);
      end if;
      insert into public.gl_stock_moves (organization_id, branch_id, product_id, move_type, qty, unit_cost, ref_type, ref_id, notes, created_by)
      values (p_org, v_branch, v_pid, 'purchase_in', v_q, v_unit, 'gl_purchase_invoices', v_inv, nullif(it->>'description',''), v_uid);
    end loop;
  end if;

  insert into public.offline_op_log (organization_id, op_key, kind, ref_id) values (p_org, v_key, 'purchase', v_inv);
  return jsonb_build_object('ok', true, 'duplicate', false, 'id', v_inv, 'invoice_no', v_no, 'invoice_year', v_year, 'entry_id', v_entry, 'total', v_total);
end;
$function$;
revoke all on function public.post_purchase_invoice(bigint, jsonb) from public, anon;
grant execute on function public.post_purchase_invoice(bigint, jsonb) to authenticated;
