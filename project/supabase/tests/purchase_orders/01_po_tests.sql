-- محلي فقط: جداول وهمية بالحد الأدنى + دوال my_organizations/is_read_only، ثم المقترح، ثم الفحوصات.
do $$ begin
  begin create role authenticated nologin; exception when duplicate_object then null; end;
end $$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.organizations (id bigint primary key);
create table public.shops (id bigint primary key);
create table public.gl_parties (id bigint primary key);
create table public.gl_purchase_invoices (id bigint primary key);
create or replace function public.my_organizations() returns setof bigint language sql as $$ select nullif(current_setting('test.org', true), '')::bigint $$;
create or replace function public.is_read_only() returns boolean language sql as $$ select coalesce(current_setting('test.ro', true), 'false') = 'true' $$;
insert into organizations values (1),(2); insert into shops values (10); insert into gl_parties values (5); insert into gl_purchase_invoices values (7);
\i proposals/20261217_purchase_orders.sql
grant all on public.gl_purchase_orders to authenticated; grant usage on schema auth, public to authenticated;
do $$
declare pass int := 0; n int; i bigint;
begin
  set local role authenticated;
  perform set_config('test.org','1',false); perform set_config('test.ro','false',false);
  insert into gl_purchase_orders(organization_id, po_no, po_year, items, total) values (1, 1, 2026, '[{"name":"x","qty":2}]', 10) returning id into i;
  pass := pass+1; raise notice 'PASS 1 insert own org';
  begin insert into gl_purchase_orders(organization_id, po_no, po_year) values (2, 1, 2026); raise notice 'FAIL 2'; exception when others then pass := pass+1; raise notice 'PASS 2 other org refused by RLS'; end;
  begin insert into gl_purchase_orders(organization_id, po_no, po_year) values (1, 1, 2026); raise notice 'FAIL 3'; exception when unique_violation then pass := pass+1; raise notice 'PASS 3 duplicate number refused'; end;
  begin insert into gl_purchase_orders(organization_id, po_no, po_year, status) values (1, 2, 2026, 'bogus'); raise notice 'FAIL 4'; exception when check_violation then pass := pass+1; raise notice 'PASS 4 bad status refused'; end;
  begin insert into gl_purchase_orders(organization_id, po_no, po_year, items) values (1, 3, 2026, '{}'); raise notice 'FAIL 5'; exception when check_violation then pass := pass+1; raise notice 'PASS 5 items must be array'; end;
  begin insert into gl_purchase_orders(organization_id, po_no, po_year, total) values (1, 4, 2026, -1); raise notice 'FAIL 6'; exception when check_violation then pass := pass+1; raise notice 'PASS 6 negative total refused'; end;
  update gl_purchase_orders set status = 'sent' where id = i; get diagnostics n = row_count;
  if n = 1 then pass := pass+1; raise notice 'PASS 7 update allowed'; else raise notice 'FAIL 7'; end if;
  perform set_config('test.ro','true',false);
  begin insert into gl_purchase_orders(organization_id, po_no, po_year) values (1, 5, 2026); raise notice 'FAIL 8'; exception when others then pass := pass+1; raise notice 'PASS 8 read-only blocks insert'; end;
  update gl_purchase_orders set status = 'received' where id = i; get diagnostics n = row_count;
  if n = 0 then pass := pass+1; raise notice 'PASS 9 read-only blocks update (0 rows)'; else raise notice 'FAIL 9'; end if;
  delete from gl_purchase_orders where id = i; get diagnostics n = row_count;
  if n = 0 then pass := pass+1; raise notice 'PASS 10 read-only blocks delete (0 rows)'; else raise notice 'FAIL 10'; end if;
  perform set_config('test.ro','false',false); perform set_config('test.org','2',false);
  select count(*) into n from gl_purchase_orders;
  if n = 0 then pass := pass+1; raise notice 'PASS 11 other org sees nothing'; else raise notice 'FAIL 11'; end if;
  raise notice 'TOTAL PASS %/11', pass;
end $$;
