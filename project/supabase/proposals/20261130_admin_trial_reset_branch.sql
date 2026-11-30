-- =============================================================
-- admin_trial_reset_branch — تصفير بيانات التجربة لفرع واحد (للأدمن فقط) — «مقترح للمراجعة، لم يُنفَّذ»
-- يعتمد على جدول trial_reset_backups من 20261130_admin_trial_reset.sql.
--
-- نطاق الفرع p_branch (= shops.id) داخل المنشأة p_org:
--   يُحذف: مستندات الفرع (فواتير مبيعات/مشتريات، مرتجعات، مدفوعات فواتيره، حركات مخزونه)
--          + القيود المرتبطة بها + أي قيد branch_id = الفرع. أسطر القيود تُحذف بالتتالي.
--   يُصفَّر: كميات أصناف الفرع (لا يُحذف صنف).
--   لا يُلمس: قيود بدون فرع (افتتاحي/عامة)، عدّادات الترقيم، سجل الأسعار (على مستوى المنشأة)، وبقية الفروع.
--   حماية: إن وُجد قيد للفرع فيه أسطر لفرع آخر → يُجهَض التنفيذ كله ولا يُحذف شيء.
-- التأكيد النصي: 'RESET <org>/<branch>'. معاملة واحدة + نسخ احتياطي أولًا.
-- =============================================================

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
  return res;
end $$;

revoke all on function public.admin_trial_reset_branch_preview(bigint, bigint) from public, anon;
revoke all on function public.admin_trial_reset_branch(bigint, bigint, text) from public, anon;
grant execute on function public.admin_trial_reset_branch_preview(bigint, bigint) to authenticated;
grant execute on function public.admin_trial_reset_branch(bigint, bigint, text) to authenticated;
