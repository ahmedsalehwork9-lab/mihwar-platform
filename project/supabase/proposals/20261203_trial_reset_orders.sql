-- =============================================================
-- توسيع «تصفير بيانات التجربة» ليشمل الطلبات — «مقترح للمراجعة، لم يُنفَّذ»
-- يعتمد على: trial_reset_backups من 20261130_admin_trial_reset.sql، ويعيد تعريف الدوال الأربع (معاينة/تنفيذ × منشأة/فرع)
-- بالإضافة: الطلبات (orders) وبنودها والتحويلات (inventory_transfers) الداخلية فقط.
--   • داخلي = طرفا الطلب (from_shop_id و to_shop_id) فرعان داخل النطاق المصفَّر.
--   • تصفير فرع: الطلبات الداخلية التي يكون الفرع أحد طرفيها (بين فروع المنشأة نفسها).
--   • الطلبات مع منشآت خارج النطاق لا تُحذف ولا تُمسّ (تُعدّ في orders_external_kept).
--   • الجداول التابعة تُكتشف من المفاتيح الأجنبية: جداول البنود/الأسطر تُحذف بعد نسخها احتياطيًا؛ أي جدول آخر يشير إلى الطلب
--     يُفرَّغ مرجعه (إن كان العمود يقبل null) وإلا تُجهَض العملية كلها دون حذف شيء.
--   • كل شيء في معاملة واحدة مع نسخ احتياطي أولًا. لا مساس بقيود أو فواتير فرع آخر.
-- ملاحظة: يفترض الأعمدة orders.from_shop_id/to_shop_id و inventory_transfers.from_shop_id/to_shop_id (كما في الكود).
-- =============================================================

create or replace function public._trial_orders_scope(p_org bigint, p_branch bigint, out oids bigint[], out tids bigint[], out external_kept bigint)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare shop_ids bigint[];
begin
  select coalesce(array_agg(id), '{}') into shop_ids from public.shops where organization_id = p_org;
  select coalesce(array_agg(id), '{}') into oids from public.orders
    where from_shop_id = any(shop_ids) and to_shop_id = any(shop_ids) and (p_branch is null or from_shop_id = p_branch or to_shop_id = p_branch);
  select coalesce(array_agg(id), '{}') into tids from public.inventory_transfers
    where from_shop_id = any(shop_ids) and to_shop_id = any(shop_ids) and (p_branch is null or from_shop_id = p_branch or to_shop_id = p_branch);
  select count(*) into external_kept from public.orders
    where (from_shop_id = any(shop_ids) or to_shop_id = any(shop_ids)) and (p_branch is null or from_shop_id = p_branch or to_shop_id = p_branch)
      and not (from_shop_id = any(shop_ids) and to_shop_id = any(shop_ids));
end $$;
revoke all on function public._trial_orders_scope(bigint, bigint) from public, anon, authenticated;

create or replace function public._trial_orders_counts(p_org bigint, p_branch bigint) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s record;
begin
  select * into s from public._trial_orders_scope(p_org, p_branch);
  return jsonb_build_object('orders', cardinality(s.oids), 'inventory_transfers', cardinality(s.tids), 'orders_external_kept', s.external_kept);
end $$;
revoke all on function public._trial_orders_counts(bigint, bigint) from public, anon, authenticated;

create or replace function public._trial_delete_orders(p_org bigint, p_branch bigint) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare s record; r record; ids bigint[]; n bigint; res jsonb := '{}'::jsonb; tag text := coalesce('branch:' || p_branch || ':', '');
begin
  select * into s from public._trial_orders_scope(p_org, p_branch);
  -- نسخ احتياطي للرؤوس
  insert into public.trial_reset_backups (org_id, taken_by, table_name, row_count, rows)
    select p_org, auth.uid(), tag || 'orders', count(*), coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.orders x where id = any(s.oids);
  insert into public.trial_reset_backups (org_id, taken_by, table_name, row_count, rows)
    select p_org, auth.uid(), tag || 'inventory_transfers', count(*), coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.inventory_transfers x where id = any(s.tids);
  -- الجداول التابعة (مفاتيح أجنبية أحادية العمود)
  for r in
    select c.conrelid::regclass::text as child, a.attname as col, a.attnotnull as notnull, c.confrelid = 'public.orders'::regclass as of_orders
    from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and cardinality(c.conkey) = 1 and c.confrelid in ('public.orders'::regclass, 'public.inventory_transfers'::regclass)
  loop
    ids := case when r.of_orders then s.oids else s.tids end;
    execute format('select count(*) from %s where %I = any($1)', r.child, r.col) using ids into n;
    if n = 0 then continue; end if;
    if r.child ~* '(item|line)' then
      execute format($f$insert into public.trial_reset_backups (org_id, taken_by, table_name, row_count, rows)
                        select %L, auth.uid(), %L, count(*), coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from %s x where %I = any($1)$f$, p_org, tag || r.child, r.child, r.col) using ids;
      execute format('delete from %s where %I = any($1)', r.child, r.col) using ids;
      res := res || jsonb_build_object(r.child, n);
    elsif not r.notnull then
      execute format('update %s set %I = null where %I = any($1)', r.child, r.col, r.col) using ids;
    else
      raise exception 'table % still references orders/transfers (% rows); nothing was deleted', r.child, n using errcode = '22023';
    end if;
  end loop;
  delete from public.orders where id = any(s.oids); get diagnostics n = row_count; res := res || jsonb_build_object('orders', n);
  delete from public.inventory_transfers where id = any(s.tids); get diagnostics n = row_count; res := res || jsonb_build_object('inventory_transfers', n);
  res := res || jsonb_build_object('orders_external_kept', s.external_kept);
  return res;
end $$;
revoke all on function public._trial_delete_orders(bigint, bigint) from public, anon, authenticated;

-- معاينة بالأعداد فقط (قراءة)
create or replace function public.admin_trial_reset_preview(p_org bigint)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  t text; n bigint; out jsonb := '{}'::jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  foreach t in array array['gl_sales_returns','gl_sales_payments','gl_sales_invoices','gl_purchase_invoices','gl_stock_moves','gl_price_history','gl_journal_entry_counters','gl_sales_return_sequences','gl_journal_entries'] loop
    execute format('select count(*) from public.%I where organization_id = %s', t, p_org) into n;
    out := out || jsonb_build_object(t, n);
  end loop;
  select count(*) into n from public.gl_journal_lines where entry_id in (select id from public.gl_journal_entries where organization_id = p_org);
  out := out || jsonb_build_object('gl_journal_lines', n);
  select count(*) into n from public.products where shop_id in (select id from public.shops where organization_id = p_org) and quantity <> 0;
  out := out || jsonb_build_object('products_with_stock', n);
  out := out || public._trial_orders_counts(p_org, null);
  return out;
end $$;

create or replace function public.admin_trial_reset(p_org bigint, p_confirm text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  t text; n bigint; res jsonb := '{}'::jsonb;
  shop_ids bigint[];
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_org is null or p_confirm is distinct from ('RESET ' || p_org::text) then
    raise exception 'confirmation mismatch' using errcode = '22023';
  end if;
  if not exists (select 1 from public.organizations where id = p_org) then
    raise exception 'organization not found' using errcode = 'P0002';
  end if;
  select coalesce(array_agg(id), '{}') into shop_ids from public.shops where organization_id = p_org;

  -- 1) نسخ احتياطي
  foreach t in array array['gl_journal_entries','gl_sales_returns','gl_sales_payments','gl_sales_invoices','gl_purchase_invoices','gl_stock_moves','gl_price_history','gl_journal_entry_counters','gl_sales_return_sequences'] loop
    execute format($f$insert into public.trial_reset_backups (org_id, taken_by, table_name, row_count, rows)
                      select %s, auth.uid(), %L, count(*), coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.%I x where organization_id = %s$f$, p_org, t, t, p_org);
  end loop;
  insert into public.trial_reset_backups (org_id, taken_by, table_name, row_count, rows)
    select p_org, auth.uid(), 'gl_journal_lines', count(*), coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb)
    from public.gl_journal_lines l where entry_id in (select id from public.gl_journal_entries where organization_id = p_org);
  insert into public.trial_reset_backups (org_id, taken_by, table_name, row_count, rows)
    select p_org, auth.uid(), 'products_quantity', count(*), coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'quantity', p.quantity)), '[]'::jsonb)
    from public.products p where p.shop_id = any(shop_ids) and p.quantity <> 0;

  -- 2) الحذف بترتيب الاعتماديات
  update public.gl_sales_quotations set invoice_id = null where invoice_id in (select id from public.gl_sales_invoices where organization_id = p_org);
  update public.gl_journal_entries set reversed_by = null, reversed_of = null where organization_id = p_org;
  foreach t in array array['gl_sales_returns','gl_sales_payments','gl_sales_invoices','gl_purchase_invoices','gl_stock_moves','gl_price_history','gl_journal_entries','gl_journal_entry_counters','gl_sales_return_sequences'] loop
    execute format('delete from public.%I where organization_id = %s', t, p_org);
    get diagnostics n = row_count;
    res := res || jsonb_build_object(t, n);
  end loop;  -- أسطر القيود تُحذف بـ ON DELETE CASCADE

  -- 3) تصفير الكميات (لا حذف للأصناف)
  update public.products set quantity = 0 where shop_id = any(shop_ids) and quantity <> 0;
  get diagnostics n = row_count;
  res := res || jsonb_build_object('products_zeroed', n);
  -- 4) الطلبات الداخلية (طرفاها داخل المنشأة) وبنودها والتحويلات الداخلية
  res := res || public._trial_delete_orders(p_org, null);
  return res;
end $$;

revoke all on function public.admin_trial_reset_preview(bigint) from public, anon;
revoke all on function public.admin_trial_reset(bigint, text) from public, anon;
grant execute on function public.admin_trial_reset_preview(bigint) to authenticated;
grant execute on function public.admin_trial_reset(bigint, text) to authenticated;

create or replace function public._trial_branch_entry_ids(p_org bigint, p_branch bigint)
returns bigint[]
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(array_agg(distinct id), '{}') from (
    select id from public.gl_journal_entries where organization_id = p_org and branch_id = p_branch
    union select entry_id from public.gl_sales_invoices   where organization_id = p_org and branch_id = p_branch and entry_id is not null
    union select entry_id from public.gl_purchase_invoices where organization_id = p_org and branch_id = p_branch and entry_id is not null
    union select entry_id from public.gl_sales_returns     where organization_id = p_org and branch_id = p_branch and entry_id is not null
  ) q;
$$;
revoke all on function public._trial_branch_entry_ids(bigint, bigint) from public, anon, authenticated;

create or replace function public.admin_trial_reset_branch_preview(p_org bigint, p_branch bigint)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ids bigint[]; n bigint; out jsonb := '{}'::jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.shops where id = p_branch and organization_id = p_org) then
    raise exception 'branch not in organization' using errcode = 'P0002';
  end if;
  ids := public._trial_branch_entry_ids(p_org, p_branch);
  out := out || jsonb_build_object('gl_journal_entries', cardinality(ids));
  select count(*) into n from public.gl_journal_lines where entry_id = any(ids);
  out := out || jsonb_build_object('gl_journal_lines', n);
  select count(*) into n from public.gl_journal_lines l where l.entry_id = any(ids) and l.branch_id is not null and l.branch_id <> p_branch;
  out := out || jsonb_build_object('mixed_branch_lines', n);
  select count(*) into n from public.gl_sales_invoices where organization_id = p_org and branch_id = p_branch; out := out || jsonb_build_object('gl_sales_invoices', n);
  select count(*) into n from public.gl_sales_payments where organization_id = p_org and invoice_id in (select id from public.gl_sales_invoices where organization_id = p_org and branch_id = p_branch); out := out || jsonb_build_object('gl_sales_payments', n);
  select count(*) into n from public.gl_sales_returns where organization_id = p_org and branch_id = p_branch; out := out || jsonb_build_object('gl_sales_returns', n);
  select count(*) into n from public.gl_purchase_invoices where organization_id = p_org and branch_id = p_branch; out := out || jsonb_build_object('gl_purchase_invoices', n);
  select count(*) into n from public.gl_stock_moves where organization_id = p_org and branch_id = p_branch; out := out || jsonb_build_object('gl_stock_moves', n);
  select count(*) into n from public.products where shop_id = p_branch and quantity <> 0; out := out || jsonb_build_object('products_with_stock', n);
  out := out || public._trial_orders_counts(p_org, p_branch);
  return out;
end $$;

create or replace function public.admin_trial_reset_branch(p_org bigint, p_branch bigint, p_confirm text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ids bigint[]; n bigint; res jsonb := '{}'::jsonb; inv_ids bigint[];
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_org is null or p_branch is null or p_confirm is distinct from ('RESET ' || p_org::text || '/' || p_branch::text) then
    raise exception 'confirmation mismatch' using errcode = '22023';
  end if;
  if not exists (select 1 from public.shops where id = p_branch and organization_id = p_org) then
    raise exception 'branch not in organization' using errcode = 'P0002';
  end if;
  ids := public._trial_branch_entry_ids(p_org, p_branch);
  if exists (select 1 from public.gl_journal_lines l where l.entry_id = any(ids) and l.branch_id is not null and l.branch_id <> p_branch) then
    raise exception 'mixed-branch entries exist; nothing was deleted' using errcode = '22023';
  end if;
  select coalesce(array_agg(id), '{}') into inv_ids from public.gl_sales_invoices where organization_id = p_org and branch_id = p_branch;

  -- 1) نسخ احتياطي
  insert into public.trial_reset_backups (org_id, taken_by, table_name, row_count, rows)
    select p_org, auth.uid(), 'branch:' || p_branch || ':gl_journal_entries', count(*), coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb) from public.gl_journal_entries e where id = any(ids);
  insert into public.trial_reset_backups (org_id, taken_by, table_name, row_count, rows)
    select p_org, auth.uid(), 'branch:' || p_branch || ':gl_journal_lines', count(*), coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb) from public.gl_journal_lines l where entry_id = any(ids);
  insert into public.trial_reset_backups (org_id, taken_by, table_name, row_count, rows)
    select p_org, auth.uid(), 'branch:' || p_branch || ':gl_sales_payments', count(*), coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.gl_sales_payments x where organization_id = p_org and invoice_id = any(inv_ids);
  insert into public.trial_reset_backups (org_id, taken_by, table_name, row_count, rows)
    select p_org, auth.uid(), 'branch:' || p_branch || ':gl_sales_invoices', count(*), coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.gl_sales_invoices x where id = any(inv_ids);
  insert into public.trial_reset_backups (org_id, taken_by, table_name, row_count, rows)
    select p_org, auth.uid(), 'branch:' || p_branch || ':gl_sales_returns', count(*), coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.gl_sales_returns x where organization_id = p_org and branch_id = p_branch;
  insert into public.trial_reset_backups (org_id, taken_by, table_name, row_count, rows)
    select p_org, auth.uid(), 'branch:' || p_branch || ':gl_purchase_invoices', count(*), coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.gl_purchase_invoices x where organization_id = p_org and branch_id = p_branch;
  insert into public.trial_reset_backups (org_id, taken_by, table_name, row_count, rows)
    select p_org, auth.uid(), 'branch:' || p_branch || ':gl_stock_moves', count(*), coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.gl_stock_moves x where organization_id = p_org and branch_id = p_branch;
  insert into public.trial_reset_backups (org_id, taken_by, table_name, row_count, rows)
    select p_org, auth.uid(), 'branch:' || p_branch || ':products_quantity', count(*), coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'quantity', p.quantity)), '[]'::jsonb) from public.products p where p.shop_id = p_branch and p.quantity <> 0;

  -- 2) الحذف بترتيب الاعتماديات
  update public.gl_sales_quotations set invoice_id = null where invoice_id = any(inv_ids);
  update public.gl_journal_entries set reversed_by = null, reversed_of = null where id = any(ids);
  update public.gl_journal_entries set reversed_by = null where reversed_by = any(ids) and not (id = any(ids));
  update public.gl_journal_entries set reversed_of = null where reversed_of = any(ids) and not (id = any(ids));
  delete from public.gl_sales_returns where organization_id = p_org and branch_id = p_branch; get diagnostics n = row_count; res := res || jsonb_build_object('gl_sales_returns', n);
  delete from public.gl_sales_payments where organization_id = p_org and invoice_id = any(inv_ids); get diagnostics n = row_count; res := res || jsonb_build_object('gl_sales_payments', n);
  delete from public.gl_sales_invoices where id = any(inv_ids); get diagnostics n = row_count; res := res || jsonb_build_object('gl_sales_invoices', n);
  delete from public.gl_purchase_invoices where organization_id = p_org and branch_id = p_branch; get diagnostics n = row_count; res := res || jsonb_build_object('gl_purchase_invoices', n);
  delete from public.gl_stock_moves where organization_id = p_org and branch_id = p_branch; get diagnostics n = row_count; res := res || jsonb_build_object('gl_stock_moves', n);
  delete from public.gl_journal_entries where id = any(ids); get diagnostics n = row_count; res := res || jsonb_build_object('gl_journal_entries', n);

  -- 3) تصفير كميات الفرع (لا حذف للأصناف)
  update public.products set quantity = 0 where shop_id = p_branch and quantity <> 0; get diagnostics n = row_count;
  res := res || jsonb_build_object('products_zeroed', n);
  -- 4) الطلبات الداخلية التي يكون الفرع طرفًا فيها وطرفاها داخل المنشأة
  res := res || public._trial_delete_orders(p_org, p_branch);
  return res;
end $$;

revoke all on function public.admin_trial_reset_branch_preview(bigint, bigint) from public, anon;
revoke all on function public.admin_trial_reset_branch(bigint, bigint, text) from public, anon;
grant execute on function public.admin_trial_reset_branch_preview(bigint, bigint) to authenticated;
grant execute on function public.admin_trial_reset_branch(bigint, bigint, text) to authenticated;
