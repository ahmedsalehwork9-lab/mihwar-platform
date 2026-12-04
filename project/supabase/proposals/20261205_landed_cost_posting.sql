-- =============================================================
-- مقترح (غير مُطبَّق): ترحيل تكلفة الاستيراد (شحن/جمارك/أخرى) محاسبيًا على فاتورة مشتريات مخزون.
-- • جدول جديد gl_landed_costs (سجل الترحيلات؛ ترحيل واحد فقط لكل فاتورة) + دالتان: lc_allocate (توزيع) و post_landed_cost (الترحيل).
-- • لا يعدّل أي جدول/قيد قائم سوى: تحديث products.price (متوسط التكلفة) + سطر في gl_price_history + قيد يومية جديد.
-- • القيد: مدين حساب مخزون الفاتورة (حصة الكمية المتبقية) + مدين حساب تكلفة المبيعات (حصة الوحدات المباعة) / دائن حسابات التكاليف (خزنة/مورد).
-- • الوحدات المباعة = الكمية المشتراة − الرصيد الحالي للصنف (تقدير: الرصيد الحالي هو المرجع).
-- • الضريبة على الشحن/الجمارك لا تُرحَّل هنا (المبلغ صافٍ)؛ تُسجَّل بفاتورة مشتريات مستقلة للمورد.
-- • لا زر عكس: التصحيح بقيد يدوي (قرار المستخدم).
-- =============================================================
create table if not exists public.gl_landed_costs (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id),
  branch_id bigint,
  purchase_invoice_id bigint not null references public.gl_purchase_invoices(id),
  date date not null,
  total_extra numeric(18,2) not null check (total_extra > 0),
  inventory_part numeric(18,2) not null default 0,
  cogs_part numeric(18,2) not null default 0,
  cogs_account_id bigint,
  entry_id bigint,
  costs jsonb not null,            -- [{label, amount, basis, credit_account_id, party_id}]
  allocations jsonb not null,      -- [{product_id, allocated, to_inventory, to_cogs, old_cost, new_cost}]
  created_by uuid default auth.uid(), created_at timestamptz not null default now()
);
create unique index if not exists glc_one_per_invoice on public.gl_landed_costs (purchase_invoice_id);
create index if not exists glc_org on public.gl_landed_costs (organization_id, date);
alter table public.gl_landed_costs enable row level security;
drop policy if exists glc_select on public.gl_landed_costs;
create policy glc_select on public.gl_landed_costs for select to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()));

-- توزيع مبلغ على أوزان (نفس خوارزمية الواجهة): تقريب لخانتين وفرق التقريب على أول أكبر نصيب.
create or replace function public.lc_allocate(w numeric[], amount numeric)
 returns numeric[] language plpgsql immutable set search_path to 'public','pg_temp'
as $function$
declare n int := coalesce(array_length(w,1),0); s numeric := 0; i int; res_arr numeric[] := '{}'; d numeric; mi int := 1; ww numeric[] := w;
begin
  if n = 0 or amount is null or amount <= 0 then return array_fill(0::numeric, array[greatest(n,1)]); end if;
  for i in 1..n loop ww[i] := greatest(0, coalesce(ww[i],0)); s := s + ww[i]; end loop;
  if s <= 0 then for i in 1..n loop ww[i] := 1; end loop; s := n; end if;
  for i in 1..n loop res_arr[i] := round(amount * ww[i] / s, 2); end loop;
  d := round(amount - (select coalesce(sum(x),0) from unnest(res_arr) x), 2);
  if d <> 0 then
    for i in 2..n loop if res_arr[i] > res_arr[mi] then mi := i; end if; end loop;
    res_arr[mi] := round(res_arr[mi] + d, 2);
  end if;
  return res_arr;
end $function$;

-- p = {invoice_id, date, cogs_account_id?, costs:[{label, amount, basis:'value|qty|equal', credit_account_id, party_id?}]}
create or replace function public.post_landed_cost(p_org bigint, p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_uid uuid := auth.uid(); v_inv_id bigint := nullif(p->>'invoice_id','')::bigint; v_date date := nullif(p->>'date','')::date;
  v_cogs bigint := nullif(p->>'cogs_account_id','')::bigint; v_costs jsonb := coalesce(p->'costs','[]'::jsonb);
  inv record; items jsonb; n int; i int; it jsonb; c jsonb; v_chk bigint;
  val numeric[] := '{}'; qty numeric[] := '{}'; w numeric[]; al numeric[]; alloc numeric[] := '{}';
  v_amt numeric; v_basis text; v_total numeric := 0;
  v_pid bigint; v_q numeric; v_cq numeric; v_cc numeric; v_rem jsonb := '{}'::jsonb; v_q0 jsonb := '{}'::jsonb; v_c0 jsonb := '{}'::jsonb; v_pinv jsonb := '{}'::jsonb;
  keep numeric; inv_part numeric; cogs_part numeric; sum_inv numeric := 0; sum_cogs numeric := 0; v_rows jsonb := '[]'::jsonb;
  k text; v_new numeric; v_year int; v_eno int; v_entry bigint; v_id bigint; v_cur numeric;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  if v_inv_id is null or v_date is null or extract(year from v_date) not between 2000 and 2200 then raise exception 'Invoice and valid date required' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('post_landed_cost:' || p_org || ':' || v_inv_id, 0));
  select * into inv from public.gl_purchase_invoices where id = v_inv_id and organization_id = p_org for update;
  if not found then raise exception 'Purchase invoice not found' using errcode = 'P0002'; end if;
  if inv.status <> 'posted' or inv.purchase_kind <> 'inventory' then raise exception 'Only posted inventory purchase invoices are allowed' using errcode = '23514'; end if;
  if inv.branch_id is not null and not public.can_access_branch(inv.branch_id::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  if exists (select 1 from public.gl_landed_costs where purchase_invoice_id = v_inv_id) then raise exception 'Landed cost already posted for this invoice' using errcode = '23505'; end if;
  if jsonb_typeof(v_costs) <> 'array' or jsonb_array_length(v_costs) = 0 then raise exception 'Costs are required' using errcode = '23514'; end if;
  items := coalesce(inv.items,'[]'::jsonb); n := jsonb_array_length(items);
  if n = 0 then raise exception 'Invoice has no items' using errcode = '23514'; end if;

  for i in 0..n-1 loop
    it := items->i;
    if nullif(it->>'product_id','') is null or coalesce((it->>'qty')::numeric,0) <= 0 then raise exception 'All invoice lines must be linked to stock items with positive quantity' using errcode = '23514'; end if;
    qty[i+1] := (it->>'qty')::numeric;
    val[i+1] := greatest(0, coalesce(nullif(it->>'line_total','')::numeric, (it->>'qty')::numeric * coalesce(nullif(it->>'unit_cost','')::numeric,0)));
    alloc[i+1] := 0;
  end loop;

  for c in select * from jsonb_array_elements(v_costs) loop
    v_amt := nullif(c->>'amount','')::numeric; v_basis := coalesce(c->>'basis','value');
    if v_amt is null or v_amt <= 0 then raise exception 'Cost amount must be positive' using errcode = '23514'; end if;
    if v_basis not in ('value','qty','equal') then raise exception 'Invalid allocation basis' using errcode = '23514'; end if;
    v_chk := nullif(c->>'credit_account_id','')::bigint;
    if v_chk is null or not exists (select 1 from public.gl_accounts a where a.id = v_chk and a.organization_id = p_org and not a.is_group and a.is_active) then raise exception 'Invalid credit account' using errcode = '23514'; end if;
    if nullif(c->>'party_id','') is not null and not exists (select 1 from public.gl_parties gp where gp.id = (c->>'party_id')::bigint and gp.organization_id = p_org) then raise exception 'Party does not belong to this organization' using errcode = '23514'; end if;
    w := case v_basis when 'value' then val when 'qty' then qty else array_fill(1::numeric, array[n]) end;
    al := public.lc_allocate(w, v_amt);
    for i in 1..n loop alloc[i] := round(alloc[i] + al[i], 2); end loop;
    v_total := round(v_total + v_amt, 2);
  end loop;

  for i in 0..n-1 loop
    it := items->i; v_pid := (it->>'product_id')::bigint; v_q := qty[i+1]; k := v_pid::text;
    if not (v_rem ? k) then
      select quantity, price into v_cq, v_cc from public.products where id = v_pid and organization_id = p_org for update;
      if not found then raise exception 'Product % does not belong to this organization', v_pid using errcode = '23514'; end if;
      v_rem := v_rem || jsonb_build_object(k, greatest(coalesce(v_cq,0),0)); v_q0 := v_q0 || jsonb_build_object(k, greatest(coalesce(v_cq,0),0)); v_c0 := v_c0 || jsonb_build_object(k, coalesce(v_cc,0));
    end if;
    keep := least((v_rem->>k)::numeric, v_q);
    v_rem := v_rem || jsonb_build_object(k, (v_rem->>k)::numeric - keep);
    inv_part := round(alloc[i+1] * keep / v_q, 2); cogs_part := round(alloc[i+1] - inv_part, 2);
    sum_inv := round(sum_inv + inv_part, 2); sum_cogs := round(sum_cogs + cogs_part, 2);
    v_cur := coalesce((v_pinv->>k)::numeric, 0);
    v_pinv := v_pinv || jsonb_build_object(k, round(v_cur + inv_part, 2));
    v_rows := v_rows || jsonb_build_array(jsonb_build_object('product_id', v_pid, 'allocated', alloc[i+1], 'to_inventory', inv_part, 'to_cogs', cogs_part));
  end loop;
  if abs(sum_inv + sum_cogs - v_total) > 0.005 then raise exception 'Allocation mismatch' using errcode = '23514'; end if;
  if sum_cogs > 0 and (v_cogs is null or not exists (select 1 from public.gl_accounts a where a.id = v_cogs and a.organization_id = p_org and not a.is_group and a.is_active)) then
    raise exception 'Cost of goods sold account is required for the sold portion' using errcode = '23514'; end if;
  if sum_inv > 0 and not exists (select 1 from public.gl_accounts a where a.id = inv.debit_account_id and a.organization_id = p_org and not a.is_group and a.is_active) then
    raise exception 'Inventory account of the invoice is invalid' using errcode = '23514'; end if;

  v_year := extract(year from v_date)::integer;
  perform pg_advisory_xact_lock(hashtextextended('gl_entry_no:' || p_org || ':' || v_year, 0));
  select coalesce(max(entry_no),0)+1 into v_eno from public.gl_journal_entries where organization_id = p_org and entry_year = v_year;
  insert into public.gl_journal_entries (organization_id, entry_no, entry_year, date, description, branch_id, status, entry_type, notes)
  values (p_org, v_eno, v_year, v_date, 'تكلفة استيراد — فاتورة مشتريات ' || inv.invoice_year || '-' || inv.invoice_no, inv.branch_id, 'draft', 'landed_cost', null)
  returning id into v_entry;
  if sum_inv > 0 then insert into public.gl_journal_lines (entry_id, account_id, debit, credit, branch_id) values (v_entry, inv.debit_account_id, sum_inv, 0, inv.branch_id); end if;
  if sum_cogs > 0 then insert into public.gl_journal_lines (entry_id, account_id, debit, credit, branch_id) values (v_entry, v_cogs, sum_cogs, 0, inv.branch_id); end if;
  for c in select * from jsonb_array_elements(v_costs) loop
    insert into public.gl_journal_lines (entry_id, account_id, debit, credit, branch_id, party_id, note)
    values (v_entry, (c->>'credit_account_id')::bigint, 0, (c->>'amount')::numeric, inv.branch_id, nullif(c->>'party_id','')::bigint, nullif(btrim(coalesce(c->>'label','')),''));
  end loop;
  update public.gl_journal_entries set status = 'posted' where id = v_entry;

  for k in select jsonb_object_keys(v_pinv) loop
    v_cq := (v_q0->>k)::numeric; v_cc := (v_c0->>k)::numeric; v_cur := (v_pinv->>k)::numeric;
    if v_cq > 0 and v_cur > 0 then
      v_new := round((v_cq * v_cc + v_cur) / v_cq, 2);
      update public.products set price = v_new where id = k::bigint and organization_id = p_org;
      insert into public.gl_price_history (organization_id, product_id, old_cost, new_cost, source, changed_by) values (p_org, k::bigint, v_cc, v_new, 'landed_cost', v_uid);
      v_rows := (select coalesce(jsonb_agg(case when (r->>'product_id') = k then r || jsonb_build_object('old_cost', v_cc, 'new_cost', v_new) else r end), '[]'::jsonb) from jsonb_array_elements(v_rows) r);
    end if;
  end loop;

  insert into public.gl_landed_costs (organization_id, branch_id, purchase_invoice_id, date, total_extra, inventory_part, cogs_part, cogs_account_id, entry_id, costs, allocations)
  values (p_org, inv.branch_id, v_inv_id, v_date, v_total, sum_inv, sum_cogs, v_cogs, v_entry, v_costs, v_rows) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'entry_id', v_entry, 'total', v_total, 'inventory_part', sum_inv, 'cogs_part', sum_cogs);
end $function$;

revoke all on function public.lc_allocate(numeric[], numeric) from public, anon;
revoke all on function public.post_landed_cost(bigint, jsonb) from public, anon;
grant execute on function public.lc_allocate(numeric[], numeric) to authenticated;
grant execute on function public.post_landed_cost(bigint, jsonb) to authenticated;
