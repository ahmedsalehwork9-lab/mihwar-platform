-- =====================================================================
-- قيد واحد لكل وردية نقطة بيع (بدل قيد لكل فاتورة) — يُحدَّث مع كل فاتورة.
--  • عمود جديد gl_pos_shifts.sales_entry_id → القيد المجمّع للوردية (FK بلا CASCADE: لا يمكن حذف القيد عرضيًا).
--  • post_pos_invoice (نفس التوقيع): إن وُجدت وردية → أول فاتورة تُنشئ قيد الوردية، والباقي يُضيف إلى سطوره
--    (سطر لكل حساب/طرف: نقد، شبكة، ذمة كل عميل، إيراد، ضريبة، تكلفة، مخزون). القيد يبقى متوازنًا بعد كل فاتورة.
--  • فاتورة بلا وردية: قيد مستقل كما كان. لا يُعدَّل أي قيد تاريخي ولا أي فاتورة قديمة.
--  • gl_sales_invoices.entry_id للفواتير الجديدة = قيد الوردية.
--  • الرجوع: 20261130_pos_shift_entry_rollback.sql (يعيد الدالة السابقة؛ العمود يبقى بلا أثر).
-- افتراض يحتاج اختبارًا على قاعدتك قبل الاعتماد: أن تعديل سطور قيد (draft ثم posted) داخل نفس المعاملة غير ممنوع بمشغّل.
-- =====================================================================
begin;

alter table public.gl_pos_shifts add column if not exists sales_entry_id bigint references public.gl_journal_entries(id);

create or replace function public._pos_add_line(p_entry bigint, p_acc bigint, p_party bigint, p_branch bigint, p_debit numeric, p_credit numeric)
 returns void language plpgsql set search_path to 'public','pg_temp'
as $f$
begin
  update public.gl_journal_lines set debit = debit + p_debit, credit = credit + p_credit
   where entry_id = p_entry and account_id = p_acc and party_id is not distinct from p_party and branch_id is not distinct from p_branch;
  if not found then
    insert into public.gl_journal_lines (entry_id, account_id, debit, credit, branch_id, party_id) values (p_entry, p_acc, p_debit, p_credit, p_branch, p_party);
  end if;
end;
$f$;
revoke all on function public._pos_add_line(bigint,bigint,bigint,bigint,numeric,numeric) from public, anon, authenticated;

create or replace function public.post_pos_invoice(p_org bigint, p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_key uuid := nullif(p->>'idempotency_key','')::uuid;
  v_branch bigint := nullif(p->>'branch_id','')::bigint;
  v_date date := (p->>'date')::date;
  v_party bigint := nullif(p->>'party_id','')::bigint;
  v_rate numeric := coalesce(nullif(p->>'tax_rate','')::numeric, 0);
  v_rev bigint := nullif(p->>'revenue_account_id','')::bigint;
  v_taxacc bigint := nullif(p->>'tax_account_id','')::bigint;
  v_shift bigint := nullif(p->>'shift_id','')::bigint;
  v_expected numeric := nullif(p->>'expected_total','')::numeric;
  v_cust text := nullif(trim(p->>'customer_name'),'');
  v_notes text := nullif(trim(p->>'notes'),'');
  v_offline boolean := coalesce(nullif(p->>'offline','')::boolean, false);
  v_neg text[] := '{}';
  v_year integer; r record; it jsonb;
  v_items jsonb := '[]'::jsonb;
  v_gross numeric := 0; v_sub numeric; v_tax numeric; v_total numeric;
  v_tsum numeric := 0; v_paid numeric := 0; v_ntend integer := 0;
  v_inv_no integer; v_entry_no integer; v_entry bigint; v_inv bigint;
  v_existing record; v_wh bigint; v_invacc bigint; v_cogsacc bigint; v_cogs numeric := 0;
  v_pid bigint; v_qty numeric; v_up numeric; v_lt numeric; v_cost numeric; pr record; v_mid bigint;
  v_moves bigint[] := '{}'; v_sentry bigint; v_shift_row record; v_ptype text; v_first_treas bigint; v_pcredit_acc bigint; v_kind text;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then
    raise exception 'Organization access denied' using errcode = '42501'; end if;
  if v_key is null then raise exception 'idempotency_key is required' using errcode = '22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('post_pos_invoice:' || p_org || ':' || v_key, 0));
  select id, invoice_no, invoice_year, entry_id into v_existing
    from public.gl_sales_invoices where organization_id = p_org and idempotency_key = v_key;
  if found then
    return jsonb_build_object('ok', true, 'duplicate', true, 'id', v_existing.id,
      'invoice_no', v_existing.invoice_no, 'invoice_year', v_existing.invoice_year, 'entry_id', v_existing.entry_id);
  end if;

  if v_date is null or extract(year from v_date) not between 2000 and 2200 then
    raise exception 'Invalid invoice date' using errcode = '22007'; end if;
  v_year := extract(year from v_date)::integer;
  if v_rate < 0 or v_rate > 100 then raise exception 'Invalid tax rate' using errcode = '23514'; end if;
  if v_branch is null or not exists (select 1 from public.shops s where s.id = v_branch and s.organization_id = p_org) then
    raise exception 'Branch does not belong to this organization' using errcode = '23514'; end if;
  if not public.can_access_branch(v_branch::integer) then
    raise exception 'Branch access denied' using errcode = '42501'; end if;
  if v_party is not null and not exists (
       select 1 from public.gl_parties gp where gp.id = v_party and gp.organization_id = p_org and gp.is_active) then
    raise exception 'Customer does not belong to this organization' using errcode = '23514'; end if;
  if v_shift is not null and not exists (
       select 1 from public.gl_pos_shifts s where s.id = v_shift and s.organization_id = p_org) then
    raise exception 'Shift does not belong to this organization' using errcode = '23514'; end if;

  select w.id into v_wh from public.warehouses w
   where w.organization_id = p_org and w.branch_id = v_branch and w.is_active
   order by w.is_default desc, w.id limit 1;
  if v_wh is null then raise exception 'No active warehouse for this branch' using errcode = '23514'; end if;
  select w.inventory_account_id into v_invacc from public.warehouses w where w.id = v_wh;
  v_invacc  := coalesce(v_invacc, public.resolve_account(p_org, v_branch, 'inventory'));
  v_cogsacc := public.resolve_account(p_org, v_branch, 'cogs');

  -- حساب الإيراد/الضريبة: الربط المُعدّ أولًا، وإلا حساب العميل المُرسَل بشرط أنه تابع للمؤسسة وغير مجموعة
  v_rev := coalesce(public.resolve_account(p_org, v_branch, 'revenue'), v_rev);
  if v_rev is null or not exists (select 1 from public.gl_accounts a where a.id = v_rev and a.organization_id = p_org and not coalesce(a.is_group,false)) then
    raise exception 'Sales revenue account mapping is missing' using errcode = '23514'; end if;
  v_taxacc := coalesce(public.resolve_account(p_org, v_branch, 'output_vat'), v_taxacc);

  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'Invoice has no items' using errcode = '23514'; end if;

  -- ترتيب ثابت للأصناف لتفادي deadlock بين عمليتين
  for it in select x from jsonb_array_elements(p->'items') x
            order by coalesce(nullif(x->>'product_id','')::bigint, 0) loop
    v_pid := nullif(it->>'product_id','')::bigint;
    v_qty := coalesce(nullif(it->>'qty','')::numeric, 0);
    v_up  := coalesce(nullif(it->>'unit_price','')::numeric, 0);
    v_lt  := round(v_qty * v_up, 2);
    if v_pid is null then
      -- سطر بلا صنف: خصم فاتورة (سالب) فقط
      if v_up >= 0 then raise exception 'Invalid non-product line' using errcode = '23514'; end if;
      v_gross := v_gross + v_qty * v_up;
      v_items := v_items || jsonb_build_object('description', coalesce(it->>'description',''), 'qty', v_qty, 'unit_price', v_up, 'line_total', v_lt);
      continue;
    end if;
    if v_qty <= 0 or v_qty <> round(v_qty, 0) then raise exception 'Invalid quantity (must be a positive whole number)' using errcode = '23514'; end if;
    if v_up < 0 then raise exception 'Invalid unit price' using errcode = '23514'; end if;
    select pp.id, pp.product_code, pp.product_name, pp.quantity, pp.price into pr
      from public.products pp where pp.id = v_pid and pp.shop_id = v_branch for update;
    if not found then raise exception 'Product % is not available in this branch', v_pid using errcode = '23514'; end if;
    if coalesce(pr.quantity, 0) < v_qty then
      if not v_offline then
        raise exception 'Insufficient stock for % (available %, requested %)', pr.product_name, coalesce(pr.quantity,0), v_qty using errcode = '23514'; end if;
      v_neg := v_neg || pr.product_name;
    end if;
    v_cost := coalesce(pr.price, 0);
    v_gross := v_gross + v_qty * v_up;
    v_cogs := v_cogs + round(v_qty * v_cost, 2);
    v_items := v_items || jsonb_build_object('product_id', pr.id, 'description', coalesce(it->>'description', pr.product_name),
      'qty', v_qty, 'unit_price', v_up, 'line_total', v_lt, 'unit_cost', v_cost);
    update public.products set quantity = quantity - v_qty where id = pr.id;
    insert into public.gl_stock_moves (organization_id, branch_id, warehouse_id, product_id, move_type, qty, unit_cost, ref_type, ref_id, notes, created_by)
    values (p_org, v_branch, v_wh, pr.id, 'sale_out', -v_qty, v_cost, 'gl_sales_invoices', null, null, v_uid)
    returning id into v_mid;
    v_moves := v_moves || v_mid;
  end loop;

  v_gross := round(v_gross, 2); v_cogs := round(v_cogs, 2);
  v_sub := v_gross; v_tax := round(v_gross * v_rate / 100, 2); v_total := round(v_sub + v_tax, 2);
  if v_total <= 0 then raise exception 'Invoice total must be positive' using errcode = '23514'; end if;
  if v_expected is not null and abs(v_expected - v_total) > 0.01 then
    raise exception 'Totals mismatch (client %, server %)', v_expected, v_total using errcode = '23514'; end if;
  if v_tax > 0 and (v_taxacc is null or not exists (select 1 from public.gl_accounts a where a.id = v_taxacc and a.organization_id = p_org and not coalesce(a.is_group,false))) then
    raise exception 'Output VAT account mapping is missing' using errcode = '23514'; end if;
  if v_cogs > 0 then
    if v_invacc is null then raise exception 'Inventory account mapping is missing (set the warehouse inventory account)' using errcode = '23514'; end if;
    if v_cogsacc is null then raise exception 'Cost of goods sold account mapping is missing' using errcode = '23514'; end if;
  end if;

  if jsonb_typeof(p->'tenders') <> 'array' or jsonb_array_length(p->'tenders') = 0 then
    raise exception 'At least one payment line is required' using errcode = '23514'; end if;
  for r in select x->>'method' as method, (x->>'account_id')::bigint as account_id, round((x->>'amount')::numeric, 2) as amount
           from jsonb_array_elements(p->'tenders') x loop
    if r.amount is null or r.amount <= 0 then raise exception 'Invalid payment amount' using errcode = '23514'; end if;
    if r.method not in ('cash','card','bank_transfer','pos','credit') then raise exception 'Invalid payment method' using errcode = '23514'; end if;
    v_ntend := v_ntend + 1; v_tsum := v_tsum + r.amount;
    if r.method = 'credit' then
      if v_party is null then raise exception 'A customer is required for credit sales' using errcode = '23514'; end if;
      select coalesce(gp.account_id, (select pp.account_id from public.gl_parties pp where pp.id = gp.parent_id))
        into v_pcredit_acc from public.gl_parties gp where gp.id = v_party;
      if v_pcredit_acc is null or r.account_id is distinct from v_pcredit_acc then
        raise exception 'Credit payment must use the customer receivable account' using errcode = '23514'; end if;
    else
      v_paid := v_paid + r.amount;
      v_kind := case r.method when 'cash' then 'cash' when 'card' then 'pos' when 'pos' then 'pos' else 'bank' end;
      -- الشبكة قد تُحصَّل في خزنة بنك أو شبكة: نقبل أي خزنة نشطة للفرع غير نقدية، والنقد لخزنة نقدية
      if not exists (select 1 from public.gl_treasuries t where t.organization_id = p_org and t.is_active
             and t.account_id = r.account_id and (t.branch_id is null or t.branch_id = v_branch)
             and (case when v_kind = 'cash' then t.kind = 'cash' else t.kind <> 'cash' end)) then
        raise exception 'Payment account does not match payment method % for this branch', r.method using errcode = '23514'; end if;
      if v_first_treas is null then v_first_treas := r.account_id; end if;
    end if;
  end loop;
  if abs(v_tsum - v_total) > 0.05 then
    raise exception 'Payments total % does not equal invoice total %', v_tsum, v_total using errcode = '23514'; end if;
  v_ptype := case when v_ntend > 1 then 'split'
                  else (select case x->>'method' when 'card' then 'card' when 'credit' then 'credit' else x->>'method' end
                          from jsonb_array_elements(p->'tenders') x limit 1) end;

  perform pg_advisory_xact_lock(hashtextextended('sales_invoice_no:' || p_org || ':' || v_year, 0));
  select coalesce(max(invoice_no), 0) + 1 into v_inv_no from public.gl_sales_invoices
   where organization_id = p_org and invoice_year = v_year;
  perform pg_advisory_xact_lock(hashtextextended('gl_entry_no:' || p_org || ':' || v_year, 0));
  select coalesce(max(entry_no), 0) + 1 into v_entry_no from public.gl_journal_entries
   where organization_id = p_org and entry_year = v_year;

  if v_shift is not null then
    select id, sales_entry_id into v_shift_row from public.gl_pos_shifts where id = v_shift for update;
    v_sentry := v_shift_row.sales_entry_id;
  end if;

  if v_sentry is null then
    insert into public.gl_journal_entries (organization_id, entry_no, entry_year, date, description, branch_id, status, entry_type, notes)
    values (p_org, v_entry_no, v_year, v_date,
            case when v_shift is not null then 'مبيعات وردية نقطة البيع #' || v_shift else 'فاتورة مبيعات — ' || coalesce(v_cust, 'عميل نقدي') end,
            v_branch, 'draft', 'sales', v_notes)
    returning id into v_entry;
    if v_shift is not null then update public.gl_pos_shifts set sales_entry_id = v_entry where id = v_shift; end if;
  else
    v_entry := v_sentry;
    update public.gl_journal_entries set status = 'draft' where id = v_entry;   -- يُعاد ترحيله بعد إضافة السطور
  end if;

  for r in select x->>'method' as method, (x->>'account_id')::bigint as account_id, round((x->>'amount')::numeric, 2) as amount
           from jsonb_array_elements(p->'tenders') x loop
    perform public._pos_add_line(v_entry, r.account_id, case when r.method = 'credit' then v_party end, v_branch, r.amount, 0);
  end loop;
  perform public._pos_add_line(v_entry, v_rev, null, v_branch, 0, v_sub);
  if v_tax > 0 then perform public._pos_add_line(v_entry, v_taxacc, null, v_branch, 0, v_tax); end if;
  if v_cogs > 0 then
    perform public._pos_add_line(v_entry, v_cogsacc, null, v_branch, v_cogs, 0);
    perform public._pos_add_line(v_entry, v_invacc, null, v_branch, 0, v_cogs);
  end if;
  update public.gl_journal_entries set status = 'posted' where id = v_entry;

  insert into public.gl_sales_invoices (organization_id, branch_id, invoice_no, invoice_year, date, party_id, customer_name,
    payment_type, treasury_account_id, paid_amount, subtotal, tax_rate, tax_amount, tax_inclusive, total, items, notes,
    entry_id, status, source, warehouse_id, shift_id, idempotency_key)
  values (p_org, v_branch, v_inv_no, v_year, v_date, v_party, v_cust, v_ptype, v_first_treas, v_paid, v_sub, v_rate, v_tax,
    false, v_total, v_items, v_notes, v_entry, 'posted', 'pos', v_wh, v_shift, v_key)
  returning id into v_inv;

  insert into public.gl_sales_payments (organization_id, invoice_id, method, treasury_account_id, customer_account_id, party_id, amount)
  select p_org, v_inv, x->>'method',
         case when x->>'method' = 'credit' then null else (x->>'account_id')::bigint end,
         case when x->>'method' = 'credit' then (x->>'account_id')::bigint end,
         case when x->>'method' = 'credit' then v_party end,
         round((x->>'amount')::numeric, 2)
  from jsonb_array_elements(p->'tenders') x;

  update public.gl_stock_moves set ref_id = v_inv where id = any (v_moves);

  return jsonb_build_object('ok', true, 'duplicate', false, 'id', v_inv, 'invoice_no', v_inv_no, 'invoice_year', v_year,
    'entry_id', v_entry, 'subtotal', v_sub, 'tax', v_tax, 'total', v_total, 'cogs', v_cogs, 'negative_stock', to_jsonb(v_neg));
end;
$function$;

revoke all on function public.post_pos_invoice(bigint, jsonb) from public, anon;
grant execute on function public.post_pos_invoice(bigint, jsonb) to authenticated, service_role;

commit;
