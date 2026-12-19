do $$ begin if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if; if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if; end $$;
create schema if not exists auth; create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid',true),'')::uuid $$;
create table profiles(id uuid primary key, is_admin bool, role text, page_permissions jsonb, action_permissions jsonb);
insert into profiles values
 ('00000000-0000-0000-0000-000000000001', true,  'admin',    null, null),
 ('00000000-0000-0000-0000-000000000002', false, 'employee', '["sales-invoice"]', '{"sales-invoice":["create","export"]}'),
 ('00000000-0000-0000-0000-000000000003', false, 'employee', '["pos"]', '{"pos":["create"]}'),
 ('00000000-0000-0000-0000-000000000004', false, 'employee', '["quotation"]', '{"quotation":["create","edit"]}'),
 ('00000000-0000-0000-0000-000000000005', false, 'employee', '["sales-invoice","inventory"]', '{"sales-invoice":["export"],"inventory":["create"]}'),
 ('00000000-0000-0000-0000-000000000006', false, 'employee', '["inventory"]', null);
create table gl_sales_invoices(id serial primary key, note text);
grant select,insert on gl_sales_invoices to authenticated; grant usage on sequence gl_sales_invoices_id_seq to authenticated; grant select on profiles to authenticated;
-- محاكاة دالة ترحيل خادمية SECURITY DEFINER تُدرج الفاتورة
create function post_inv_rpc() returns int language plpgsql security definer as $$ declare i int; begin insert into gl_sales_invoices(note) values ('rpc') returning id into i; return i; end $$;
grant execute on function post_inv_rpc() to authenticated;
\i proposals/20261221_has_perm_wave1.sql
\i proposals/20261222_perm_gate_sales_invoices.sql
-- بلا مستخدم (خدمة)
insert into gl_sales_invoices(note) values ('service'); select 'service insert ok: '||count(*) from gl_sales_invoices where note='service';
set role authenticated;
\set ON_ERROR_STOP off
set request.uid='00000000-0000-0000-0000-000000000001'; insert into gl_sales_invoices(note) values ('admin'); select 'admin: '||count(*) from gl_sales_invoices where note='admin';
set request.uid='00000000-0000-0000-0000-000000000002'; insert into gl_sales_invoices(note) values ('sales-invoice.create'); select 'sales-invoice create: '||count(*) from gl_sales_invoices where note='sales-invoice.create';
set request.uid='00000000-0000-0000-0000-000000000003'; insert into gl_sales_invoices(note) values ('pos.create'); select 'pos create: '||count(*) from gl_sales_invoices where note='pos.create';
set request.uid='00000000-0000-0000-0000-000000000004'; insert into gl_sales_invoices(note) values ('quotation.create'); select 'quotation create: '||count(*) from gl_sales_invoices where note='quotation.create';
set request.uid='00000000-0000-0000-0000-000000000005'; insert into gl_sales_invoices(note) values ('should-fail-reader'); select 'reader on sales-invoice (must be 0): '||count(*) from gl_sales_invoices where note='should-fail-reader';
select 'reader via RPC (must error above/0): ' ; select post_inv_rpc();
set request.uid='00000000-0000-0000-0000-000000000006'; insert into gl_sales_invoices(note) values ('no-page'); select 'no sales pages (must be 0): '||count(*) from gl_sales_invoices where note='no-page';
select post_inv_rpc();
set request.uid='00000000-0000-0000-0000-000000000003'; select 'pos via RPC ok id='||post_inv_rpc();
