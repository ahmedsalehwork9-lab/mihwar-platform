-- على قاعدة محلية مؤقتة: جدول gl_parties مبسّط يحاكي الموجود.
create table public.gl_parties (id bigint generated always as identity primary key, organization_id bigint, type text, name text, credit_days int default 0);
insert into public.gl_parties(organization_id,type,name) values (1,'customer','a'),(1,'customer','b');
\i supabase/proposals/20261216_party_credit_limit.sql
create or replace function pg_temp.t(name text, ok boolean) returns void language plpgsql as $$
begin if ok then raise notice 'PASS %', name; else raise exception 'FAIL %', name; end if; end $$;
select pg_temp.t('existing rows get null limit', (select count(*) from public.gl_parties where credit_limit is null)=2);
update public.gl_parties set credit_limit = 5000.5 where name='a';
select pg_temp.t('limit saved', (select credit_limit from public.gl_parties where name='a')=5000.5);
do $$ begin begin update public.gl_parties set credit_limit = -1 where name='b'; raise exception 'FAIL negative accepted'; exception when check_violation then raise notice 'PASS negative rejected'; end; end $$;
\i supabase/proposals/20261216_party_credit_limit.sql
select pg_temp.t('idempotent re-run keeps data', (select credit_limit from public.gl_parties where name='a')=5000.5);
\i supabase/proposals/20261216_party_credit_limit_rollback.sql
select pg_temp.t('rollback drops column', not exists (select 1 from information_schema.columns where table_name='gl_parties' and column_name='credit_limit'));
select pg_temp.t('rollback keeps rows', (select count(*) from public.gl_parties)=2);
