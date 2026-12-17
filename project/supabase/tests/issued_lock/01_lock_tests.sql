-- محلي فقط: جداول وهمية بالحد الأدنى ثم المقترح ثم الفحوصات.
create table public.organizations (id bigint primary key, name text, legal_name text, tax_number text, country text);
create table public.shops (id bigint primary key, organization_id bigint, shop_name text, commercial_registration text, phone text, email text, address text);
create table public.gl_parties (id bigint primary key, name text, tax_number text, address text, city text, district text, street_name text, building_number text, postal_code text);
create table public.gl_journal_entries (id bigint primary key, status text default 'posted');
create table public.gl_journal_lines (id bigint generated always as identity primary key, entry_id bigint references public.gl_journal_entries(id) on delete cascade, debit numeric default 0, credit numeric default 0);
create table public.gl_pos_shifts (id bigint primary key, sales_entry_id bigint);
create table public.gl_sales_invoices (id bigint generated always as identity primary key, organization_id bigint, branch_id bigint, party_id bigint, customer_name text, status text default 'posted', items jsonb default '[]', total numeric, paid_amount numeric default 0, notes text, entry_id bigint, end_customer_id bigint, created_at timestamptz default now());
create table public.gl_sales_returns (id bigint generated always as identity primary key, organization_id bigint, branch_id bigint, party_id bigint, customer_name text, status text default 'posted', items jsonb default '[]', total numeric, entry_id bigint, created_at timestamptz default now());
insert into organizations values (1, 'محور', 'شركة محور المحدودة', '300000000000003', 'SA');
insert into shops values (5, 1, 'فرع الرياض', '1010', '0500', 'a@b.c', 'الرياض');
insert into gl_parties values (9, 'عميل أ', '311111111111113', 'جدة', 'جدة', 'الحمراء', 'شارع 1', '12', '23000');
insert into gl_journal_entries values (100), (101), (102), (103), (104);
insert into gl_journal_lines(entry_id, debit) values (100, 10), (101, 5), (102, 7), (103, 3), (104, 1);
insert into gl_pos_shifts values (1, 101);
\i proposals/20261218_issued_documents_lock.sql
do $$
declare pass int := 0; i bigint; i2 bigint; r bigint; s jsonb; n int; l bigint;
begin
  insert into gl_sales_invoices(organization_id, branch_id, party_id, customer_name, items, total, notes, entry_id)
    values (1, 5, 9, 'x', '[{"description":"a","qty":2,"unit_price":10,"unit_cost":0}]', 20, 'ملاحظة', 100) returning id into i;
  select issue_snapshot into s from gl_sales_invoices where id = i;
  if (select issued_at is not null from gl_sales_invoices where id = i) and s->'seller'->>'name' = 'شركة محور المحدودة' and s->'seller'->>'tax_number' = '300000000000003' and s->'buyer'->>'tax_number' = '311111111111113' and s->'buyer'->>'name' = 'عميل أ'
    then pass := pass+1; raise notice 'PASS 1 stamp + server snapshot (legal name, seller/buyer tax no.)'; else raise notice 'FAIL 1 %', s; end if;
  insert into gl_sales_invoices(organization_id, branch_id, customer_name, items, total, issue_snapshot) values (1, 5, 'forge', '[]', 1, '{"seller":{"name":"مزوّر"}}') returning id into i2;
  if (select issue_snapshot->'seller'->>'name' from gl_sales_invoices where id = i2) = 'شركة محور المحدودة' then pass := pass+1; raise notice 'PASS 2 client-supplied snapshot overwritten'; else raise notice 'FAIL 2'; end if;
  begin delete from gl_sales_invoices where id = i; raise notice 'FAIL 3'; exception when check_violation then pass := pass+1; raise notice 'PASS 3 delete issued invoice blocked'; end;
  begin update gl_sales_invoices set total = 1 where id = i; raise notice 'FAIL 4'; exception when check_violation then pass := pass+1; raise notice 'PASS 4 edit total blocked'; end;
  begin update gl_sales_invoices set notes = 'x' where id = i; raise notice 'FAIL 5'; exception when check_violation then pass := pass+1; raise notice 'PASS 5 edit notes blocked'; end;
  begin update gl_sales_invoices set status = 'void' where id = i; raise notice 'FAIL 6'; exception when check_violation then pass := pass+1; raise notice 'PASS 6 posted→void blocked'; end;
  begin update gl_sales_invoices set issue_snapshot = '{}' where id = i; raise notice 'FAIL 7'; exception when check_violation then pass := pass+1; raise notice 'PASS 7 snapshot immutable'; end;
  update gl_sales_invoices set end_customer_id = 3 where id = i; pass := pass+1; raise notice 'PASS 8 end_customer_id allowed';
  update gl_sales_invoices set items = '[{"description":"a","qty":2,"unit_price":10,"unit_cost":4.5}]' where id = i; pass := pass+1; raise notice 'PASS 9 unit_cost snapshot allowed';
  begin update gl_sales_invoices set items = '[{"description":"a","qty":3,"unit_price":10,"unit_cost":4.5}]' where id = i; raise notice 'FAIL 10'; exception when check_violation then pass := pass+1; raise notice 'PASS 10 qty edit blocked'; end;
  begin update gl_sales_invoices set items = '[]' where id = i; raise notice 'FAIL 11'; exception when check_violation then pass := pass+1; raise notice 'PASS 11 removing lines blocked'; end;
  insert into gl_sales_invoices(organization_id, branch_id, status, total) values (1, 5, 'draft', 1) returning id into l;
  update gl_sales_invoices set total = 2 where id = l; delete from gl_sales_invoices where id = l; pass := pass+1; raise notice 'PASS 12 non-posted rows stay editable/deletable';
  begin delete from gl_journal_entries where id = 100; raise notice 'FAIL 13'; exception when check_violation then pass := pass+1; raise notice 'PASS 13 entry of issued invoice cannot be deleted'; end;
  begin update gl_journal_lines set debit = 99 where entry_id = 100; raise notice 'FAIL 14'; exception when check_violation then pass := pass+1; raise notice 'PASS 14 lines of issued entry cannot be updated'; end;
  begin delete from gl_journal_lines where entry_id = 100; raise notice 'FAIL 15'; exception when check_violation then pass := pass+1; raise notice 'PASS 15 lines of issued entry cannot be deleted'; end;
  insert into gl_journal_lines(entry_id, debit) values (100, 0); pass := pass+1; raise notice 'PASS 16 inserting lines still allowed';
  delete from gl_journal_entries where id = 104; pass := pass+1; raise notice 'PASS 17 unrelated entry deletable';
  insert into gl_sales_invoices(organization_id, branch_id, total, entry_id) values (1, 5, 5, 101);
  update gl_journal_lines set debit = debit + 1 where entry_id = 101; pass := pass+1; raise notice 'PASS 18 POS shared shift entry lines remain updatable';
  insert into gl_sales_returns(organization_id, branch_id, party_id, total, entry_id) values (1, 5, 9, 5, 102) returning id into r;
  if (select issue_snapshot->'buyer'->>'name' from gl_sales_returns where id = r) = 'عميل أ' then pass := pass+1; raise notice 'PASS 19 credit note stamped'; else raise notice 'FAIL 19'; end if;
  begin delete from gl_sales_returns where id = r; raise notice 'FAIL 20'; exception when check_violation then pass := pass+1; raise notice 'PASS 20 credit note cannot be deleted'; end;
  begin update gl_sales_returns set total = 1 where id = r; raise notice 'FAIL 21'; exception when check_violation then pass := pass+1; raise notice 'PASS 21 credit note cannot be edited'; end;
  begin delete from gl_journal_entries where id = 102; raise notice 'FAIL 22'; exception when check_violation then pass := pass+1; raise notice 'PASS 22 entry of credit note cannot be deleted'; end;
  perform set_config('app.allow_issued_edit', 'on', true);
  delete from gl_sales_returns where id = r; delete from gl_sales_invoices where id = i; delete from gl_journal_entries where id = 100;
  select count(*) into n from gl_sales_invoices where id = i;
  if n = 0 then pass := pass+1; raise notice 'PASS 23 explicit bypass (trial reset) can delete'; else raise notice 'FAIL 23'; end if;
  raise notice 'TOTAL PASS %/23', pass;
end $$;
