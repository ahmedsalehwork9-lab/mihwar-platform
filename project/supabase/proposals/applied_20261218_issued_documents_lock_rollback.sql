-- تراجع: يزيل مشغّلات القفل ودوالها، ويعيد admin_trial_reset_branch وadmin_trial_reset كما كانتا قبل التعديل. الأعمدة issued_at وissue_snapshot تبقى (لا فقدان بيانات).
drop trigger if exists trg_lock_issued_lines on public.gl_journal_lines;
drop trigger if exists trg_lock_issued_entry on public.gl_journal_entries;
drop trigger if exists trg_lock_issued_doc on public.gl_sales_invoices;
drop trigger if exists trg_lock_issued_doc on public.gl_sales_returns;
drop trigger if exists trg_issue_stamp on public.gl_sales_invoices;
drop trigger if exists trg_issue_stamp on public.gl_sales_returns;
drop function if exists public.trg_lock_issued_lines();
drop function if exists public.trg_lock_issued_entry();
drop function if exists public._entry_is_issued(bigint);
drop function if exists public.trg_lock_issued_doc();
drop function if exists public._items_same_except_cost(jsonb, jsonb);
drop function if exists public.trg_issue_stamp();
drop function if exists public._issue_snapshot(bigint, bigint, bigint, text);
CREATE OR REPLACE FUNCTION public.admin_trial_reset_branch(p_org bigint, p_branch bigint, p_confirm text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

  update public.products set quantity = 0 where shop_id = p_branch and quantity <> 0; get diagnostics n = row_count;
  res := res || jsonb_build_object('products_zeroed', n);
  return res;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_trial_reset(p_org bigint, p_confirm text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

  update public.gl_sales_quotations set invoice_id = null where invoice_id in (select id from public.gl_sales_invoices where organization_id = p_org);
  update public.gl_journal_entries set reversed_by = null, reversed_of = null where organization_id = p_org;
  foreach t in array array['gl_sales_returns','gl_sales_payments','gl_sales_invoices','gl_purchase_invoices','gl_stock_moves','gl_price_history','gl_journal_entries','gl_journal_entry_counters','gl_sales_return_sequences'] loop
    execute format('delete from public.%I where organization_id = %s', t, p_org);
    get diagnostics n = row_count;
    res := res || jsonb_build_object(t, n);
  end loop;

  update public.products set quantity = 0 where shop_id = any(shop_ids) and quantity <> 0;
  get diagnostics n = row_count;
  res := res || jsonb_build_object('products_zeroed', n);
  return res;
end $function$;
