do $$ begin if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if; if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if; end $$;
create schema if not exists auth; create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid',true),'')::uuid $$;
create table profiles(id uuid primary key, is_admin bool, role text, page_permissions jsonb, action_permissions jsonb);
insert into profiles values
 ('00000000-0000-0000-0000-000000000001', true,  'admin',    null, null),
 ('00000000-0000-0000-0000-000000000002', false, 'shop_owner', null, null),
 ('00000000-0000-0000-0000-000000000003', false, 'employee', '["sales-invoice","pos"]', null),
 ('00000000-0000-0000-0000-000000000004', false, 'employee', '["sales-invoice","pos"]', '{"sales-invoice":["create","edit","export"],"pos":["create"]}'),
 ('00000000-0000-0000-0000-000000000005', false, 'employee', '[]', null);
create table gl_sales_invoices(id int primary key); create table gl_sales_quotations(id int primary key); create table gl_sales_returns(id int primary key);
create table gl_purchase_invoices(id int primary key); create table gl_purchase_orders(id int primary key); create table gl_purchase_returns(id int primary key);
create table gl_supplier_payments(id int primary key); create table products(id int primary key);
insert into gl_sales_invoices values (1),(2),(3),(4),(5),(6); insert into products values (1);
do $$ declare t text; begin foreach t in array array['gl_sales_invoices','gl_sales_quotations','gl_sales_returns','gl_purchase_invoices','gl_purchase_orders','gl_purchase_returns','gl_supplier_payments','products'] loop
  execute format('alter table %I enable row level security', t); execute format('create policy allow_all on %I for all using (true) with check (true)', t); execute format('grant select,delete on %I to authenticated', t); end loop; end $$;
grant select on profiles to authenticated;
\i proposals/20261221_has_perm_wave1.sql
select 'service (no uid) -> '||public.has_perm('sales-invoice','delete');
set role authenticated;
select 'admin delete: '||public.has_perm('sales-invoice','delete');
select 'owner null perms delete: '||public.has_perm('sales-invoice','delete');
set request.uid='00000000-0000-0000-0000-000000000001'; select 'A admin: '||public.has_perm('sales-invoice','delete');
set request.uid='00000000-0000-0000-0000-000000000002'; select 'B owner null: '||public.has_perm('sales-invoice','delete');
set request.uid='00000000-0000-0000-0000-000000000003'; select 'C pages only, actions null, own page: '||public.has_perm('sales-invoice','delete')||' / other page: '||public.has_perm('accounting','create');
set request.uid='00000000-0000-0000-0000-000000000004'; select 'D actions list: create='||public.has_perm('sales-invoice','create')||' delete='||public.has_perm('sales-invoice','delete')||' pos.create='||public.has_perm('pos','create')||' pos.edit='||public.has_perm('pos','edit');
set request.uid='00000000-0000-0000-0000-000000000005'; select 'E empty pages = all: '||public.has_perm('inventory','delete');
-- التطبيق الفعلي عبر السياسة
set request.uid='00000000-0000-0000-0000-000000000004'; delete from gl_sales_invoices where id=1; select 'D delete row(1) rows left: '||count(*) from gl_sales_invoices where id=1;
set request.uid='00000000-0000-0000-0000-000000000003'; delete from gl_sales_invoices where id=2; select 'C delete row(2) rows left (0 = allowed, no actions limit): '||count(*) from gl_sales_invoices where id=2;
set request.uid='00000000-0000-0000-0000-000000000002'; delete from gl_sales_invoices where id=3; select 'B delete row(3) rows left: '||count(*) from gl_sales_invoices where id=3;
