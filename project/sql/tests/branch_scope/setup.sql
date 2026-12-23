create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
end $$;
grant usage on schema public, auth to authenticated, anon;

create table organizations(id bigint primary key, name text);
create table shops(id bigint primary key, owner_id uuid, organization_id bigint, shop_name text);
create table profiles(id uuid primary key, role text, is_admin boolean default false, store_id bigint, read_only boolean default false);
create table user_branches(user_id uuid, branch_id bigint);
create table organization_members(id serial primary key, user_id uuid, organization_id bigint, role text);

create or replace function public.is_admin() returns boolean language sql security definer set search_path to 'public' as $$ select coalesce((select is_admin from public.profiles where id = auth.uid()), false); $$;
create or replace function public.my_organizations() returns setof bigint language sql stable security definer set search_path to 'public' as $$
  with me as (select coalesce(is_admin,false) as adm, role, store_id from profiles where id = auth.uid())
  select o.id::bigint from organizations o, me where me.adm or me.role = 'admin'
  union
  select distinct s.organization_id::bigint from shops s
  where s.organization_id is not null and (
    s.owner_id = auth.uid()
    or s.id in (select branch_id from user_branches where user_id = auth.uid())
    or s.id = (select store_id from profiles where id = auth.uid())
    or s.organization_id in (select organization_id from organization_members where user_id = auth.uid())
  )
$$;
grant execute on function public.is_admin(), public.my_organizations() to authenticated;

-- جداول بنفس أسماء الحقيقية (أعمدة مختصرة) + سياسة المنشأة الحالية
do $$ declare t text; begin
  foreach t in array array['gl_sales_invoices','gl_sales_invoice_drafts','gl_sales_returns','gl_sales_quotations','gl_sales_debit_notes','gl_delivery_notes','gl_purchase_invoices','gl_purchase_orders','gl_purchase_returns','gl_landed_costs','gl_supplier_payments','gl_pos_shifts','gl_pos_parked','gl_treasuries','gl_stock_moves','warehouses','gl_journal_entries'] loop
    execute format('create table public.%I (id bigserial primary key, organization_id bigint not null, branch_id bigint, label text)', t);
  end loop;
  foreach t in array array['gl_sales_invoices','gl_sales_invoice_drafts','gl_sales_returns','gl_sales_quotations','gl_sales_debit_notes','gl_delivery_notes','gl_purchase_invoices','gl_purchase_orders','gl_purchase_returns','gl_landed_costs','gl_supplier_payments','gl_pos_shifts','gl_pos_parked','gl_treasuries','gl_stock_moves','warehouses','gl_journal_entries'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy org_all on public.%I for all to authenticated using (organization_id in (select public.my_organizations())) with check (organization_id in (select public.my_organizations()))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant usage, select on sequence public.%I_id_seq to authenticated', t);
  end loop;
end $$;
create table gl_journal_lines(id bigserial primary key, entry_id bigint references gl_journal_entries(id), branch_id bigint, amount numeric);
alter table gl_journal_lines enable row level security;
create policy lines_all on gl_journal_lines for all to authenticated using (entry_id in (select id from gl_journal_entries where organization_id in (select public.my_organizations()))) with check (entry_id in (select id from gl_journal_entries where organization_id in (select public.my_organizations())));
grant select, insert, update, delete on gl_journal_lines to authenticated; grant usage, select on sequence gl_journal_lines_id_seq to authenticated;

-- دالة ترحيل SECURITY DEFINER تشبه الحقيقية (تتجاوز RLS)
create or replace function public.post_inv(p_org bigint, p_branch bigint) returns bigint language plpgsql security definer set search_path to 'public' as $$
declare v bigint; e bigint;
begin
  insert into gl_sales_invoices(organization_id, branch_id, label) values (p_org, p_branch, 'inv') returning id into v;
  insert into gl_journal_entries(organization_id, branch_id, label) values (p_org, p_branch, 'je') returning id into e;
  insert into gl_journal_lines(entry_id, branch_id, amount) values (e, p_branch, 100), (e, p_branch, -100);
  return v;
end $$;
grant execute on function public.post_inv(bigint,bigint) to authenticated;
create or replace function public.post_unbranched(p_org bigint) returns bigint language plpgsql security definer set search_path to 'public' as $$
declare e bigint; begin insert into gl_journal_entries(organization_id, branch_id, label) values (p_org, null, 'general') returning id into e; insert into gl_journal_lines(entry_id, branch_id, amount) values (e, null, 5); return e; end $$;
grant execute on function public.post_unbranched(bigint) to authenticated;

-- بيانات: منشأة 1 بثلاثة فروع (1,2,3)، منشأة 2 بفرع 4
insert into organizations values (1,'org1'),(2,'org2');
insert into shops values (1,'00000000-0000-0000-0000-0000000000a1',1,'b1'),(2,'00000000-0000-0000-0000-0000000000a1',1,'b2'),(3,'00000000-0000-0000-0000-0000000000a1',1,'b3'),(4,'00000000-0000-0000-0000-0000000000b1',2,'b4');
insert into profiles values
 ('00000000-0000-0000-0000-0000000000a1','shop_owner',false,1,false),   -- owner
 ('00000000-0000-0000-0000-0000000000a2','admin',true,null,false),       -- platform admin
 ('00000000-0000-0000-0000-0000000000a3','employee',false,1,false),      -- group employee (org member)
 ('00000000-0000-0000-0000-0000000000a4','employee',false,1,false),      -- branch employee b1
 ('00000000-0000-0000-0000-0000000000a5','employee',false,1,false),      -- multi-branch employee b1,b2
 ('00000000-0000-0000-0000-0000000000a6','employee',false,null,false),   -- employee no branch
 ('00000000-0000-0000-0000-0000000000a7','manager',false,2,false),       -- other role (unrestricted)
 ('00000000-0000-0000-0000-0000000000b1','shop_owner',false,4,false);    -- other org owner
insert into organization_members(user_id, organization_id, role) values ('00000000-0000-0000-0000-0000000000a3',1,'admin');
insert into user_branches values ('00000000-0000-0000-0000-0000000000a4',1),('00000000-0000-0000-0000-0000000000a5',1),('00000000-0000-0000-0000-0000000000a5',2),('00000000-0000-0000-0000-0000000000a7',2);
-- بيانات قائمة قبل العزل (كتبها النظام: uid=null)
select post_inv(1,1), post_inv(1,2), post_inv(1,3), post_inv(2,4), post_unbranched(1);
insert into gl_treasuries(organization_id,branch_id,label) values (1,1,'t1'),(1,2,'t2'),(1,3,'t3');
insert into gl_stock_moves(organization_id,branch_id,label) values (1,1,'m1'),(1,2,'m2');
insert into warehouses(organization_id,branch_id,label) values (1,1,'w1'),(1,2,'w2'),(1,3,'w3');
