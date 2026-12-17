create extension if not exists pgcrypto;
do $$ begin if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if; end $$;
create schema if not exists auth; create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid',true),'')::uuid $$;
create table organizations(id int primary key, owner_id uuid);
create table shops(id int primary key, organization_id int, owner_id uuid, address text);
alter table shops enable row level security; alter table shops force row level security;
grant select,update on shops to authenticated; grant select on organizations to authenticated;
create policy "User can update own shop" on shops for update using (auth.uid()=owner_id);
create policy sel on shops for select using (true);
insert into organizations values (1,'00000000-0000-0000-0000-0000000000a1'),(2,'00000000-0000-0000-0000-0000000000a2');
insert into shops values (73,1,'00000000-0000-0000-0000-0000000000b1','x'),(90,2,'00000000-0000-0000-0000-0000000000b2','y');
\i proposals/20261220_org_owner_update_shops.sql
set role authenticated;
set request.uid='00000000-0000-0000-0000-0000000000a1'; update shops set address='new' where id=73; select 'org owner own org shop: '||address from shops where id=73;
update shops set address='hack' where id=90; select 'org owner other org shop (must stay y): '||address from shops where id=90;
set request.uid='00000000-0000-0000-0000-0000000000b1'; update shops set address='byshopowner' where id=73; select 'shop owner still works: '||address from shops where id=73;
set request.uid='00000000-0000-0000-0000-0000000000c9'; update shops set address='rand' where id=73; select 'stranger blocked: '||address from shops where id=73;
