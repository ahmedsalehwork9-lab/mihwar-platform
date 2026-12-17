-- مقترح (لم يُطبَّق): قفل المستندات الصادرة (فواتير المبيعات وإشعارات الدائن/المرتجعات) على مستوى قاعدة البيانات.
--  1) أعمدة issued_at وissue_snapshot (بيانات البائع والمشتري وقت الإصدار، تُبنى في الخادم) في gl_sales_invoices وgl_sales_returns.
--  2) منع DELETE لأي مستند صادر، ومنع UPDATE إلا ما تحتاجه التدفقات الداخلية: end_customer_id، وتكلفة السطر unit_cost داخل items.
--  3) منع حذف القيد المرتبط بمستند صادر، ومنع تعديل/حذف أسطره (باستثناء قيد وردية نقطة البيع المشترك الذي يُضاف إليه).
--  4) التصحيح يكون بإشعار دائن/مرتجع مرتبط بالأصل. لا يُعدَّل أي مستند قديم (الأعمدة الجديدة تبقى null للقديم).
--  5) التجاوز: متغير الجلسة app.allow_issued_edit='on' (transaction-local) لا يضبطه إلا admin_trial_reset_branch وadmin_trial_reset (للمدير، بنسخة احتياطية وكلمة تأكيد).
-- التراجع: ..._rollback.sql (يزيل المشغّلات والدوال ويعيد admin_trial_reset_branch كما كانت؛ يُبقي الأعمدة).
alter table public.gl_sales_invoices add column if not exists issued_at timestamptz;
alter table public.gl_sales_invoices add column if not exists issue_snapshot jsonb;
alter table public.gl_sales_returns add column if not exists issued_at timestamptz;
alter table public.gl_sales_returns add column if not exists issue_snapshot jsonb;

-- لقطة الإصدار: تُبنى في الخادم دائمًا (لا يثق النظام بما يرسله العميل).
create or replace function public._issue_snapshot(p_org bigint, p_branch bigint, p_party bigint, p_customer text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o record; s record; p record;
begin
  select name, legal_name, tax_number, country into o from organizations where id = p_org;
  select shop_name, commercial_registration, phone, email, address into s from shops where id = p_branch;
  select name, tax_number, address, city, district, street_name, building_number, postal_code into p from gl_parties where id = p_party;
  return jsonb_build_object('v', 1,
    'seller', jsonb_build_object('name', coalesce(nullif(o.legal_name, ''), nullif(o.name, ''), s.shop_name), 'tax_number', o.tax_number, 'country', o.country,
      'commercial_registration', s.commercial_registration, 'phone', s.phone, 'email', s.email, 'address', s.address, 'branch_name', s.shop_name),
    'buyer', jsonb_build_object('party_id', p_party, 'name', coalesce(p.name, nullif(p_customer, '')), 'tax_number', p.tax_number, 'address', p.address,
      'city', p.city, 'district', p.district, 'street', p.street_name, 'building', p.building_number, 'postal_code', p.postal_code));
end $$;

create or replace function public.trg_issue_stamp() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.issued_at := coalesce(new.created_at, now());
  new.issue_snapshot := public._issue_snapshot(new.organization_id, new.branch_id, new.party_id, new.customer_name);
  return new;
end $$;
drop trigger if exists trg_issue_stamp on public.gl_sales_invoices;
create trigger trg_issue_stamp before insert on public.gl_sales_invoices for each row execute function public.trg_issue_stamp();
drop trigger if exists trg_issue_stamp on public.gl_sales_returns;
create trigger trg_issue_stamp before insert on public.gl_sales_returns for each row execute function public.trg_issue_stamp();

-- هل تغيّرت أسطر items في غير unit_cost؟ (apply_sale_inventory يكتب unit_cost بعد الإصدار مباشرة)
create or replace function public._items_same_except_cost(a jsonb, b jsonb) returns boolean language sql immutable as $$
  select jsonb_typeof(a) = 'array' and jsonb_typeof(b) = 'array' and jsonb_array_length(a) = jsonb_array_length(b)
    and coalesce((select jsonb_agg(case when jsonb_typeof(e) = 'object' then e - 'unit_cost' else e end order by ord) from jsonb_array_elements(a) with ordinality t(e, ord)), '[]'::jsonb)
      = coalesce((select jsonb_agg(case when jsonb_typeof(e) = 'object' then e - 'unit_cost' else e end order by ord) from jsonb_array_elements(b) with ordinality t(e, ord)), '[]'::jsonb)
$$;

create or replace function public.trg_lock_issued_doc() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.allow_issued_edit', true), '') = 'on' then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'DELETE' then
    if old.status = 'posted' then raise exception 'issued_document_locked: an issued document cannot be deleted; correct it with a credit/debit note' using errcode = '23514'; end if;
    return old;
  end if;
  if old.status is distinct from 'posted' then return new; end if;
  if (to_jsonb(new) - 'end_customer_id' - 'items') is distinct from (to_jsonb(old) - 'end_customer_id' - 'items') then
    raise exception 'issued_document_locked: an issued document cannot be edited; correct it with a credit/debit note' using errcode = '23514';
  end if;
  if new.items is distinct from old.items and not public._items_same_except_cost(old.items, new.items) then
    raise exception 'issued_document_locked: document lines cannot be edited after issue' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists trg_lock_issued_doc on public.gl_sales_invoices;
create trigger trg_lock_issued_doc before update or delete on public.gl_sales_invoices for each row execute function public.trg_lock_issued_doc();
drop trigger if exists trg_lock_issued_doc on public.gl_sales_returns;
create trigger trg_lock_issued_doc before update or delete on public.gl_sales_returns for each row execute function public.trg_lock_issued_doc();

-- القيد المرتبط بمستند صادر: لا يُحذف، وأسطره لا تُعدَّل ولا تُحذف (قيد وردية POS المشترك مستثنى).
create or replace function public._entry_is_issued(p_entry bigint) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from gl_sales_invoices i where i.entry_id = p_entry and i.status = 'posted')
      or exists (select 1 from gl_sales_returns r where r.entry_id = p_entry and r.status = 'posted')
$$;
create or replace function public.trg_lock_issued_entry() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.allow_issued_edit', true), '') = 'on' then return old; end if;
  if public._entry_is_issued(old.id) then raise exception 'issued_document_locked: this journal entry belongs to an issued document' using errcode = '23514'; end if;
  return old;
end $$;
drop trigger if exists trg_lock_issued_entry on public.gl_journal_entries;
create trigger trg_lock_issued_entry before delete on public.gl_journal_entries for each row execute function public.trg_lock_issued_entry();

create or replace function public.trg_lock_issued_lines() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.allow_issued_edit', true), '') = 'on' then return case when tg_op = 'DELETE' then old else new end; end if;
  if public._entry_is_issued(old.entry_id) and not exists (select 1 from gl_pos_shifts s where s.sales_entry_id = old.entry_id) then
    raise exception 'issued_document_locked: lines of an issued document entry cannot be changed' using errcode = '23514';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists trg_lock_issued_lines on public.gl_journal_lines;
create trigger trg_lock_issued_lines before update or delete on public.gl_journal_lines for each row execute function public.trg_lock_issued_lines();

-- أدوات التصفير التجريبي (للمدير فقط): admin_trial_reset_branch وadmin_trial_reset — نفس الدالتين الحاليتين + سطر واحد يفتح التجاوز داخل عملية واحدة.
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
  -- تجاوز صريح داخل هذه العملية فقط (transaction-local): أداة تصفير الفرع التجريبي للمدير مع نسخة احتياطية وكلمة تأكيد
  perform set_config('app.allow_issued_edit', 'on', true);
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
  -- تجاوز صريح داخل هذه العملية فقط (transaction-local): تصفير المنشأة التجريبية للمدير مع نسخة احتياطية وكلمة تأكيد
  perform set_config('app.allow_issued_edit', 'on', true);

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
