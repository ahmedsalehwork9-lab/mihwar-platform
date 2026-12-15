-- يُشغَّل على قاعدة محلية مؤقتة بعد 00_stubs.sql ثم المقترح.
create or replace function public.my_organizations() returns setof bigint language sql stable security definer as
$$ select organization_id from public.organization_members where user_id = auth.uid() $$;
grant execute on function public.my_organizations() to authenticated;
insert into auth.users values ('00000000-0000-0000-0000-0000000000a1'),('00000000-0000-0000-0000-0000000000b1'),('00000000-0000-0000-0000-0000000000c1');
insert into public.profiles(id,email,is_admin) values
 ('00000000-0000-0000-0000-0000000000a1','admin@x',true),
 ('00000000-0000-0000-0000-0000000000b1','acc@x',false),
 ('00000000-0000-0000-0000-0000000000c1','other@x',false);
insert into public.organization_members(organization_id,user_id,role) values
 (1,'00000000-0000-0000-0000-0000000000a1','owner'),(1,'00000000-0000-0000-0000-0000000000b1','member'),(2,'00000000-0000-0000-0000-0000000000c1','member');
\i supabase/proposals/applied_20261215_office_center.sql
create or replace function pg_temp.t(name text, ok boolean) returns void language plpgsql as $$
begin if ok then raise notice 'PASS %', name; else raise exception 'FAIL %', name; end if; end $$;
-- بيانات أولية بصلاحية المالك
insert into public.office_items(organization_id,kind,title,data) values
 (1,'bank','الراجحي','{"iban":"SA0380000000608010167519"}'),
 (1,'contact','أحمد','{"phone":"0500000000"}'),
 (2,'contact','غريب','{}');
select set_config('test.cid',(select id::text from public.office_items where kind='contact' and organization_id=1),false);
set role authenticated;
-- محاسب (غير مدير)
set test.uid = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.t('member sees contact', (select count(*) from public.office_items where kind='contact')=1);
select pg_temp.t('member cannot see bank', (select count(*) from public.office_items where kind='bank')=0);
select pg_temp.t('member cannot see other org', (select count(*) from public.office_items where organization_id=2)=0);
do $$ begin
  begin insert into public.office_items(organization_id,kind,title) values (1,'bank','x'); raise exception 'FAIL member inserted bank'; exception when insufficient_privilege then raise notice 'PASS member insert bank blocked'; end;
  begin insert into public.office_items(organization_id,kind,title) values (2,'note','x'); raise exception 'FAIL cross-org insert'; exception when insufficient_privilege then raise notice 'PASS cross-org insert blocked'; end;
end $$;
insert into public.office_items(organization_id,kind,title) values (1,'note','ملاحظة');
select pg_temp.t('member inserts note', (select count(*) from public.office_items where kind='note')=1);
select pg_temp.t('member cannot read log', (select count(*) from public.office_access_log)=0);
-- مدير
set test.uid = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.t('admin sees bank', (select count(*) from public.office_items where kind='bank')=1);
select public.office_log_access((select id from public.office_items where kind='bank'), 'reveal');
select pg_temp.t('admin reads log', (select count(*) from public.office_access_log)=1);
do $$ begin
  begin perform public.office_log_access((select id from public.office_items where kind='bank'), 'delete'); raise exception 'FAIL bad action'; exception when raise_exception then raise notice 'PASS bad action rejected'; end;
end $$;
-- مستخدم منظمة أخرى
set test.uid = '00000000-0000-0000-0000-0000000000c1';
select pg_temp.t('other org isolated', (select count(*) from public.office_items)=1);
do $$ begin
  begin perform public.office_log_access(current_setting('test.cid')::bigint, 'copy'); raise exception 'FAIL cross-org log'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'PASS cross-org log blocked'; end;
end $$;
-- تحديث وحذف
set test.uid = '00000000-0000-0000-0000-0000000000b1';
update public.office_items set title='محدث' where kind='note';
select pg_temp.t('updated_at touch', (select updated_at >= created_at from public.office_items where kind='note'));
delete from public.office_items where kind='note';
select pg_temp.t('member deletes note', (select count(*) from public.office_items where kind='note')=0);
reset role;
