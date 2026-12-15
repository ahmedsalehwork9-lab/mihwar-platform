-- يُحمَّل بعد: 00_stubs, 02_guard_stubs, ثم المقترح 20261216_user_request_profile_guard_fix.sql
do $$
declare owner uuid := gen_random_uuid(); u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); r jsonb; rid bigint; n int; pass int := 0; b1 bigint; b2 bigint; b3 bigint; w bigint; bo bigint; pr record;
begin
  insert into shops(organization_id, shop_type) values (1,'branch') returning id into b1;
  insert into shops(organization_id, shop_type) values (1,'branch') returning id into b2;
  insert into shops(organization_id, shop_type) values (1,'branch') returning id into b3;
  insert into shops(organization_id, shop_type) values (1,'warehouse') returning id into w;
  insert into shops(organization_id, shop_type) values (2,'branch') returning id into bo;
  insert into auth.users(id, email) values (u1,'g@x.com'),(u2,'s@x.com');   -- يُنشئ ملفًا عبر handle_new_user
  perform set_config('test.uid', owner::text, false); perform set_config('test.admin', 'false', false);   -- المالك (غير مدير) يرسل الطلب

  -- 1) الإرسال بصلاحية المالك ينجح (كان يفشل بحارس الملفات)
  r := public.submit_user_request(1, jsonb_build_object('full_name','موظف مجموعة','email','g@x.com','phone','0555555555','branch_id',b1,'user_id',u1,'pages',jsonb_build_array('dashboard'),'all_branches',true));
  rid := (r->>'id')::bigint; pass := pass+1; raise notice 'PASS 1 owner submit passes the guard';
  select * into pr from profiles where id = u1;
  if pr.full_name = 'موظف مجموعة' and pr.phone = '0555555555' and pr.store_id is null then pass := pass+1; raise notice 'PASS 2 only unprotected fields written, store_id untouched'; else raise notice 'FAIL 2'; end if;
  if (select banned_until from auth.users where id = u1) is not null then pass := pass+1; raise notice 'PASS 3 account stays banned'; else raise notice 'FAIL 3'; end if;

  -- 2) المالك لا يستطيع الاعتماد ولا تعديل الحقول المحميّة مباشرة
  begin perform public.approve_user_request(rid); raise notice 'FAIL 4 owner approved'; exception when others then pass := pass+1; raise notice 'PASS 4 owner cannot approve'; end;
  begin update profiles set store_id = b2 where id = u1; raise notice 'FAIL 5 guard bypassed'; exception when others then pass := pass+1; raise notice 'PASS 5 guard still blocks direct writes'; end;

  -- 3) مدير المنصة يعتمد: الحقول المحميّة تُكتب + الربط بكل الفروع
  perform set_config('test.admin', 'true', false);
  perform public.approve_user_request(rid);
  select * into pr from profiles where id = u1;
  if pr.store_id = b1 and pr.role = 'employee' and pr.is_active and pr.email = 'g@x.com' then pass := pass+1; raise notice 'PASS 6 approve sets protected fields'; else raise notice 'FAIL 6'; end if;
  select count(*) into n from user_branches where user_id = u1;
  if n = 3 and not exists (select 1 from user_branches where user_id = u1 and branch_id in (w, bo)) then pass := pass+1; raise notice 'PASS 7 linked to 3 branches only'; else raise notice 'FAIL 7 got %', n; end if;
  if (select banned_until from auth.users where id = u1) is null then pass := pass+1; raise notice 'PASS 8 unbanned on approve'; else raise notice 'FAIL 8'; end if;

  -- 4) فرع واحد: لا user_branches
  perform set_config('test.admin', 'false', false);
  r := public.submit_user_request(1, jsonb_build_object('full_name','موظف فرع','email','s@x.com','branch_id',b2,'user_id',u2,'pages',jsonb_build_array('dashboard')));
  perform set_config('test.admin', 'true', false); perform public.approve_user_request((r->>'id')::bigint);
  select count(*) into n from user_branches where user_id = u2;
  if n = 0 and (select store_id from profiles where id = u2) = b2 then pass := pass+1; raise notice 'PASS 9 single-branch employee'; else raise notice 'FAIL 9'; end if;
  raise notice 'TOTAL PASS %/9', pass;
end $$;
