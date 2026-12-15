-- يُحمَّل بعد: 00_stubs, 02_guard_stubs, الإصلاح 20261216_user_request_profile_guard_fix.sql ثم 20261216_approve_confirm_email.sql
alter table auth.users add column if not exists email_confirmed_at timestamptz;
do $$
declare owner uuid := gen_random_uuid(); u1 uuid := gen_random_uuid(); r jsonb; rid bigint; b1 bigint; pass int := 0; c timestamptz;
begin
  insert into shops(organization_id, shop_type) values (1,'branch') returning id into b1;
  insert into auth.users(id, email) values (u1,'c@x.com');
  perform set_config('test.uid', owner::text, false); perform set_config('test.admin', 'false', false);
  r := public.submit_user_request(1, jsonb_build_object('full_name','موظف','email','c@x.com','branch_id',b1,'user_id',u1,'pages',jsonb_build_array('dashboard')));
  rid := (r->>'id')::bigint;
  if (select email_confirmed_at from auth.users where id = u1) is null then pass := pass+1; raise notice 'PASS 1 not confirmed before approval'; else raise notice 'FAIL 1'; end if;
  perform set_config('test.admin', 'true', false); perform public.approve_user_request(rid);
  select email_confirmed_at into c from auth.users where id = u1;
  if c is not null and (select banned_until from auth.users where id = u1) is null then pass := pass+1; raise notice 'PASS 2 confirmed + unbanned on approval'; else raise notice 'FAIL 2'; end if;
  -- تأكيد سابق لا يُستبدل
  update auth.users set email_confirmed_at = '2020-01-01' where id = u1;
  insert into user_requests(organization_id, requested_by, payload) values (1, owner, jsonb_build_object('user_id', u1, 'email','c@x.com','branch_id',b1,'pages',jsonb_build_array('dashboard'))) returning id into rid;
  perform public.approve_user_request(rid);
  if (select email_confirmed_at from auth.users where id = u1) = '2020-01-01'::timestamptz then pass := pass+1; raise notice 'PASS 3 existing confirmation kept'; else raise notice 'FAIL 3'; end if;
  raise notice 'TOTAL PASS %/3', pass;
end $$;
