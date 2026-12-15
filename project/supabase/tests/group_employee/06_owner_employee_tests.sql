-- يُحمَّل بعد: 00_stubs, 05_owner_stubs, المقترح 20261216_owner_employee_access.sql
do $$
declare owner uuid := gen_random_uuid(); owner2 uuid := gen_random_uuid(); emp uuid := gen_random_uuid(); emp2 uuid := gen_random_uuid(); stranger uuid := gen_random_uuid(); mgr uuid := gen_random_uuid(); rnd uuid := gen_random_uuid();
  b1 bigint; b2 bigint; b3 bigint; w bigint; bo bigint; r jsonb; n int; pass int := 0; pr record;
begin
  insert into shops(organization_id, shop_type) values (1,'branch') returning id into b1;
  insert into shops(organization_id, shop_type) values (1,'branch') returning id into b2;
  insert into shops(organization_id, shop_type) values (1,'branch') returning id into b3;
  insert into shops(organization_id, shop_type) values (1,'warehouse') returning id into w;
  insert into shops(organization_id, shop_type) values (2,'branch') returning id into bo;
  insert into organizations values (1, owner), (2, owner2);
  insert into auth.users(id, email) values (owner,'o@x.com'),(owner2,'o2@x.com'),(emp,'e@x.com'),(emp2,'e2@x.com'),(stranger,'s@x.com'),(mgr,'m@x.com'),(rnd,'r@x.com');
  insert into profiles(id, email, full_name, role, store_id, is_active, page_permissions) values
    (owner,'o@x.com','المالك','shop_owner',b1,true,null),
    (emp,'e@x.com','موظف أ','employee',b1,true,'["dashboard","accounting"]'),
    (emp2,'e2@x.com','موظف ب','employee',b2,true,'["dashboard"]'),
    (stranger,'s@x.com','غريب','employee',bo,true,'["dashboard"]'),
    (mgr,'m@x.com','مدير','employee',b1,true,'["dashboard"]');
  insert into organization_members(organization_id, user_id, role) values (1, mgr, 'admin');
  insert into user_branches values (emp, b1), (emp, bo), (emp2, b2);   -- emp له فرع في المنشأة 2 أيضًا (يجب ألا يُمسّ)
  perform set_config('test.uid', owner::text, false); perform set_config('test.admin', 'false', false);

  -- 0) قبل المقترح الحارس يمنع المالك فعلًا (تأكيد أن المشكلة حقيقية في بيئة الاختبار)
  begin update profiles set store_id = b2 where id = emp; raise notice 'FAIL 0 guard missing'; exception when others then pass := pass+1; raise notice 'PASS 0 guard blocks direct owner write'; end;

  -- 1) القائمة: موظفو منشأتي فقط، بلا المالك ولا مدير المنشأة؟ (المدير عضو admin: يظهر كموظف role=employee؟ نتحقق أنه لا يُعدَّل لا أنه مخفي)
  r := public.owner_list_employees(1);
  select count(*) into n from jsonb_array_elements(r) e where (e->>'id')::uuid in (emp, emp2, stranger, owner);
  if n = 3 and exists (select 1 from jsonb_array_elements(r) e where (e->>'id')::uuid = emp2) and not exists (select 1 from jsonb_array_elements(r) e where (e->>'id')::uuid in (owner, stranger)) then n := n; end if;
  if exists (select 1 from jsonb_array_elements(r) e where (e->>'id')::uuid = emp) and exists (select 1 from jsonb_array_elements(r) e where (e->>'id')::uuid = emp2)
     and not exists (select 1 from jsonb_array_elements(r) e where (e->>'id')::uuid in (owner, stranger)) then pass := pass+1; raise notice 'PASS 1 list = my employees only'; else raise notice 'FAIL 1 %', r; end if;
  if not exists (select 1 from jsonb_array_elements(r) e where (e->>'id')::uuid = mgr) then pass := pass+1; raise notice 'PASS 2b org manager hidden from list'; else raise notice 'FAIL 2b'; end if;
  if (select (e->'branches') from jsonb_array_elements(r) e where (e->>'id')::uuid = emp) = to_jsonb(array[b1]) then pass := pass+1; raise notice 'PASS 2 branches limited to my org'; else raise notice 'FAIL 2'; end if;

  -- 2) التعديل الناجح
  r := public.owner_set_employee_access(1, emp, '["dashboard","inventory"]'::jsonb, true, true, array[b2, b3]);
  select * into pr from profiles where id = emp;
  if pr.page_permissions = '["dashboard","inventory"]'::jsonb and pr.read_only and pr.is_active and pr.store_id = b2 then pass := pass+1; raise notice 'PASS 3 profile updated (home moved into new set)'; else raise notice 'FAIL 3 %', row_to_json(pr); end if;
  if (select array_agg(branch_id order by branch_id) from user_branches where user_id = emp and branch_id in (b2, b3)) = array[b2, b3]
     and not exists (select 1 from user_branches where user_id = emp and branch_id = b1)
     and exists (select 1 from user_branches where user_id = emp and branch_id = bo) then pass := pass+1; raise notice 'PASS 4 branches replaced inside org, other org untouched'; else raise notice 'FAIL 4'; end if;
  if exists (select 1 from permission_audit where target_user = emp and action = 'owner_set_employee_access') then pass := pass+1; raise notice 'PASS 5 audited'; else raise notice 'FAIL 5'; end if;

  -- 3) الحارس عاد يمنع الكتابة المباشرة بعد الدالة
  begin update profiles set store_id = b1 where id = emp; raise notice 'FAIL 6 guard left open'; exception when others then pass := pass+1; raise notice 'PASS 6 guard re-closed after function'; end;
  begin update profiles set read_only = false where id = emp; raise notice 'FAIL 7 read_only guard open'; exception when others then pass := pass+1; raise notice 'PASS 7 read_only guard still blocks direct write'; end;

  -- 4) رفض المدخلات الخطرة
  begin perform public.owner_set_employee_access(1, emp, '["dashboard","admin"]'::jsonb, false, true, array[b1]); raise notice 'FAIL 8 admin page granted'; exception when others then pass := pass+1; raise notice 'PASS 8 denied page refused'; end;
  begin perform public.owner_set_employee_access(1, emp, '[]'::jsonb, false, true, array[b1]); raise notice 'FAIL 9 empty pages'; exception when others then pass := pass+1; raise notice 'PASS 9 empty pages refused'; end;
  begin perform public.owner_set_employee_access(1, emp, '["dashboard"]'::jsonb, false, true, '{}'); raise notice 'FAIL 10 no branch'; exception when others then pass := pass+1; raise notice 'PASS 10 no branch refused'; end;
  begin perform public.owner_set_employee_access(1, emp, '["dashboard"]'::jsonb, false, true, array[bo]); raise notice 'FAIL 11 foreign branch'; exception when others then pass := pass+1; raise notice 'PASS 11 foreign-org branch refused'; end;
  begin perform public.owner_set_employee_access(1, emp, '["dashboard"]'::jsonb, false, true, array[w]); raise notice 'FAIL 12 warehouse'; exception when others then pass := pass+1; raise notice 'PASS 12 warehouse refused'; end;

  -- 5) أهداف ممنوعة
  begin perform public.owner_set_employee_access(1, owner, '["dashboard"]'::jsonb, false, true, array[b1]); raise notice 'FAIL 13 self'; exception when others then pass := pass+1; raise notice 'PASS 13 cannot edit self'; end;
  begin perform public.owner_set_employee_access(1, mgr, '["dashboard"]'::jsonb, false, true, array[b1]); raise notice 'FAIL 14 org admin member'; exception when others then pass := pass+1; raise notice 'PASS 14 cannot edit org manager'; end;
  begin perform public.owner_set_employee_access(1, stranger, '["dashboard"]'::jsonb, false, true, array[b1]); raise notice 'FAIL 15 other org user'; exception when others then pass := pass+1; raise notice 'PASS 15 other-org user refused'; end;

  -- 6) التعطيل يحظر الدخول والتفعيل يرفعه
  perform public.owner_set_employee_access(1, emp, '["dashboard"]'::jsonb, false, false, array[b1]);
  if (select banned_until from auth.users where id = emp) is not null and not (select is_active from profiles where id = emp) then pass := pass+1; raise notice 'PASS 16 deactivate bans login'; else raise notice 'FAIL 16'; end if;
  perform public.owner_set_employee_access(1, emp, '["dashboard"]'::jsonb, false, true, array[b1]);
  if (select banned_until from auth.users where id = emp) is null then pass := pass+1; raise notice 'PASS 17 reactivate'; else raise notice 'FAIL 17'; end if;

  -- 7) غير المالك لا يستطيع
  perform set_config('test.uid', rnd::text, false);
  begin perform public.owner_list_employees(1); raise notice 'FAIL 18 list by stranger'; exception when others then pass := pass+1; raise notice 'PASS 18 non-owner cannot list'; end;
  begin perform public.owner_set_employee_access(1, emp, '["dashboard"]'::jsonb, false, true, array[b1]); raise notice 'FAIL 19 set by stranger'; exception when others then pass := pass+1; raise notice 'PASS 19 non-owner cannot set'; end;
  raise notice 'TOTAL PASS %/21', pass;
end $$;
