-- سند إدخال مخزون (مقابل سند الإخراج): يضيف الكمية لمخزون الفرع ويسجّل حركة مخزنية ويحدّث متوسط التكلفة بنفس معادلة فاتورة المشتريات،
-- ويولّد قيدًا آليًا (مدين: حساب مخزون المستودع، دائن: الحساب الذي يختاره المستخدم). مقترح، لا يُنفَّذ إلا بموافقة صريحة: «نفذ SQL سند الإدخال».
-- يضيف جدولين ودالتين فقط، ولا يعدّل أي جدول موجود؛ الكتابة على products/gl_stock_moves/gl_price_history/gl_journal_* تتم من داخل الدالتين فقط.
-- التراجع: 20261228_stock_ins_rollback.sql.
create table if not exists public.gl_stock_ins (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id),
  branch_id bigint not null references public.shops(id),
  warehouse_id bigint references public.warehouses(id),
  in_no integer not null,
  in_year integer not null,
  date date not null default current_date,
  reason text not null,
  source text,
  credit_account_id bigint not null references public.gl_accounts(id),
  notes text,
  status text not null default 'posted',
  total_cost numeric(14,2) not null default 0,
  entry_id bigint references public.gl_journal_entries(id),
  cancel_entry_id bigint references public.gl_journal_entries(id),
  idempotency_key text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  cancelled_by uuid,
  cancelled_at timestamptz,
  cancel_reason text,
  constraint gl_stock_ins_status_check check (status in ('posted', 'cancelled')),
  constraint gl_stock_ins_reason_check check (reason in ('returned', 'found', 'gift', 'other')),
  constraint gl_stock_ins_no_uniq unique (organization_id, in_year, in_no)
);
create unique index if not exists gl_stock_ins_idem_uniq on public.gl_stock_ins (organization_id, idempotency_key) where idempotency_key is not null;
create index if not exists gl_stock_ins_org_date_idx on public.gl_stock_ins (organization_id, date desc);

create table if not exists public.gl_stock_in_items (
  id bigint generated always as identity primary key,
  stock_in_id bigint not null references public.gl_stock_ins(id) on delete cascade,
  product_id bigint not null references public.products(id),
  product_code text,
  product_name text,
  qty integer not null check (qty > 0),
  unit_cost numeric(14,4) not null default 0 check (unit_cost >= 0),
  old_cost numeric(14,4),
  new_cost numeric(14,4)
);
create index if not exists gl_stock_in_items_in_idx on public.gl_stock_in_items (stock_in_id);

alter table public.gl_stock_ins enable row level security;
alter table public.gl_stock_in_items enable row level security;
drop policy if exists gl_stock_ins_sel on public.gl_stock_ins;
create policy gl_stock_ins_sel on public.gl_stock_ins for select to authenticated
  using (organization_id in (select public.my_organizations()));
drop policy if exists branch_scope on public.gl_stock_ins;
create policy branch_scope on public.gl_stock_ins as restrictive for select to authenticated
  using ((select public.my_branch_scope()) is null or branch_id = any (((select public.my_branch_scope()))::bigint[]));
drop policy if exists gl_stock_in_items_sel on public.gl_stock_in_items;
create policy gl_stock_in_items_sel on public.gl_stock_in_items for select to authenticated
  using (exists (select 1 from public.gl_stock_ins g where g.id = stock_in_id));
revoke all on public.gl_stock_ins from anon, authenticated;
revoke all on public.gl_stock_in_items from anon, authenticated;
grant select on public.gl_stock_ins to authenticated;
grant select on public.gl_stock_in_items to authenticated;

-- إنشاء سند: p = {branch_id, date, reason, source, credit_account_id, notes, idempotency_key, items:[{product_id, qty (عدد صحيح), unit_cost (اختياري؛ الافتراضي تكلفة الصنف الحالية)}]}
create or replace function public.gl_stock_in_create(p_org bigint, p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid(); v_branch bigint := nullif(p ->> 'branch_id', '')::bigint; v_date date := coalesce(nullif(p ->> 'date', '')::date, current_date);
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), ''); v_cr bigint := nullif(p ->> 'credit_account_id', '')::bigint;
  v_key text := nullif(btrim(coalesce(p ->> 'idempotency_key', '')), ''); v_id bigint; v_no integer; v_year integer;
  v_wh bigint; v_inv bigint; it jsonb; pr record; v_qty numeric; v_unit numeric; v_nq integer; v_nc numeric; v_total numeric := 0;
  v_entry bigint; v_eno integer; v_ey integer;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  if not (public.is_admin() or public.has_perm('inventory', 'create')) then
    raise exception 'no permission to receive stock — لا تملك صلاحية إدخال البضاعة' using errcode = '42501'; end if;
  if v_branch is null or not exists (select 1 from public.shops s where s.id = v_branch and s.organization_id = p_org) then
    raise exception 'branch required — الفرع مطلوب' using errcode = '23514'; end if;
  if not public.can_access_branch(v_branch::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  if v_reason is null or v_reason not in ('returned', 'found', 'gift', 'other') then raise exception 'reason required — سبب الإدخال مطلوب' using errcode = '23514'; end if;
  if jsonb_typeof(p -> 'items') is distinct from 'array' or jsonb_array_length(p -> 'items') = 0 then raise exception 'No items — لا توجد أصناف' using errcode = '23514'; end if;
  if jsonb_array_length(p -> 'items') > 500 then raise exception 'too many lines — عدد الأسطر كبير' using errcode = '23514'; end if;
  if not exists (select 1 from public.gl_accounts a where a.id = v_cr and a.organization_id = p_org and not a.is_group and coalesce(a.is_active, true)) then
    raise exception 'invalid credit account — الحساب الدائن غير صالح' using errcode = '23514'; end if;
  perform pg_advisory_xact_lock(hashtextextended('sti:' || p_org || ':' || coalesce(v_key, gen_random_uuid()::text), 0));
  if v_key is not null then
    select id into v_id from public.gl_stock_ins where organization_id = p_org and idempotency_key = v_key;
    if found then return jsonb_build_object('ok', true, 'duplicate', true, 'id', v_id); end if;
  end if;
  select w.id, coalesce(w.inventory_account_id, public.resolve_account(p_org, v_branch, 'inventory')) into v_wh, v_inv
    from public.warehouses w where w.organization_id = p_org and w.branch_id = v_branch and w.is_active order by w.is_default desc, w.id limit 1;
  if v_wh is null then raise exception 'No active warehouse for the branch — لا يوجد مستودع نشط للفرع' using errcode = '23514'; end if;
  if v_inv is null then raise exception 'Inventory account mapping is missing — حساب المخزون غير مربوط' using errcode = '23514'; end if;
  if v_cr = v_inv then raise exception 'credit account cannot be the inventory account — لا يصح الإدانة على حساب المخزون نفسه' using errcode = '23514'; end if;

  v_year := extract(year from v_date)::integer;
  perform pg_advisory_xact_lock(hashtextextended('sti_no:' || p_org || ':' || v_year, 0));
  select coalesce(max(in_no), 0) + 1 into v_no from public.gl_stock_ins where organization_id = p_org and in_year = v_year;
  insert into public.gl_stock_ins (organization_id, branch_id, warehouse_id, in_no, in_year, date, reason, source, credit_account_id, notes, idempotency_key)
    values (p_org, v_branch, v_wh, v_no, v_year, v_date, v_reason, nullif(btrim(coalesce(p ->> 'source', '')), ''), v_cr, nullif(btrim(coalesce(p ->> 'notes', '')), ''), v_key)
    returning id into v_id;
  for it in select x from jsonb_array_elements(p -> 'items') x loop
    v_qty := nullif(it ->> 'qty', '')::numeric;
    if v_qty is null or v_qty <= 0 or v_qty <> trunc(v_qty) then raise exception 'Invalid quantity (whole number > 0) — كمية غير صالحة (عدد صحيح أكبر من صفر)' using errcode = '23514'; end if;
    select pp.id, pp.product_code, pp.product_name, coalesce(pp.quantity, 0) as quantity, coalesce(pp.price, 0) as price into pr from public.products pp
      where pp.id = nullif(it ->> 'product_id', '')::bigint and pp.shop_id = v_branch for update;
    if not found then raise exception 'Product not available in the branch — الصنف غير متاح في الفرع' using errcode = '23514'; end if;
    v_unit := coalesce(nullif(it ->> 'unit_cost', '')::numeric, pr.price);
    if v_unit < 0 then raise exception 'Invalid unit cost — تكلفة غير صالحة' using errcode = '23514'; end if;
    v_unit := round(v_unit, 4);
    v_nq := pr.quantity + v_qty::integer;
    -- متوسط مرجّح كما في post_purchase_invoice؛ وإن كان الرصيد الحالي صفرًا أو سالبًا تصبح التكلفة الجديدة تكلفة الوحدة الداخلة
    v_nc := case when pr.quantity > 0 then round((pr.quantity * pr.price + v_qty * v_unit) / v_nq, 2) else round(v_unit, 2) end;
    update public.products set quantity = v_nq, price = v_nc where id = pr.id;
    if v_nc is distinct from pr.price then
      insert into public.gl_price_history (organization_id, product_id, old_cost, new_cost, source, changed_by) values (p_org, pr.id, pr.price, v_nc, 'stock_in', v_uid);
    end if;
    insert into public.gl_stock_in_items (stock_in_id, product_id, product_code, product_name, qty, unit_cost, old_cost, new_cost)
      values (v_id, pr.id, pr.product_code, pr.product_name, v_qty::integer, v_unit, pr.price, v_nc);
    insert into public.gl_stock_moves (organization_id, branch_id, warehouse_id, product_id, move_type, qty, unit_cost, ref_type, ref_id, notes, created_by)
      values (p_org, v_branch, v_wh, pr.id, 'stock_in', v_qty::integer, v_unit, 'gl_stock_ins', v_id, null, v_uid);
    v_total := v_total + round(v_qty * v_unit, 2);
  end loop;
  v_total := round(v_total, 2);
  if v_total > 0 then
    v_ey := extract(year from v_date)::integer;
    perform pg_advisory_xact_lock(hashtextextended('gl_entry_no:' || p_org || ':' || v_ey, 0));
    select coalesce(max(entry_no), 0) + 1 into v_eno from public.gl_journal_entries where organization_id = p_org and entry_year = v_ey;
    insert into public.gl_journal_entries (organization_id, entry_no, entry_year, date, description, branch_id, status, entry_type, notes)
      values (p_org, v_eno, v_ey, v_date, 'سند إدخال بضاعة رقم ' || v_no || '/' || v_year, v_branch, 'draft', 'stock_in', nullif(btrim(coalesce(p ->> 'notes', '')), ''))
      returning id into v_entry;
    insert into public.gl_journal_lines (entry_id, account_id, debit, credit, branch_id) values (v_entry, v_inv, v_total, 0, v_branch);
    insert into public.gl_journal_lines (entry_id, account_id, debit, credit, branch_id) values (v_entry, v_cr, 0, v_total, v_branch);
    update public.gl_journal_entries set status = 'posted' where id = v_entry;
  end if;
  update public.gl_stock_ins set total_cost = v_total, entry_id = v_entry where id = v_id;
  perform public.gl__audit(p_org, v_entry, 'stock_in_create', null, jsonb_build_object('stock_in_id', v_id, 'no', v_no, 'year', v_year, 'total', v_total), null);
  return jsonb_build_object('ok', true, 'duplicate', false, 'id', v_id, 'in_no', v_no, 'in_year', v_year, 'total_cost', v_total, 'entry_id', v_entry);
end $$;

-- إلغاء سند (لا حذف): تُخصم الكميات من المخزون ويُسجَّل قيد عكسي بتاريخ اليوم، ويبقى السند ظاهرًا بحالة «ملغي».
-- يُرفض الإلغاء إن لم يعد الرصيد كافيًا (بيع جزء منها). متوسط التكلفة لا يُعاد لما قبل الإدخال (يتغير بحركات لاحقة)، وتُسجَّل حركة الخصم بتكلفة السند.
create or replace function public.gl_stock_in_cancel(p_org bigint, p_id bigint, p_reason text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid(); g record; it record; l record; pr record; v_entry bigint; v_eno integer; v_ey integer;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  if not (public.is_admin() or public.has_perm('inventory', 'delete')) then
    raise exception 'no permission to cancel — لا تملك صلاحية الإلغاء' using errcode = '42501'; end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'reason required — سبب الإلغاء مطلوب' using errcode = '23514'; end if;
  perform pg_advisory_xact_lock(hashtextextended('sti_cancel:' || p_org || ':' || p_id, 0));
  select * into g from public.gl_stock_ins where id = p_id and organization_id = p_org for update;
  if not found then raise exception 'Voucher not found — السند غير موجود' using errcode = '23514'; end if;
  if g.status = 'cancelled' then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  if not public.can_access_branch(g.branch_id::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  for it in select * from public.gl_stock_in_items where stock_in_id = p_id order by id loop
    select pp.id, pp.product_name, coalesce(pp.quantity, 0) as quantity into pr from public.products pp where pp.id = it.product_id for update;
    if not found or pr.quantity < it.qty then
      raise exception 'Insufficient stock to cancel for % (available %, needed %) — الرصيد لا يكفي للإلغاء', coalesce(pr.product_name, it.product_name), coalesce(pr.quantity, 0), it.qty using errcode = '23514'; end if;
    update public.products set quantity = quantity - it.qty where id = it.product_id;
    insert into public.gl_stock_moves (organization_id, branch_id, warehouse_id, product_id, move_type, qty, unit_cost, ref_type, ref_id, notes, created_by)
      values (p_org, g.branch_id, g.warehouse_id, it.product_id, 'stock_in_cancel_out', -it.qty, it.unit_cost, 'gl_stock_ins', p_id, null, v_uid);
  end loop;
  if g.entry_id is not null then
    v_ey := extract(year from current_date)::integer;
    perform pg_advisory_xact_lock(hashtextextended('gl_entry_no:' || p_org || ':' || v_ey, 0));
    select coalesce(max(entry_no), 0) + 1 into v_eno from public.gl_journal_entries where organization_id = p_org and entry_year = v_ey;
    insert into public.gl_journal_entries (organization_id, entry_no, entry_year, date, description, branch_id, status, entry_type, notes)
      values (p_org, v_eno, v_ey, current_date, 'إلغاء سند إدخال بضاعة رقم ' || g.in_no || '/' || g.in_year, g.branch_id, 'draft', 'reversal', btrim(p_reason))
      returning id into v_entry;
    for l in select account_id, debit, credit, branch_id from public.gl_journal_lines where entry_id = g.entry_id loop
      insert into public.gl_journal_lines (entry_id, account_id, debit, credit, branch_id) values (v_entry, l.account_id, l.credit, l.debit, l.branch_id);
    end loop;
    update public.gl_journal_entries set status = 'posted' where id = v_entry;
  end if;
  update public.gl_stock_ins set status = 'cancelled', cancelled_by = v_uid, cancelled_at = now(), cancel_reason = btrim(p_reason), cancel_entry_id = v_entry where id = p_id;
  perform public.gl__audit(p_org, v_entry, 'stock_in_cancel', jsonb_build_object('stock_in_id', p_id), null, btrim(p_reason));
  return jsonb_build_object('ok', true, 'duplicate', false, 'cancel_entry_id', v_entry);
end $$;

revoke all on function public.gl_stock_in_create(bigint, jsonb) from public, anon;
revoke all on function public.gl_stock_in_cancel(bigint, bigint, text) from public, anon;
grant execute on function public.gl_stock_in_create(bigint, jsonb) to authenticated;
grant execute on function public.gl_stock_in_cancel(bigint, bigint, text) to authenticated;
