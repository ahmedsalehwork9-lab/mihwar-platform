-- يُحمَّل بعد: 00_stubs, 05_owner_stubs, 20261216_owner_employee_access.sql, ثم 20261216_owner_employee_actions.sql
do $$
declare owner uuid := gen_random_uuid(); emp uuid := gen_random_uuid(); b1 bigint; pass int := 0; r jsonb; a jsonb;
begin
  insert into shops(organization_id, shop_type) values (1,'branch') returning id into b1;
  insert into organizations values (1, owner);
  insert into auth.users(id, email) values (owner,'o@x.com'),(emp,'e@x.com');
  insert into profiles(id, email, full_name, role, store_id, is_active, page_permissions) values (owner,'o@x.com','المالك','shop_owner',b1,true,null),(emp,'e@x.com','موظف','employee',b1,true,'["dashboard","inventory"]');
  insert into user_branches values (emp, b1);
  perform set_config('test.uid', owner::text, false); perform set_config('test.admin', 'false', false);

  -- 1) نداء قديم (6 معاملات): الإجراءات لا تتغير
  perform set_config('test.admin','true',false); update profiles set action_permissions = '{"inventory":["create","export"]}' where id = emp; perform set_config('test.admin','false',false);
  perform public.owner_set_employee_access(1, emp, '["dashboard","inventory"]'::jsonb, false, true, array[b1]);
  if (select action_permissions from profiles where id = emp) = '{"inventory":["create","export"]}'::jsonb then pass:=pass+1; raise notice 'PASS 1 old call keeps actions'; else raise notice 'FAIL 1'; end if;
  -- 2) خريطة صريحة تُحفظ
  perform public.owner_set_employee_access(1, emp, '["dashboard","inventory"]'::jsonb, false, true, array[b1], '{"inventory":["create","edit","export"]}'::jsonb, true);
  if (select action_permissions from profiles where id = emp) = '{"inventory":["create","edit","export"]}'::jsonb then pass:=pass+1; raise notice 'PASS 2 explicit map saved'; else raise notice 'FAIL 2'; end if;
  -- 3) السرد يعيد الخريطة
  r := public.owner_list_employees(1);
  if r->0->'actions' = '{"inventory":["create","edit","export"]}'::jsonb then pass:=pass+1; raise notice 'PASS 3 list returns actions'; else raise notice 'FAIL 3 %', r->0->'actions'; end if;
  -- 4) إجراء مجهول مرفوض
  begin perform public.owner_set_employee_access(1, emp, '["dashboard","inventory"]'::jsonb, false, true, array[b1], '{"inventory":["nuke"]}'::jsonb, true); raise notice 'FAIL 4'; exception when others then pass:=pass+1; raise notice 'PASS 4 unknown action refused'; end;
  -- 5) صفحة غير ممنوحة في الخريطة مرفوضة
  begin perform public.owner_set_employee_access(1, emp, '["dashboard"]'::jsonb, false, true, array[b1], '{"inventory":["create"]}'::jsonb, true); raise notice 'FAIL 5'; exception when others then pass:=pass+1; raise notice 'PASS 5 ungranted page refused'; end;
  -- 6) شكل خاطئ مرفوض
  begin perform public.owner_set_employee_access(1, emp, '["dashboard"]'::jsonb, false, true, array[b1], '["x"]'::jsonb, true); raise notice 'FAIL 6'; exception when others then pass:=pass+1; raise notice 'PASS 6 bad shape refused'; end;
  -- 7) سحب صفحة بدون p_actions_set يحذف مدخلها من الخريطة
  perform public.owner_set_employee_access(1, emp, '["dashboard"]'::jsonb, false, true, array[b1]);
  if (select action_permissions from profiles where id = emp) = '{}'::jsonb then pass:=pass+1; raise notice 'PASS 7 withdrawn page pruned'; else raise notice 'FAIL 7 %', (select action_permissions from profiles where id = emp); end if;
  -- 8) إعادة «كل الإجراءات»
  perform public.owner_set_employee_access(1, emp, '["dashboard"]'::jsonb, false, true, array[b1], null, true);
  if (select action_permissions from profiles where id = emp) is null then pass:=pass+1; raise notice 'PASS 8 reset to all'; else raise notice 'FAIL 8'; end if;
  -- 9) الحارس ما زال مغلقًا للكتابة المباشرة
  begin update profiles set action_permissions = '{}' where id = emp; raise notice 'FAIL 9'; exception when others then pass:=pass+1; raise notice 'PASS 9 guard still closed'; end;
  -- 10) تدقيق يتضمن الإجراءات
  if exists (select 1 from permission_audit where action='owner_set_employee_access' and after_data ? 'actions') then pass:=pass+1; raise notice 'PASS 10 audit has actions'; else raise notice 'FAIL 10'; end if;
  raise notice 'TOTAL PASS %/10', pass;
end $$;
