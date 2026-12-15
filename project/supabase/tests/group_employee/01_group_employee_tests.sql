-- اختبار محلي: موظف على مستوى المجموعة. يُحمَّل بعد 00_stubs.sql ثم المقترح 20261216_group_wide_employee.sql
do $$
declare u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); r jsonb; rid bigint; n int; b1 bigint; b2 bigint; b3 bigint; bo bigint; w bigint; pass int := 0;
begin
  insert into shops(organization_id, shop_type) values (1,'branch') returning id into b1;
  insert into shops(organization_id, shop_type) values (1,'branch') returning id into b2;
  insert into shops(organization_id, shop_type) values (1,'branch') returning id into b3;
  insert into shops(organization_id, shop_type) values (1,'warehouse') returning id into w;
  insert into shops(organization_id, shop_type) values (2,'branch') returning id into bo;
  insert into auth.users(id, email) values (u1,'g@x.com'),(u2,'s@x.com');

  -- 1) طلب مجموعة: العلم يُحفظ
  r := public.submit_user_request(1, jsonb_build_object('full_name','موظف مجموعة','email','g@x.com','branch_id',b1,'user_id',u1,'pages',jsonb_build_array('dashboard'),'all_branches',true));
  rid := (r->>'id')::bigint;
  if (select (payload->>'all_branches')::boolean from user_requests where id = rid) is true then pass := pass+1; raise notice 'PASS 1 flag stored'; else raise notice 'FAIL 1 flag stored'; end if;
  perform public.approve_user_request(rid);
  select count(*) into n from user_branches where user_id = u1;
  if n = 3 then pass := pass+1; raise notice 'PASS 2 linked to all 3 branches'; else raise notice 'FAIL 2 got %', n; end if;
  if not exists (select 1 from user_branches where user_id = u1 and branch_id in (w, bo)) then pass := pass+1; raise notice 'PASS 3 no warehouse / other org'; else raise notice 'FAIL 3'; end if;
  if (select store_id from profiles where id = u1) = b1 then pass := pass+1; raise notice 'PASS 4 home branch kept'; else raise notice 'FAIL 4'; end if;

  -- 2) طلب فرع واحد: لا user_branches، والعلم false
  r := public.submit_user_request(1, jsonb_build_object('full_name','موظف فرع','email','s@x.com','branch_id',b2,'user_id',u2,'pages',jsonb_build_array('dashboard')));
  rid := (r->>'id')::bigint;
  if (select (payload->>'all_branches')::boolean from user_requests where id = rid) is false then pass := pass+1; raise notice 'PASS 5 default false'; else raise notice 'FAIL 5'; end if;
  perform public.approve_user_request(rid);
  select count(*) into n from user_branches where user_id = u2;
  if n = 0 then pass := pass+1; raise notice 'PASS 6 single-branch untouched'; else raise notice 'FAIL 6 got %', n; end if;

  -- 3) لا ازدواج: اعتماد ثانٍ مرفوض، وإعادة تشغيل الإدراج لا تكرر
  begin perform public.approve_user_request(rid); raise notice 'FAIL 7 double approve'; exception when others then pass := pass+1; raise notice 'PASS 7 double approve refused'; end;
  raise notice 'TOTAL PASS %/7', pass;
end $$;
