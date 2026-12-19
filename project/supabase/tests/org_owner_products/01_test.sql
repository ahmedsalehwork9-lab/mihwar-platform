do $$ begin if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if; end $$;
create schema if not exists auth; create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid',true),'')::uuid $$;
create schema if not exists public;
create table organizations(id int primary key, owner_id uuid);
create table shops(id int primary key, organization_id int, owner_id uuid);
create table products(id int primary key, shop_id int, quantity numeric);
alter table products enable row level security; alter table products force row level security;
grant select,update on products to authenticated; grant select on organizations, shops to authenticated;
create policy "Users can update own shop products" on products for update using (shop_id in (select id from shops where owner_id=auth.uid()));
create policy sel on products for select using (true);
insert into organizations values (1,'00000000-0000-0000-0000-0000000000a1'),(2,'00000000-0000-0000-0000-0000000000a2');
insert into shops values (73,1,'00000000-0000-0000-0000-0000000000b1'),(90,2,'00000000-0000-0000-0000-0000000000b2');
insert into products values (5646,73,0),(9000,90,0);
\i proposals/20261220_org_owner_update_products.sql
set role authenticated;
set request.uid='00000000-0000-0000-0000-0000000000a1'; update products set quantity=10 where id=5646; select 'org owner own: '||quantity from products where id=5646;
update products set quantity=99 where id=9000; select 'org owner other org (must be 0): '||quantity from products where id=9000;
set request.uid='00000000-0000-0000-0000-0000000000b1'; update products set quantity=11 where id=5646; select 'shop owner: '||quantity from products where id=5646;
set request.uid='00000000-0000-0000-0000-0000000000c9'; update products set quantity=12 where id=5646; select 'stranger blocked (must be 11): '||quantity from products where id=5646;
