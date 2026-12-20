-- يُشغَّل على Postgres محلي نظيف: psql -v ON_ERROR_STOP=0 -f tests/zatca_tables/01_test.sql (من مجلد supabase)
do $$ begin
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
end $$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid',true),'')::uuid $$;
-- محاكاة Vault
create schema if not exists vault;
create table vault.secrets(id uuid primary key default gen_random_uuid(), name text, secret text);
create function vault.create_secret(s text, n text) returns uuid language sql as $$ insert into vault.secrets(name, secret) values (n, s) returning id $$;
create view vault.decrypted_secrets as select id, name, secret as decrypted_secret from vault.secrets;
-- جداول قائمة مبسّطة
create table profiles(id uuid primary key, is_admin bool);
create table organizations(id bigint primary key, owner_id uuid);
create table organization_members(id bigserial primary key, organization_id bigint, user_id uuid, role text);
create table user_branches(user_id uuid, branch_id int);
insert into profiles values ('00000000-0000-0000-0000-00000000000a', true), ('00000000-0000-0000-0000-0000000000b1', false), ('00000000-0000-0000-0000-0000000000b2', false), ('00000000-0000-0000-0000-0000000000b3', false), ('00000000-0000-0000-0000-0000000000b4', false);
insert into organizations values (1, '00000000-0000-0000-0000-0000000000b1'), (2, '00000000-0000-0000-0000-0000000000b4');
insert into organization_members(organization_id, user_id, role) values (1, '00000000-0000-0000-0000-0000000000b2', 'admin');
insert into user_branches values ('00000000-0000-0000-0000-0000000000b3', 73);
grant select on profiles, organizations, organization_members, user_branches to authenticated;
grant usage on schema auth to authenticated;
\i proposals/20261223_zatca_tables.sql
\i proposals/20261224_zatca_units_branch_read.sql
insert into zatca_units(organization_id, branch_id, environment, status, egs_serial, common_name, key_secret_id) values (1, 73, 'sandbox', 'active', 's', 'c', vault.create_secret('KEYSECRET','k'));
insert into user_branches values ('00000000-0000-0000-0000-0000000000b3', 80);
set role authenticated;
set request.uid='00000000-0000-0000-0000-0000000000b3'; select 'branch user sees own unit (1): '||count(*) from zatca_units;
select 'branch user cannot read secret id: ' ; select key_secret_id from zatca_units;
set request.uid='00000000-0000-0000-0000-0000000000b4'; select 'other org owner sees none (0): '||count(*) from zatca_units;
reset role;
\i proposals/20261224_zatca_units_branch_read_rollback.sql
set role authenticated; set request.uid='00000000-0000-0000-0000-0000000000b3'; select 'after rollback branch user sees (0): '||count(*) from zatca_units;
