-- =====================================================================
-- مرتجعات (مشتريات + مبيعات) ذرّية ومانعة للتكرار، للعمل بلا إنترنت.
--  الخادم هو المرجع: يقرأ الفاتورة الأصلية، يتحقق من الكميات المتاحة للإرجاع (يشمل ما رُفع من أجهزة أخرى)،
--  يحسب المبالغ بنفس منطق الواجهة، ثم ينشئ القيد + المرتجع + حركة المخزون في معاملة واحدة.
--  مفتاح التكرار عبر offline_op_log القائم. لا تعديل ولا حذف لأي بيانات تاريخية.
--  الرجوع: 20261130_offline_returns_rollback.sql
-- =====================================================================
create or replace function public.post_purchase_return(p_org bigint, p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_key uuid := nullif(p->>'idempotency_key','')::uuid;
  v_invid bigint := nullif(p->>'original_invoice_id','')::bigint;
  v_date date := (p->>'date')::date;
  v_mode text := p->>'refund_mode';
  v_racc bigint := nullif(p->>'refund_account_id','')::bigint;
  v_notes text := nullif(trim(p->>'notes'),'');
  v_inv record; v_old record; it jsonb; oi jsonb; v_idx int; v_q numeric; v_uc numeric;
  v_out jsonb := '[]'::jsonb; v_gross numeric := 0; v_sub numeric; v_tax numeric; v_total numeric; v_r numeric;
  v_year int; v_no int; v_eno int; v_entry bigint; v_ret bigint; v_used numeric; v_factor numeric;
  v_pid bigint; v_cq integer;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode='42501'; end if;
  if v_key is null then raise exception 'idempotency_key is required' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('post_purchase_return:'||p_org||':'||v_key,0));
  select * into v_old from public.offline_op_log where organization_id=p_org and op_key=v_key;
  if found then
    select return_no, return_year, entry_id into v_no, v_year, v_entry from public.gl_purchase_returns where id=v_old.ref_id;
    return jsonb_build_object('ok',true,'duplicate',true,'id',v_old.ref_id,'return_no',v_no,'return_year',v_year,'entry_id',v_entry);
  end if;
  if v_date is null or extract(year from v_date) not between 2000 and 2200 then raise exception 'Invalid return date' using errcode='22007'; end if;
  if v_mode not in ('cash','credit') then raise exception 'Invalid refund mode' using errcode='23514'; end if;
  perform pg_advisory_xact_lock(hashtextextended('purchase_return_inv:'||p_org||':'||v_invid,0));
  select * into v_inv from public.gl_purchase_invoices where id=v_invid and organization_id=p_org;
  if not found then raise exception 'Original invoice not found' using errcode='23514'; end if;
  if v_inv.branch_id is not null and not public.can_access_branch(v_inv.branch_id::integer) then raise exception 'Branch access denied' using errcode='42501'; end if;
  if coalesce(p->'items','[]'::jsonb)='[]'::jsonb then raise exception 'Items are required' using errcode='23514'; end if;

  for it in select * from jsonb_array_elements(p->'items') loop
    v_idx := nullif(it->>'original_item_index','')::int; v_q := coalesce((it->>'qty')::numeric,0);
    continue when v_q <= 0;
    oi := v_inv.items -> v_idx;
    if v_idx is null or oi is null then raise exception 'Invalid item index' using errcode='23514'; end if;
    select coalesce(sum((x->>'qty')::numeric),0) into v_used from public.gl_purchase_returns r, jsonb_array_elements(r.items) x
     where r.original_invoice_id=v_invid and r.status='posted' and (x->>'original_item_index')::int=v_idx;
    if v_q > coalesce((oi->>'qty')::numeric,0) - v_used + 0.000001 then raise exception 'Quantity exceeds the returnable amount' using errcode='23514'; end if;
    v_uc := coalesce((oi->>'unit_cost')::numeric,0);
    v_out := v_out || jsonb_build_object('original_item_index',v_idx,'product_id',nullif(oi->>'product_id','')::bigint,'description',coalesce(oi->>'description',''),'qty',v_q,'unit_cost',v_uc,'line_total',round(v_q*v_uc,2));
    v_gross := v_gross + v_q*v_uc;
  end loop;
  v_gross := round(v_gross,2);
  if jsonb_array_length(v_out)=0 or v_gross<=0 then raise exception 'Return value is zero' using errcode='23514'; end if;
  v_r := v_inv.tax_rate/100;
  if v_inv.tax_inclusive then v_total:=v_gross; v_sub:=round(v_gross/(1+v_r),2); v_tax:=round(v_total-v_sub,2);
  else v_sub:=v_gross; v_tax:=round(v_gross*v_r,2); v_total:=round(v_sub+v_tax,2); end if;

  if v_mode='cash' then
    if v_racc is null or not exists (select 1 from public.gl_accounts a where a.id=v_racc and a.organization_id=p_org and not a.is_group and a.is_active) then raise exception 'Refund account is invalid' using errcode='23514'; end if;
  elsif v_inv.supplier_account_id is null then raise exception 'Original invoice has no supplier account' using errcode='23514'; end if;
  if v_tax>0 and v_inv.tax_account_id is null then raise exception 'Original invoice has no input VAT account' using errcode='23514'; end if;

  v_year := extract(year from v_date)::int;
  perform pg_advisory_xact_lock(hashtextextended('gl_purchase_ret_no:'||p_org||':'||v_year,0));
  select coalesce(max(return_no),0)+1 into v_no from public.gl_purchase_returns where organization_id=p_org and return_year=v_year;
  perform pg_advisory_xact_lock(hashtextextended('gl_entry_no:'||p_org||':'||v_year,0));
  select coalesce(max(entry_no),0)+1 into v_eno from public.gl_journal_entries where organization_id=p_org and entry_year=v_year;
  insert into public.gl_journal_entries (organization_id,entry_no,entry_year,date,description,branch_id,status,entry_type,notes)
  values (p_org,v_eno,v_year,v_date,'مرتجع مشتريات PR-'||v_year||'-'||lpad(v_no::text,4,'0')||' — فاتورة '||v_inv.invoice_no||'/'||v_inv.invoice_year,v_inv.branch_id,'draft','purchase_return',v_notes)
  returning id into v_entry;
  if v_mode='cash' then insert into public.gl_journal_lines (entry_id,account_id,debit,credit,branch_id) values (v_entry,v_racc,v_total,0,v_inv.branch_id);
  else insert into public.gl_journal_lines (entry_id,account_id,debit,credit,branch_id,party_id) values (v_entry,v_inv.supplier_account_id,v_total,0,v_inv.branch_id,v_inv.party_id); end if;
  insert into public.gl_journal_lines (entry_id,account_id,debit,credit,branch_id) values (v_entry,v_inv.debit_account_id,0,v_sub,v_inv.branch_id);
  if v_tax>0 then insert into public.gl_journal_lines (entry_id,account_id,debit,credit,branch_id) values (v_entry,v_inv.tax_account_id,0,v_tax,v_inv.branch_id); end if;
  update public.gl_journal_entries set status='posted' where id=v_entry;

  insert into public.gl_purchase_returns (organization_id,branch_id,return_no,return_year,date,original_invoice_id,original_invoice_no,original_invoice_year,party_id,supplier_name,
     purchase_kind,credit_account_id,tax_account_id,refund_mode,refund_account_id,subtotal,tax_amount,total,items,notes,entry_id,status)
  values (p_org,v_inv.branch_id,v_no,v_year,v_date,v_invid,v_inv.invoice_no,v_inv.invoice_year,v_inv.party_id,v_inv.supplier_name,v_inv.purchase_kind,v_inv.debit_account_id,v_inv.tax_account_id,
     v_mode,case when v_mode='cash' then v_racc else v_inv.supplier_account_id end,v_sub,v_tax,v_total,v_out,v_notes,v_entry,'posted') returning id into v_ret;

  if v_inv.purchase_kind='inventory' then
    v_factor := case when v_gross>0 then v_sub/v_gross else 1 end;
    for it in select * from jsonb_array_elements(v_out) loop
      v_pid := nullif(it->>'product_id','')::bigint; continue when v_pid is null;
      select quantity into v_cq from public.products where id=v_pid and organization_id=p_org for update;
      continue when not found;
      update public.products set quantity = round(coalesce(v_cq,0) - (it->>'qty')::numeric)::integer where id=v_pid;
      insert into public.gl_stock_moves (organization_id,branch_id,product_id,move_type,qty,unit_cost,ref_type,ref_id,notes,created_by)
      values (p_org,v_inv.branch_id,v_pid,'purchase_return',-(it->>'qty')::numeric,round((it->>'unit_cost')::numeric*v_factor,4),'gl_purchase_returns',v_ret,nullif(it->>'description',''),v_uid);
    end loop;
  end if;
  insert into public.offline_op_log (organization_id,op_key,kind,ref_id) values (p_org,v_key,'purchase_return',v_ret);
  return jsonb_build_object('ok',true,'duplicate',false,'id',v_ret,'return_no',v_no,'return_year',v_year,'entry_id',v_entry,'total',v_total);
end;
$function$;

create or replace function public.post_sales_return(p_org bigint, p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_key uuid := nullif(p->>'idempotency_key','')::uuid;
  v_invid bigint := nullif(p->>'original_invoice_id','')::bigint;
  v_date date := (p->>'date')::date;
  v_mode text := p->>'refund_mode';
  v_racc bigint := nullif(p->>'refund_account_id','')::bigint;
  v_retacc bigint := nullif(p->>'return_account_id','')::bigint;
  v_taxacc bigint := nullif(p->>'tax_account_id','')::bigint;
  v_notes text := nullif(trim(p->>'notes'),'');
  v_inv record; v_old record; it jsonb; oi jsonb; v_idx int; v_q numeric; v_up numeric; v_cacc bigint;
  v_out jsonb := '[]'::jsonb; v_gross numeric := 0; v_sub numeric; v_tax numeric; v_total numeric; v_r numeric;
  v_year int; v_no bigint; v_eno int; v_entry bigint; v_ret bigint; v_used numeric; v_warn text; v_chk bigint;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode='42501'; end if;
  if v_key is null then raise exception 'idempotency_key is required' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('post_sales_return:'||p_org||':'||v_key,0));
  select * into v_old from public.offline_op_log where organization_id=p_org and op_key=v_key;
  if found then
    select return_no, return_year, entry_id into v_no, v_year, v_entry from public.gl_sales_returns where id=v_old.ref_id;
    return jsonb_build_object('ok',true,'duplicate',true,'id',v_old.ref_id,'return_no',v_no,'return_year',v_year,'entry_id',v_entry);
  end if;
  if v_date is null or extract(year from v_date) not between 2000 and 2200 then raise exception 'Invalid return date' using errcode='22007'; end if;
  if v_mode not in ('cash','credit') then raise exception 'Invalid refund mode' using errcode='23514'; end if;
  perform pg_advisory_xact_lock(hashtextextended('sales_return_inv:'||p_org||':'||v_invid,0));
  select * into v_inv from public.gl_sales_invoices where id=v_invid and organization_id=p_org;
  if not found then raise exception 'Original invoice not found' using errcode='23514'; end if;
  if v_inv.branch_id is null or not public.can_access_branch(v_inv.branch_id::integer) then raise exception 'Branch access denied' using errcode='42501'; end if;
  if coalesce(p->'items','[]'::jsonb)='[]'::jsonb then raise exception 'Items are required' using errcode='23514'; end if;

  for it in select * from jsonb_array_elements(p->'items') loop
    v_idx := nullif(it->>'original_item_index','')::int; v_q := coalesce((it->>'qty')::numeric,0);
    continue when v_q <= 0;
    oi := v_inv.items -> v_idx;
    if v_idx is null or oi is null then raise exception 'Invalid item index' using errcode='23514'; end if;
    select coalesce(sum((x->>'qty')::numeric),0) into v_used from public.gl_sales_returns r, jsonb_array_elements(r.items) x
     where r.original_invoice_id=v_invid and r.status='posted' and (x->>'original_item_index')::int=v_idx;
    if v_q > coalesce((oi->>'qty')::numeric,0) - v_used + 0.000001 then raise exception 'Quantity exceeds the returnable amount' using errcode='23514'; end if;
    v_up := coalesce((oi->>'unit_price')::numeric,0);
    v_out := v_out || jsonb_build_object('original_item_index',v_idx,'description',coalesce(oi->>'description',''),'qty',v_q,'unit_price',v_up,'line_total',round(v_q*v_up,2));
    v_gross := v_gross + v_q*v_up;
  end loop;
  v_gross := round(v_gross,2);
  if jsonb_array_length(v_out)=0 or v_gross<=0 then raise exception 'Return value is zero' using errcode='23514'; end if;
  v_r := coalesce(v_inv.tax_rate,0)/100;
  if v_inv.tax_inclusive then v_total:=v_gross; v_sub:=round(v_gross/(1+v_r),2); v_tax:=round(v_total-v_sub,2);
  else v_sub:=v_gross; v_tax:=round(v_gross*v_r,2); v_total:=round(v_sub+v_tax,2); end if;

  if v_mode='cash' then
    if v_racc is null then raise exception 'Refund account is required' using errcode='23514'; end if;
  else
    select account_id into v_cacc from public.gl_parties where id=v_inv.party_id and organization_id=p_org;
    if v_cacc is null then raise exception 'Customer has no receivable account' using errcode='23514'; end if;
  end if;
  if v_retacc is null then raise exception 'Sales returns account is required' using errcode='23514'; end if;
  if v_tax>0 and v_taxacc is null then v_taxacc := public.resolve_account(p_org, v_inv.branch_id, 'output_vat'); end if;   -- قيد الوردية مجمّع: نأخذ حساب الضريبة من إعدادات المنشأة
  if v_tax>0 and v_taxacc is null then raise exception 'Output VAT account is required' using errcode='23514'; end if;
  for v_chk in select x from unnest(array[v_retacc, case when v_tax>0 then v_taxacc end, case when v_mode='cash' then v_racc else v_cacc end]) x where x is not null loop
    if not exists (select 1 from public.gl_accounts a where a.id=v_chk and a.organization_id=p_org and not a.is_group and a.is_active) then
      raise exception 'Account % is invalid for this organization', v_chk using errcode='23514'; end if;
  end loop;

  v_year := extract(year from v_date)::int;
  v_no := public.next_gl_sales_return_no(p_org, v_year);
  perform pg_advisory_xact_lock(hashtextextended('gl_entry_no:'||p_org||':'||v_year,0));
  select coalesce(max(entry_no),0)+1 into v_eno from public.gl_journal_entries where organization_id=p_org and entry_year=v_year;
  insert into public.gl_journal_entries (organization_id,entry_no,entry_year,date,description,branch_id,status,entry_type,notes)
  values (p_org,v_eno,v_year,v_date,'مرتجع مبيعات SR-'||v_year||'-'||lpad(v_no::text,4,'0')||' — فاتورة '||v_inv.invoice_no||'/'||v_inv.invoice_year,v_inv.branch_id,'draft','sales_return',v_notes)
  returning id into v_entry;
  insert into public.gl_journal_lines (entry_id,account_id,debit,credit,branch_id) values (v_entry,v_retacc,v_sub,0,v_inv.branch_id);
  if v_tax>0 then insert into public.gl_journal_lines (entry_id,account_id,debit,credit,branch_id) values (v_entry,v_taxacc,v_tax,0,v_inv.branch_id); end if;
  if v_mode='cash' then insert into public.gl_journal_lines (entry_id,account_id,debit,credit,branch_id) values (v_entry,v_racc,0,v_total,v_inv.branch_id);
  else insert into public.gl_journal_lines (entry_id,account_id,debit,credit,branch_id,party_id) values (v_entry,v_cacc,0,v_total,v_inv.branch_id,v_inv.party_id); end if;
  update public.gl_journal_entries set status='posted' where id=v_entry;

  insert into public.gl_sales_returns (organization_id,branch_id,return_no,return_year,date,original_invoice_id,original_invoice_no,original_invoice_year,party_id,customer_name,
     subtotal,tax_amount,total,items,refund_mode,refund_account_id,notes,entry_id,status)
  values (p_org,v_inv.branch_id,v_no,v_year,v_date,v_invid,v_inv.invoice_no,v_inv.invoice_year,v_inv.party_id,v_inv.customer_name,v_sub,v_tax,v_total,v_out,v_mode,
     case when v_mode='cash' then v_racc else null end,v_notes,v_entry,'posted') returning id into v_ret;

  -- عكس المخزون/التكلفة: كما في الواجهة، فشله لا يلغي المرتجع بل يُعاد كتحذير
  begin
    perform public.apply_sale_return_inventory(p_org, v_ret);
  exception when others then
    v_warn := sqlerrm;
  end;
  insert into public.offline_op_log (organization_id,op_key,kind,ref_id) values (p_org,v_key,'sales_return',v_ret);
  return jsonb_build_object('ok',true,'duplicate',false,'id',v_ret,'return_no',v_no,'return_year',v_year,'entry_id',v_entry,'total',v_total,'warning',v_warn);
end;
$function$;

revoke all on function public.post_purchase_return(bigint,jsonb) from public, anon;
revoke all on function public.post_sales_return(bigint,jsonb) from public, anon;
grant execute on function public.post_purchase_return(bigint,jsonb) to authenticated;
grant execute on function public.post_sales_return(bigint,jsonb) to authenticated;
