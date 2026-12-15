-- بعد 00_stubs + 01. الملف الحقيقي للمقترح يُشغَّل هنا.
reset role;
alter table public.profiles add column if not exists page_permissions jsonb;
update public.profiles set page_permissions = '["office","office-bank"]'::jsonb where email = 'acc@x';
insert into auth.users values ('00000000-0000-0000-0000-0000000000d1'),('00000000-0000-0000-0000-0000000000e1');
insert into public.profiles(id,email,is_admin,page_permissions) values
 ('00000000-0000-0000-0000-0000000000d1','full@x',false,null),
 ('00000000-0000-0000-0000-0000000000e1','nobank@x',false,'["office"]'::jsonb);
insert into public.organization_members(organization_id,user_id,role) values (1,'00000000-0000-0000-0000-0000000000d1','member'),(1,'00000000-0000-0000-0000-0000000000e1','member');
\i supabase/proposals/applied_20261215_office_bank_permission.sql
create or replace function pg_temp.t(name text, ok boolean) returns void language plpgsql as $$
begin if ok then raise notice 'PASS %', name; else raise exception 'FAIL %', name; end if; end $$;
set role authenticated;
set test.uid = '00000000-0000-0000-0000-0000000000b1';  -- لديه office-bank
select pg_temp.t('bank-perm user sees bank', (select count(*) from public.office_items where kind='bank')=1);
insert into public.office_items(organization_id,kind,title) values (1,'bank','جديد');
select pg_temp.t('bank-perm user inserts bank', (select count(*) from public.office_items where kind='bank')=2);
set test.uid = '00000000-0000-0000-0000-0000000000e1';  -- بلا office-bank
select pg_temp.t('no-perm user cannot see bank', (select count(*) from public.office_items where kind='bank')=0);
do $$ begin begin insert into public.office_items(organization_id,kind,title) values (1,'bank','x'); raise exception 'FAIL inserted'; exception when insufficient_privilege then raise notice 'PASS no-perm insert blocked'; end; end $$;
set test.uid = '00000000-0000-0000-0000-0000000000d1';  -- وصول كامل (null) وليس مديرًا
select pg_temp.t('full-access non-admin cannot see bank', (select count(*) from public.office_items where kind='bank')=0);
set test.uid = '00000000-0000-0000-0000-0000000000a1';  -- مدير
select pg_temp.t('admin still sees bank', (select count(*) from public.office_items where kind='bank')=2);
set test.uid = '00000000-0000-0000-0000-0000000000c1';  -- منشأة أخرى حتى لو لديه الصلاحية
select pg_temp.t('other org sees none', (select count(*) from public.office_items)=1);
reset role;
\i supabase/proposals/applied_20261215_office_bank_permission_rollback.sql
set role authenticated;
set test.uid = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.t('rollback: bank hidden again for non-admin', (select count(*) from public.office_items where kind='bank')=0);
reset role;
