-- محلي فقط: جداول وهمية بالحد الأدنى + مقترح القفل + مقترح الإشعار المدين ثم الفحوصات.
do $$ begin begin create role authenticated nologin; exception when duplicate_object then null; end; begin create role anon nologin; exception when duplicate_object then null; end; end $$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.organizations (id bigint primary key, name text, legal_name text, tax_number text, country text);
create table public.shops (id bigint primary key, organization_id bigint, shop_name text, commercial_registration text, phone text, email text, address text);
create table public.gl_parties (id bigint primary key, organization_id bigint, name text, account_id bigint, tax_number text, address text, city text, district text, street_name text, building_number text, postal_code text);
create table public.gl_accounts (id bigint primary key, organization_id bigint, is_group boolean default false, is_active boolean default true);
create table public.gl_journal_entries (id bigint generated always as identity primary key, organization_id bigint, entry_no int, entry_year int, date date, description text, branch_id bigint, status text default 'posted', entry_type text, notes text);
create table public.gl_journal_lines (id bigint generated always as identity primary key, entry_id bigint references public.gl_journal_entries(id) on delete cascade, account_id bigint, debit numeric default 0, credit numeric default 0, branch_id bigint, party_id bigint);
create table public.gl_pos_shifts (id bigint primary key, sales_entry_id bigint);
create table public.gl_sales_invoices (id bigint generated always as identity primary key, organization_id bigint, branch_id bigint, party_id bigint, customer_name text, status text default 'posted', items jsonb default '[]', total numeric, paid_amount numeric default 0, notes text, entry_id bigint, end_customer_id bigint, created_at timestamptz default now(), date date, invoice_no bigint, invoice_year int, tax_rate numeric default 15);
create table public.gl_sales_returns (id bigint generated always as identity primary key, organization_id bigint, branch_id bigint, party_id bigint, customer_name text, status text default 'posted', items jsonb default '[]', total numeric, entry_id bigint, created_at timestamptz default now());
create function public.my_organizations() returns setof bigint language sql as $$ select nullif(current_setting('test.org', true), '')::bigint $$;
create function public.is_read_only() returns boolean language sql as $$ select coalesce(current_setting('test.ro', true), 'false') = 'true' $$;
create function public.can_access_branch(b integer) returns boolean language sql as $$ select b <> 99 $$;
create function public.resolve_account(o bigint, b bigint, k text) returns bigint language sql as $$ select case when k='output_vat' then 400::bigint end $$;
insert into organizations values (1,'محور','شركة محور','300000000000003','SA');
insert into shops values (5,1,'فرع',null,null,null,'الرياض'),(99,1,'ممنوع',null,null,null,'جدة');
insert into gl_parties values (9,1,'عميل أ',500,'311111111111113','جدة','جدة',null,null,null,null),(10,1,'عميل بلا حساب',null,null,null,null,null,null,null,null);
insert into gl_accounts(id,organization_id,is_group,is_active) values (500,1,false,true),(300,1,false,true),(400,1,false,true),(111,1,false,true),(600,1,true,true),(700,1,false,false);
insert into gl_journal_entries(id, organization_id, entry_no, entry_year, date, entry_type) overriding system value values (100,1,1,2026,'2026-12-01','sales');
\i proposals/20261218_issued_documents_lock.sql
\i proposals/20261219_issue_gate.sql
\i proposals/20261219_sales_debit_notes.sql
grant select on public.gl_journal_lines, public.gl_journal_entries to authenticated; grant select on public.gl_sales_debit_notes to authenticated; grant usage on schema auth, public to authenticated;
insert into gl_sales_invoices(organization_id, branch_id, party_id, customer_name, total, entry_id, date, invoice_no, invoice_year, tax_rate) values (1,5,9,'عميل أ',115,100,'2026-12-01',7,2026,15);
insert into gl_sales_invoices(organization_id, branch_id, party_id, customer_name, total, date, invoice_no, invoice_year, tax_rate, status) values (1,5,9,'مسودة',1,'2026-12-01',8,2026,15,'draft');
insert into gl_sales_invoices(organization_id, branch_id, party_id, customer_name, total, date, invoice_no, invoice_year, tax_rate) values (1,5,10,'بلا حساب',1,'2026-12-01',9,2026,15),(1,99,9,'فرع ممنوع',1,'2026-12-01',10,2026,15);
do $$
declare pass int := 0; r jsonb; r2 jsonb; n int; s numeric; d numeric; c numeric; k uuid := gen_random_uuid(); inv bigint;
  items jsonb := '[{"description":"رسوم إضافية","qty":2,"unit_price":50}]';
begin
  select id into inv from gl_sales_invoices where invoice_no=7;
  set local role authenticated;
  perform set_config('test.uid','11111111-1111-1111-1111-111111111111',false); perform set_config('test.org','1',false); perform set_config('test.ro','false',false);
  r := post_sales_debit_note(1, jsonb_build_object('idempotency_key',k,'original_invoice_id',inv,'date','2026-12-10','reason','تصحيح سعر','items',items,'revenue_account_id',300));
  if (r->>'total')::numeric = 115 and (r->>'tax')::numeric = 15 and (r->>'debit_no')::int = 1 then pass := pass+1; raise notice 'PASS 1 credit-mode debit note: sub 100 + VAT 15 = 115, no. 1'; else raise notice 'FAIL 1 %', r; end if;
  select sum(debit), sum(credit) into d, c from gl_journal_lines where entry_id = (r->>'entry_id')::bigint;
  if d = 115 and c = 115 and (select debit from gl_journal_lines where entry_id=(r->>'entry_id')::bigint and account_id=500) = 115 and (select party_id from gl_journal_lines where entry_id=(r->>'entry_id')::bigint and account_id=500) = 9
    then pass := pass+1; raise notice 'PASS 2 entry balanced: Dr customer 115 (party linked) = Cr revenue 100 + VAT 15'; else raise notice 'FAIL 2'; end if;
  r2 := post_sales_debit_note(1, jsonb_build_object('idempotency_key',k,'original_invoice_id',inv,'date','2026-12-10','reason','تصحيح سعر','items',items,'revenue_account_id',300));
  if (r2->>'duplicate')::boolean and (r2->>'id') = (r->>'id') and (select count(*) from gl_sales_debit_notes) = 1 then pass := pass+1; raise notice 'PASS 3 idempotent retry returns same note'; else raise notice 'FAIL 3'; end if;
  r2 := post_sales_debit_note(1, jsonb_build_object('idempotency_key',gen_random_uuid(),'original_invoice_id',inv,'date','2026-12-11','reason','x رسوم','items',items,'revenue_account_id',300,'mode','cash','cash_account_id',111));
  if (r2->>'debit_no')::int = 2 and (select debit from gl_journal_lines where entry_id=(r2->>'entry_id')::bigint and account_id=111) = 115 then pass := pass+1; raise notice 'PASS 4 cash-mode: sequence 2, Dr cash'; else raise notice 'FAIL 4 %', r2; end if;
  if (select issued_at is not null and issue_snapshot->'seller'->>'tax_number' = '300000000000003' from gl_sales_debit_notes where id=(r->>'id')::bigint) then pass := pass+1; raise notice 'PASS 5 issue stamp + seller snapshot'; else raise notice 'FAIL 5'; end if;
  begin perform post_sales_debit_note(1, jsonb_build_object('idempotency_key',gen_random_uuid(),'original_invoice_id',inv,'date','2026-12-10','reason','','items',items,'revenue_account_id',300)); raise notice 'FAIL 6'; exception when others then pass := pass+1; raise notice 'PASS 6 reason required'; end;
  begin perform post_sales_debit_note(1, jsonb_build_object('idempotency_key',gen_random_uuid(),'original_invoice_id',inv,'date','2026-11-30','reason','سبب','items',items,'revenue_account_id',300)); raise notice 'FAIL 7'; exception when others then pass := pass+1; raise notice 'PASS 7 date before invoice blocked'; end;
  begin perform post_sales_debit_note(1, jsonb_build_object('idempotency_key',gen_random_uuid(),'original_invoice_id',(select id from gl_sales_invoices where invoice_no=8),'date','2026-12-10','reason','سبب','items',items,'revenue_account_id',300)); raise notice 'FAIL 8'; exception when others then pass := pass+1; raise notice 'PASS 8 non-issued invoice blocked'; end;
  begin perform post_sales_debit_note(1, jsonb_build_object('idempotency_key',gen_random_uuid(),'original_invoice_id',(select id from gl_sales_invoices where invoice_no=9),'date','2026-12-10','reason','سبب','items',items,'revenue_account_id',300)); raise notice 'FAIL 9'; exception when others then pass := pass+1; raise notice 'PASS 9 customer without receivable account blocked (credit mode)'; end;
  begin perform post_sales_debit_note(1, jsonb_build_object('idempotency_key',gen_random_uuid(),'original_invoice_id',(select id from gl_sales_invoices where invoice_no=10),'date','2026-12-10','reason','سبب','items',items,'revenue_account_id',300)); raise notice 'FAIL 10'; exception when others then pass := pass+1; raise notice 'PASS 10 branch access enforced'; end;
  begin perform post_sales_debit_note(1, jsonb_build_object('idempotency_key',gen_random_uuid(),'original_invoice_id',inv,'date','2026-12-10','reason','سبب','items','[{"description":"x","qty":1,"unit_price":-5}]'::jsonb,'revenue_account_id',300)); raise notice 'FAIL 11'; exception when others then pass := pass+1; raise notice 'PASS 11 non-positive line blocked'; end;
  begin perform post_sales_debit_note(1, jsonb_build_object('idempotency_key',gen_random_uuid(),'original_invoice_id',inv,'date','2026-12-10','reason','سبب','items',items,'revenue_account_id',700)); raise notice 'FAIL 12'; exception when others then pass := pass+1; raise notice 'PASS 12 inactive/invalid account blocked'; end;
  perform set_config('test.org','2',false);
  begin perform post_sales_debit_note(1, jsonb_build_object('idempotency_key',gen_random_uuid(),'original_invoice_id',inv,'date','2026-12-10','reason','سبب','items',items,'revenue_account_id',300)); raise notice 'FAIL 13'; exception when others then pass := pass+1; raise notice 'PASS 13 other organization denied'; end;
  perform set_config('test.org','1',false); perform set_config('test.ro','true',false);
  begin perform post_sales_debit_note(1, jsonb_build_object('idempotency_key',gen_random_uuid(),'original_invoice_id',inv,'date','2026-12-10','reason','سبب','items',items,'revenue_account_id',300)); raise notice 'FAIL 14'; exception when others then pass := pass+1; raise notice 'PASS 14 read-only account blocked'; end;
  perform set_config('test.ro','false',false);
  begin insert into gl_sales_debit_notes(organization_id, debit_no, debit_year, date, original_invoice_id, original_invoice_no, original_invoice_year, total, subtotal, reason, mode) values (1,50,2026,'2026-12-10',inv,7,2026,1,1,'abc','credit'); raise notice 'FAIL 15'; exception when others then pass := pass+1; raise notice 'PASS 15 direct insert denied for authenticated'; end;
  begin delete from gl_sales_debit_notes; raise notice 'FAIL 16'; exception when others then pass := pass+1; raise notice 'PASS 16 direct delete denied'; end;
  reset role;
  begin update gl_sales_debit_notes set total = 1 where id=(r->>'id')::bigint; raise notice 'FAIL 17'; exception when check_violation then pass := pass+1; raise notice 'PASS 17 issued debit note cannot be edited'; end;
  begin delete from gl_sales_debit_notes where id=(r->>'id')::bigint; raise notice 'FAIL 18'; exception when check_violation then pass := pass+1; raise notice 'PASS 18 issued debit note cannot be deleted'; end;
  begin delete from gl_journal_entries where id=(r->>'entry_id')::bigint; raise notice 'FAIL 19'; exception when check_violation then pass := pass+1; raise notice 'PASS 19 its journal entry is protected'; end;
  begin update gl_journal_lines set debit = 1 where entry_id=(r->>'entry_id')::bigint and account_id=500; raise notice 'FAIL 20'; exception when check_violation then pass := pass+1; raise notice 'PASS 20 its journal lines are protected'; end;
  perform set_config('app.allow_issued_edit','on',true);
  delete from gl_sales_invoices where id = inv; select count(*) into n from gl_sales_debit_notes;
  if n = 0 then pass := pass+1; raise notice 'PASS 21 trial-reset bypass: invoice delete cascades debit notes'; else raise notice 'FAIL 21 %', n; end if;
  raise notice 'TOTAL PASS %/21', pass;
end $$;
