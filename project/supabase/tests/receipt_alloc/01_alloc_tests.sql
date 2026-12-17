-- محلي فقط: جداول وهمية بالحد الأدنى ثم المقترح ثم الفحوصات.
do $$ begin begin create role authenticated nologin; exception when duplicate_object then null; end; end $$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.organizations (id bigint primary key);
create table public.gl_parties (id bigint primary key, organization_id bigint, account_id bigint);
create table public.gl_journal_entries (id bigint primary key, organization_id bigint, entry_type text, status text, reversed_by bigint);
create table public.gl_journal_lines (id bigint generated always as identity primary key, entry_id bigint, account_id bigint, debit numeric default 0, credit numeric default 0);
create table public.gl_sales_invoices (id bigint primary key, organization_id bigint, party_id bigint, status text, total numeric, paid_amount numeric default 0);
create or replace function public.my_organizations() returns setof bigint language sql as $$ select nullif(current_setting('test.org', true), '')::bigint $$;
create or replace function public.is_read_only() returns boolean language sql as $$ select coalesce(current_setting('test.ro', true), 'false') = 'true' $$;
insert into organizations values (1),(2);
insert into gl_parties values (5,1,500),(6,1,600);
insert into gl_journal_entries values (100,1,'receipt','posted',null),(101,1,'receipt','posted',101),(102,1,'sales','posted',null),(103,2,'receipt','posted',null);
insert into gl_journal_lines(entry_id, account_id, debit, credit) values (100,500,0,1000),(100,111,1000,0),(101,500,0,50),(102,500,300,0),(103,500,0,10);
insert into gl_sales_invoices values (7,1,5,'posted',800,100),(8,1,5,'posted',600,0),(9,1,6,'posted',100,0),(10,1,5,'draft',100,0),(11,2,5,'posted',100,0);
\i proposals/20261217_receipt_allocations.sql
grant select on public.gl_receipt_allocations to authenticated; grant usage on schema auth, public to authenticated;
do $$
declare pass int := 0; n numeric; a1 bigint; a2 bigint;
begin
  set local role authenticated;
  perform set_config('test.uid','11111111-1111-1111-1111-111111111111',false);
  perform set_config('test.org','1',false); perform set_config('test.ro','false',false);
  a1 := allocate_receipt(1,100,7,600); pass := pass+1; raise notice 'PASS 1 allocate 600 of 1000 to invoice 7 (outstanding 700)';
  begin perform allocate_receipt(1,100,7,200); raise notice 'FAIL 2'; exception when others then pass := pass+1; raise notice 'PASS 2 over invoice outstanding refused (700-600=100)'; end;
  begin perform allocate_receipt(1,100,8,500); raise notice 'FAIL 3'; exception when others then pass := pass+1; raise notice 'PASS 3 over receipt remainder refused (400 left)'; end;
  begin perform allocate_receipt(1,100,9,1); raise notice 'FAIL 5'; exception when others then pass := pass+1; raise notice 'PASS 5 other customer invoice refused (receipt credits another customer)'; end;
  a2 := allocate_receipt(1,100,8,400); pass := pass+1; raise notice 'PASS 4 exact remainder allocated';
  begin perform allocate_receipt(1,101,8,10); raise notice 'FAIL 6'; exception when others then pass := pass+1; raise notice 'PASS 6 reversed receipt refused'; end;
  begin perform allocate_receipt(1,102,7,10); raise notice 'FAIL 7'; exception when others then pass := pass+1; raise notice 'PASS 7 non-receipt entry refused'; end;
  begin perform allocate_receipt(1,100,10,1); raise notice 'FAIL 8'; exception when others then pass := pass+1; raise notice 'PASS 8 draft invoice refused'; end;
  begin perform allocate_receipt(1,100,7,0); raise notice 'FAIL 9'; exception when others then pass := pass+1; raise notice 'PASS 9 zero amount refused'; end;
  begin perform allocate_receipt(2,103,11,5); raise notice 'FAIL 10'; exception when others then pass := pass+1; raise notice 'PASS 10 other org refused'; end;
  perform void_receipt_allocation(a2);
  select coalesce(sum(amount),0) into n from gl_receipt_allocations where entry_id = 100 and not voided;
  if n = 600 then pass := pass+1; raise notice 'PASS 11 void frees the amount'; else raise notice 'FAIL 11 %', n; end if;
  perform allocate_receipt(1,100,8,400); pass := pass+1; raise notice 'PASS 12 re-allocate after void';
  perform set_config('test.ro','true',false);
  begin perform allocate_receipt(1,100,8,1); raise notice 'FAIL 13'; exception when others then pass := pass+1; raise notice 'PASS 13 read-only refused'; end;
  begin perform void_receipt_allocation(a1); raise notice 'FAIL 14'; exception when others then pass := pass+1; raise notice 'PASS 14 read-only void refused'; end;
  perform set_config('test.ro','false',false);
  begin insert into gl_receipt_allocations(organization_id, entry_id, invoice_id, party_id, amount) values (1,100,7,5,1); raise notice 'FAIL 15'; exception when others then pass := pass+1; raise notice 'PASS 15 direct insert denied'; end;
  perform set_config('test.org','2',false);
  select count(*) into n from gl_receipt_allocations;
  if n = 0 then pass := pass+1; raise notice 'PASS 16 other org sees nothing'; else raise notice 'FAIL 16'; end if;
  begin perform void_receipt_allocation(a1); raise notice 'FAIL 17'; exception when others then pass := pass+1; raise notice 'PASS 17 other org cannot void'; end;
  raise notice 'TOTAL PASS %/17', pass;
end $$;
