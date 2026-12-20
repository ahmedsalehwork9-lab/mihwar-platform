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
-- وحدة فعّالة لفرع 73 (منشأة 1) تُنشأ كما ستفعل الدالة الخادمية
insert into zatca_units(organization_id, branch_id, environment, status, egs_serial, common_name, key_secret_id, api_secret_id) values (1, 73, 'sandbox', 'active', '1-M|2-M|3-x', 'TST', vault.create_secret('KEYSECRET','k'), vault.create_secret('APISECRET','a'));

select '--- service_role: commit 1 ---';
set role service_role;
select zatca_commit(1, 0, '{"doc_type":"invoice","source_table":"gl_sales_invoices","source_id":33,"uuid":"5fb0844e-a123-4899-b075-61347ae210df","pih":"NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==","invoice_hash":"H1","xml":"<x/>","qr":"Q"}') as doc1;
select 'unit after 1: icv='||icv_last||' pih='||pih_last from zatca_units where id=1;
\set ON_ERROR_STOP off
select '--- stale commit must conflict (40001) ---';
select zatca_commit(1, 0, '{"doc_type":"invoice","source_table":"gl_sales_invoices","source_id":34,"uuid":"6fb0844e-a123-4899-b075-61347ae210df","pih":"H1","invoice_hash":"H2","xml":"<y/>","qr":"Q"}');
select '--- wrong pih must conflict ---';
select zatca_commit(1, 1, '{"doc_type":"invoice","source_table":"gl_sales_invoices","source_id":34,"uuid":"6fb0844e-a123-4899-b075-61347ae210df","pih":"WRONG","invoice_hash":"H2","xml":"<y/>","qr":"Q"}');
select '--- correct second commit ---';
select zatca_commit(1, 1, '{"doc_type":"invoice","source_table":"gl_sales_invoices","source_id":34,"uuid":"6fb0844e-a123-4899-b075-61347ae210df","pih":"H1","invoice_hash":"H2","xml":"<y/>","qr":"Q"}') as doc2;
select '--- same source twice must fail (unique) ---';
select zatca_commit(1, 2, '{"doc_type":"invoice","source_table":"gl_sales_invoices","source_id":34,"uuid":"7fb0844e-a123-4899-b075-61347ae210df","pih":"H2","invoice_hash":"H3","xml":"<z/>","qr":"Q"}');
select 'icv after failed attempts (must be 2): '||icv_last from zatca_units where id=1;
select '--- mark result ---';
select zatca_mark_result(1, 'reported', '{"ok":true}'::jsonb);
select zatca_mark_result(2, 'error', '{"e":1}'::jsonb, 5);
select id, status, attempts, next_attempt_at is not null as retry_set from zatca_documents order by id;
select '--- immutability (as superuser-like service role) ---';
update zatca_documents set xml='<tampered/>' where id=1;
delete from zatca_documents where id=1;
update zatca_documents set status='signed' where id=1;
select '--- vault roundtrip via service_role ---';
select zatca_vault_get(key_secret_id) from zatca_units where id=1;
reset role;

select '--- RLS as org owner (b1): sees 2 docs and the unit, no secrets columns ---';
set role authenticated; set request.uid='00000000-0000-0000-0000-0000000000b1';
select count(*) as docs_visible from zatca_documents; select count(*) as units_visible from zatca_units;
select key_secret_id from zatca_units;
select '--- org member (b2) ---'; set request.uid='00000000-0000-0000-0000-0000000000b2'; select count(*) from zatca_documents;
select '--- branch user (b3) ---'; set request.uid='00000000-0000-0000-0000-0000000000b3'; select count(*) from zatca_documents; select count(*) as units_for_branch_user from zatca_units;
select '--- other org owner (b4): none ---'; set request.uid='00000000-0000-0000-0000-0000000000b4'; select count(*) from zatca_documents; select count(*) from zatca_units;
select '--- authenticated cannot write or call functions ---';
insert into zatca_units(organization_id, branch_id, environment, egs_serial, common_name) values (1, 80, 'sandbox', 'x', 'y');
update zatca_units set icv_last = 99 where id = 1;
select zatca_commit(1, 2, '{}');
select zatca_vault_get(gen_random_uuid());
reset role;
select '--- anon: nothing ---'; set role anon; select count(*) from zatca_documents; reset role;
select '--- unique active unit per branch+env ---';
insert into zatca_units(organization_id, branch_id, environment, status, egs_serial, common_name) values (1, 73, 'sandbox', 'draft', 'dup', 'dup');
insert into zatca_units(organization_id, branch_id, environment, status, egs_serial, common_name) values (1, 73, 'production', 'draft', 'p', 'p');
select '--- rollback file runs clean ---';
\i proposals/20261223_zatca_tables_rollback.sql
select count(*) as leftover_tables from information_schema.tables where table_name like 'zatca_%';
