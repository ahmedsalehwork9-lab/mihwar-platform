create table public.organizations (id bigint primary key, name text, legal_name text, tax_number text, country text);
create table public.shops (id bigint primary key, organization_id bigint, shop_name text, commercial_registration text, phone text, email text, address text);
create table public.gl_parties (id bigint primary key, name text, tax_number text, address text, city text, district text, street_name text, building_number text, postal_code text);
create table public.gl_sales_invoices (id bigint generated always as identity primary key, organization_id bigint, branch_id bigint, party_id bigint, customer_name text, status text default 'posted', items jsonb default '[]', total numeric, created_at timestamptz default now(), issued_at timestamptz, issue_snapshot jsonb);
create table public.gl_sales_returns (like public.gl_sales_invoices including defaults);
-- مبسّط لعزل البوابة: ختم اللقطة كما في المقترح السابق
create function public._issue_snapshot(p_org bigint, p_branch bigint, p_party bigint, p_customer text) returns jsonb language plpgsql stable as $$
declare o record; s record; p record;
begin
  select name, legal_name, tax_number, country into o from organizations where id = p_org;
  select shop_name, address into s from shops where id = p_branch;
  select name, tax_number, address, city into p from gl_parties where id = p_party;
  return jsonb_build_object('seller', jsonb_build_object('name', coalesce(nullif(o.legal_name,''), nullif(o.name,''), s.shop_name), 'tax_number', o.tax_number, 'country', o.country, 'address', s.address),
    'buyer', jsonb_build_object('name', coalesce(p.name, nullif(p_customer,'')), 'tax_number', p.tax_number, 'address', p.address, 'city', p.city));
end $$;
create function public.trg_issue_stamp() returns trigger language plpgsql as $$ begin new.issue_snapshot := public._issue_snapshot(new.organization_id, new.branch_id, new.party_id, new.customer_name); return new; end $$;
create trigger trg_issue_stamp before insert on gl_sales_invoices for each row execute function trg_issue_stamp();
create trigger trg_issue_stamp before insert on gl_sales_returns for each row execute function trg_issue_stamp();
insert into organizations values (1,'محور','شركة محور','300000000000003','SA'),(2,'بلا رقم','شركة بلا رقم',null,'SA'),(3,'Latin','Latin Co','300000000000003','SA'),(4,'مصر','شركة مصر',null,'EG'),(5,'رقم خاطئ','شركة','123','SA');
insert into shops values (11,1,'فرع',null,null,null,'الرياض'),(12,1,'فرع بلا عنوان',null,null,null,null),(14,4,'م',null,null,null,null);
insert into gl_parties values (21,'عميل كامل','311111111111113','جدة','جدة',null,null,null,null),(22,'عميل بلا عنوان','311111111111113',null,null,null,null,null,null),(23,'عميل رقم خاطئ','999','x','x',null,null,null,null),(24,'فرد',null,null,null,null,null,null,null);
\i proposals/20261219_issue_gate.sql
do $$
declare pass int := 0;
begin
  -- 1 مبسّطة سليمة
  insert into gl_sales_invoices(organization_id, branch_id, customer_name, total) values (1, 11, 'x', 1); pass := pass+1; raise notice 'PASS 1 simplified OK';
  -- 2 بائع بلا رقم
  begin insert into gl_sales_invoices(organization_id, branch_id, total) values (2, 11, 1); raise notice 'FAIL 2'; exception when check_violation then pass := pass+1; raise notice 'PASS 2 seller without VAT blocked'; end;
  -- 3 اسم لاتيني
  begin insert into gl_sales_invoices(organization_id, branch_id, total) values (3, 11, 1); raise notice 'FAIL 3'; exception when check_violation then pass := pass+1; raise notice 'PASS 3 non-Arabic seller name blocked'; end;
  -- 4 رقم بائع خاطئ
  begin insert into gl_sales_invoices(organization_id, branch_id, total) values (5, 11, 1); raise notice 'FAIL 4'; exception when check_violation then pass := pass+1; raise notice 'PASS 4 invalid seller VAT blocked'; end;
  -- 5 مصر لا تتأثر
  insert into gl_sales_invoices(organization_id, branch_id, total) values (4, 14, 1); pass := pass+1; raise notice 'PASS 5 non-SA unaffected';
  -- 6 قياسية كاملة
  insert into gl_sales_invoices(organization_id, branch_id, party_id, total) values (1, 11, 21, 1); pass := pass+1; raise notice 'PASS 6 complete standard OK';
  -- 7 قياسية بلا عنوان مشتري
  begin insert into gl_sales_invoices(organization_id, branch_id, party_id, total) values (1, 11, 22, 1); raise notice 'FAIL 7'; exception when check_violation then pass := pass+1; raise notice 'PASS 7 standard without buyer address blocked'; end;
  -- 8 رقم مشتري خاطئ
  begin insert into gl_sales_invoices(organization_id, branch_id, party_id, total) values (1, 11, 23, 1); raise notice 'FAIL 8'; exception when check_violation then pass := pass+1; raise notice 'PASS 8 invalid buyer VAT blocked'; end;
  -- 9 قياسية بلا عنوان بائع
  begin insert into gl_sales_invoices(organization_id, branch_id, party_id, total) values (1, 12, 21, 1); raise notice 'FAIL 9'; exception when check_violation then pass := pass+1; raise notice 'PASS 9 standard without seller address blocked'; end;
  -- 10 فرد بلا رقم ضريبي بلا عنوان = مبسّطة OK
  insert into gl_sales_invoices(organization_id, branch_id, party_id, total) values (1, 12, 24, 1); pass := pass+1; raise notice 'PASS 10 simplified without addresses OK';
  -- 11 مسودة لا تُفحص
  insert into gl_sales_invoices(organization_id, branch_id, status, total) values (2, 11, 'draft', 1); pass := pass+1; raise notice 'PASS 11 draft not gated';
  -- 12 المرتجعات
  begin insert into gl_sales_returns(organization_id, branch_id, total) values (2, 11, 1); raise notice 'FAIL 12'; exception when check_violation then pass := pass+1; raise notice 'PASS 12 returns gated too'; end;
  raise notice 'TOTAL PASS %/12', pass;
end $$;
