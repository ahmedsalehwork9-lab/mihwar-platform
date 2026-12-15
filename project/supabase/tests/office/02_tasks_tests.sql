-- بعد 00_stubs + 01 (أو بعد إنشاء my_organizations و office_touch) ثم المقترح.
\i supabase/proposals/applied_20261215_office_tasks.sql
create or replace function pg_temp.t(name text, ok boolean) returns void language plpgsql as $$
begin if ok then raise notice 'PASS %', name; else raise exception 'FAIL %', name; end if; end $$;
insert into public.office_tasks(organization_id,title) values (1,'a'),(2,'b');
set role authenticated;
set test.uid = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.t('tasks: member sees own org only', (select count(*) from public.office_tasks)=1);
insert into public.office_tasks(organization_id,title,priority,recurrence,due_on) values (1,'c','high','monthly','2026-12-20');
select pg_temp.t('tasks: member inserts', (select count(*) from public.office_tasks)=2);
do $$ begin
  begin insert into public.office_tasks(organization_id,title) values (2,'x'); raise exception 'FAIL cross-org'; exception when insufficient_privilege then raise notice 'PASS tasks: cross-org insert blocked'; end;
  begin insert into public.office_tasks(organization_id,title,priority) values (1,'x','urgent'); raise exception 'FAIL bad priority'; exception when check_violation then raise notice 'PASS tasks: bad priority rejected'; end;
end $$;
update public.office_tasks set status='done', done_at=now() where title='c';
select pg_temp.t('tasks: complete', (select count(*) from public.office_tasks where status='done')=1);
set test.uid = '00000000-0000-0000-0000-0000000000c1';
select pg_temp.t('tasks: other org isolated', (select count(*) from public.office_tasks)=1);
delete from public.office_tasks where organization_id=1;
reset role;
select pg_temp.t('tasks: other org cannot delete', (select count(*) from public.office_tasks where organization_id=1)=2);
