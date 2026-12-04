-- =============================================================
-- مقترح (غير مُطبَّق): التحويل المخزني بين الفروع — خطوتان: إرسال ثم استلام.
-- منفصل تمامًا عن جدول/صفحة «طلبات التحويل» (inventory_transfers) التي ستُغلق لاحقًا.
-- • الإرسال: يخصم الكمية من فرع المرسل فورًا (تصبح «في الطريق») ويسجّل حركة transfer_out.
-- • الاستلام: يضيف الكمية لفرع المستلم (ينشئ الصنف تلقائيًا بنفس الكود والاسم إن لم يوجد)،
--   يحدّث متوسط التكلفة، ويسجّل transfer_in، ويُنشئ قيدًا بالتكلفة: مدين مخزون المستلم / دائن مخزون المرسل.
-- • الإلغاء: متاح فقط قبل الاستلام ويعيد الكمية للمرسل (transfer_cancel_in).
-- لا يعدّل أي قيد/دالة/جدول قائم. الكتابة عبر الدوال فقط (لا سياسات insert/update/delete).
-- ⚠ فحوصات قراءة فقط مطلوبة قبل التطبيق (في أسفل الملف) — لأن قيد move_type وأعمدة products الإلزامية غير موجودة في المستودع.
-- =============================================================
create table if not exists public.branch_stock_transfers (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id),
  transfer_no integer not null,
  transfer_year integer not null,
  from_branch bigint not null,
  to_branch bigint not null,
  from_warehouse bigint,
  to_warehouse bigint,
  status text not null default 'sent' check (status in ('sent','received','cancelled')),
  notes text,
  total_cost numeric(18,2) not null default 0,
  entry_id bigint,
  idempotency_key text,
  sent_by uuid default auth.uid(), sent_at timestamptz not null default now(),
  received_by uuid, received_at timestamptz,
  cancelled_by uuid, cancelled_at timestamptz,
  constraint bst_diff_branches check (from_branch <> to_branch),
  unique (organization_id, transfer_year, transfer_no)
);
create unique index if not exists bst_idem on public.branch_stock_transfers (organization_id, idempotency_key) where idempotency_key is not null;
create index if not exists bst_org_status on public.branch_stock_transfers (organization_id, status);

create table if not exists public.branch_stock_transfer_items (
  id bigint generated always as identity primary key,
  transfer_id bigint not null references public.branch_stock_transfers(id),
  product_id bigint not null,
  product_code text,
  product_name text not null,
  qty numeric(18,3) not null check (qty > 0),
  unit_cost numeric(18,4) not null default 0,
  dest_product_id bigint
);
create index if not exists bsti_transfer on public.branch_stock_transfer_items (transfer_id);

alter table public.branch_stock_transfers enable row level security;
alter table public.branch_stock_transfer_items enable row level security;
drop policy if exists bst_select on public.branch_stock_transfers;
create policy bst_select on public.branch_stock_transfers for select to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()));
drop policy if exists bsti_select on public.branch_stock_transfer_items;
create policy bsti_select on public.branch_stock_transfer_items for select to authenticated
  using (exists (select 1 from public.branch_stock_transfers t where t.id = transfer_id
        and (public.is_admin() or t.organization_id in (select public.my_organizations()))));

-- ---------- (1) إرسال ----------
-- p = {from_branch, to_branch, notes, idempotency_key, items:[{product_id, qty}]}
create or replace function public.send_branch_transfer(p_org bigint, p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_uid uuid := auth.uid(); v_from bigint := nullif(p->>'from_branch','')::bigint; v_to bigint := nullif(p->>'to_branch','')::bigint;
  v_key text := nullif(trim(p->>'idempotency_key'),''); v_id bigint; v_no integer; v_year integer := extract(year from now())::integer;
  v_wf bigint; v_wt bigint; it jsonb; pr record; v_qty numeric; v_total numeric := 0; n integer := 0;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  if v_from is null or v_to is null or v_from = v_to then raise exception 'Source and destination branches must differ' using errcode = '23514'; end if;
  if not public.can_access_branch(v_from::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  if not exists (select 1 from public.shops s where s.id = v_to and s.organization_id = p_org)
     or not exists (select 1 from public.shops s where s.id = v_from and s.organization_id = p_org) then
    raise exception 'Branch does not belong to the organization' using errcode = '23514'; end if;
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') = 0 then raise exception 'No items' using errcode = '23514'; end if;
  perform pg_advisory_xact_lock(hashtextextended('bst:' || p_org || ':' || coalesce(v_key, gen_random_uuid()::text), 0));
  if v_key is not null then
    select id into v_id from public.branch_stock_transfers where organization_id = p_org and idempotency_key = v_key;
    if found then return jsonb_build_object('ok', true, 'duplicate', true, 'id', v_id); end if;
  end if;
  select w.id into v_wf from public.warehouses w where w.organization_id = p_org and w.branch_id = v_from and w.is_active order by w.is_default desc, w.id limit 1;
  select w.id into v_wt from public.warehouses w where w.organization_id = p_org and w.branch_id = v_to and w.is_active order by w.is_default desc, w.id limit 1;
  if v_wf is null or v_wt is null then raise exception 'No active warehouse for a branch' using errcode = '23514'; end if;
  perform pg_advisory_xact_lock(hashtextextended('bst_no:' || p_org || ':' || v_year, 0));
  select coalesce(max(transfer_no),0)+1 into v_no from public.branch_stock_transfers where organization_id = p_org and transfer_year = v_year;
  insert into public.branch_stock_transfers (organization_id, transfer_no, transfer_year, from_branch, to_branch, from_warehouse, to_warehouse, notes, idempotency_key, sent_by)
  values (p_org, v_no, v_year, v_from, v_to, v_wf, v_wt, nullif(trim(p->>'notes'),''), v_key, v_uid) returning id into v_id;
  for it in select x from jsonb_array_elements(p->'items') x loop
    v_qty := nullif(it->>'qty','')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'Invalid quantity' using errcode = '23514'; end if;
    select pp.id, pp.product_code, pp.product_name, pp.quantity, pp.price into pr from public.products pp
      where pp.id = nullif(it->>'product_id','')::bigint and pp.shop_id = v_from for update;
    if not found then raise exception 'Product not available in source branch' using errcode = '23514'; end if;
    if coalesce(pr.quantity,0) < v_qty then
      raise exception 'Insufficient stock for % (available %, requested %)', pr.product_name, coalesce(pr.quantity,0), v_qty using errcode = '23514'; end if;
    update public.products set quantity = quantity - v_qty where id = pr.id;
    insert into public.branch_stock_transfer_items (transfer_id, product_id, product_code, product_name, qty, unit_cost)
      values (v_id, pr.id, pr.product_code, pr.product_name, v_qty, coalesce(pr.price,0));
    insert into public.gl_stock_moves (organization_id, branch_id, warehouse_id, product_id, move_type, qty, unit_cost, ref_type, ref_id, notes, created_by)
      values (p_org, v_from, v_wf, pr.id, 'transfer_out', -v_qty, coalesce(pr.price,0), 'branch_stock_transfers', v_id, null, v_uid);
    v_total := v_total + round(v_qty * coalesce(pr.price,0), 2); n := n + 1;
  end loop;
  update public.branch_stock_transfers set total_cost = round(v_total,2) where id = v_id;
  return jsonb_build_object('ok', true, 'duplicate', false, 'id', v_id, 'transfer_no', v_no, 'transfer_year', v_year, 'lines', n, 'total_cost', round(v_total,2));
end; $function$;

-- ---------- (2) استلام ----------
create or replace function public.receive_branch_transfer(p_org bigint, p_id bigint)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_uid uuid := auth.uid(); t record; it record; d record; v_dest bigint; v_newcost numeric;
  v_ia_from bigint; v_ia_to bigint; v_year integer; v_eno integer; v_entry bigint; v_total numeric := 0;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('bst_recv:' || p_org || ':' || p_id, 0));
  select * into t from public.branch_stock_transfers where id = p_id and organization_id = p_org for update;
  if not found then raise exception 'Transfer not found' using errcode = '23514'; end if;
  if t.status = 'received' then return jsonb_build_object('ok', true, 'duplicate', true, 'entry_id', t.entry_id); end if;
  if t.status <> 'sent' then raise exception 'Transfer is not awaiting receipt' using errcode = '23514'; end if;
  if not public.can_access_branch(t.to_branch::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  select coalesce(w.inventory_account_id, public.resolve_account(p_org, t.from_branch, 'inventory')) into v_ia_from from public.warehouses w where w.id = t.from_warehouse;
  select coalesce(w.inventory_account_id, public.resolve_account(p_org, t.to_branch, 'inventory')) into v_ia_to from public.warehouses w where w.id = t.to_warehouse;
  if v_ia_from is null or v_ia_to is null then raise exception 'Inventory account mapping is missing' using errcode = '23514'; end if;
  for it in select * from public.branch_stock_transfer_items where transfer_id = p_id order by id loop
    select pp.id, pp.quantity, pp.price into d from public.products pp
      where pp.shop_id = t.to_branch and pp.product_code = it.product_code and it.product_code is not null limit 1 for update;
    if found then
      v_dest := d.id;
      v_newcost := case when coalesce(d.quantity,0) + it.qty > 0
        then round((coalesce(d.quantity,0) * coalesce(d.price,0) + it.qty * it.unit_cost) / (coalesce(d.quantity,0) + it.qty), 4) else it.unit_cost end;
      update public.products set quantity = coalesce(quantity,0) + it.qty, price = v_newcost where id = v_dest;
    else
      -- صنف جديد بنفس الكود والاسم (كمية 0 ثم تُضاف الكمية)
      insert into public.products (shop_id, product_code, product_name, quantity, price, warehouse_id)
        values (t.to_branch, it.product_code, it.product_name, 0, it.unit_cost, t.to_warehouse) returning id into v_dest;
      update public.products set quantity = it.qty where id = v_dest;
    end if;
    update public.branch_stock_transfer_items set dest_product_id = v_dest where id = it.id;
    insert into public.gl_stock_moves (organization_id, branch_id, warehouse_id, product_id, move_type, qty, unit_cost, ref_type, ref_id, notes, created_by)
      values (p_org, t.to_branch, t.to_warehouse, v_dest, 'transfer_in', it.qty, it.unit_cost, 'branch_stock_transfers', p_id, null, v_uid);
    v_total := v_total + round(it.qty * it.unit_cost, 2);
  end loop;
  v_total := round(v_total, 2);
  if v_total > 0 then
    v_year := extract(year from now())::integer;
    perform pg_advisory_xact_lock(hashtextextended('gl_entry_no:' || p_org || ':' || v_year, 0));
    select coalesce(max(entry_no),0)+1 into v_eno from public.gl_journal_entries where organization_id = p_org and entry_year = v_year;
    insert into public.gl_journal_entries (organization_id, entry_no, entry_year, date, description, branch_id, status, entry_type, notes)
      values (p_org, v_eno, v_year, current_date, 'تحويل مخزني رقم ' || t.transfer_no || '/' || t.transfer_year, t.to_branch, 'draft', 'stock_transfer', t.notes) returning id into v_entry;
    insert into public.gl_journal_lines (entry_id, account_id, debit, credit, branch_id) values (v_entry, v_ia_to, v_total, 0, t.to_branch);
    insert into public.gl_journal_lines (entry_id, account_id, debit, credit, branch_id) values (v_entry, v_ia_from, 0, v_total, t.from_branch);
    update public.gl_journal_entries set status = 'posted' where id = v_entry;
  end if;
  update public.branch_stock_transfers set status = 'received', received_by = v_uid, received_at = now(), entry_id = v_entry where id = p_id;
  return jsonb_build_object('ok', true, 'duplicate', false, 'entry_id', v_entry, 'total_cost', v_total);
end; $function$;

-- ---------- (3) إلغاء (قبل الاستلام فقط) ----------
create or replace function public.cancel_branch_transfer(p_org bigint, p_id bigint)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare v_uid uuid := auth.uid(); t record; it record;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('bst_recv:' || p_org || ':' || p_id, 0));
  select * into t from public.branch_stock_transfers where id = p_id and organization_id = p_org for update;
  if not found then raise exception 'Transfer not found' using errcode = '23514'; end if;
  if t.status = 'cancelled' then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  if t.status <> 'sent' then raise exception 'Only an unreceived transfer can be cancelled' using errcode = '23514'; end if;
  if not public.can_access_branch(t.from_branch::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  for it in select * from public.branch_stock_transfer_items where transfer_id = p_id loop
    update public.products set quantity = coalesce(quantity,0) + it.qty where id = it.product_id;
    insert into public.gl_stock_moves (organization_id, branch_id, warehouse_id, product_id, move_type, qty, unit_cost, ref_type, ref_id, notes, created_by)
      values (p_org, t.from_branch, t.from_warehouse, it.product_id, 'transfer_cancel_in', it.qty, it.unit_cost, 'branch_stock_transfers', p_id, null, v_uid);
  end loop;
  update public.branch_stock_transfers set status = 'cancelled', cancelled_by = v_uid, cancelled_at = now() where id = p_id;
  return jsonb_build_object('ok', true, 'duplicate', false);
end; $function$;

grant execute on function public.send_branch_transfer(bigint, jsonb) to authenticated;
grant execute on function public.receive_branch_transfer(bigint, bigint) to authenticated;
grant execute on function public.cancel_branch_transfer(bigint, bigint) to authenticated;

-- =============================================================
-- فحوصات قراءة فقط مطلوبة قبل التطبيق (لن أشغّلها دون موافقتك):
--  1) select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.gl_stock_moves'::regclass;
--     (هل move_type مقيّد؟ إن كان، تُضاف القيم transfer_out / transfer_in / transfer_cancel_in عبر قيد جديد — لا تعديل لقيد تاريخي دون موافقتك)
--  2) select column_name, is_nullable, column_default from information_schema.columns where table_name='products' and table_schema='public' and is_nullable='NO';
--     (أعمدة products الإلزامية الأخرى التي قد يحتاجها إدراج الصنف الجديد)
--  3) select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.gl_journal_entries'::regclass;  (entry_type المسموح: 'stock_transfer')
-- =============================================================
