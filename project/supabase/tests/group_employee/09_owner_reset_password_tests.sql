-- يُحمَّل بعد: 00_stubs, 05_owner_stubs, ثم 20261217_owner_reset_employee_password.sql (وتتطلب pgcrypto)
create extension if not exists pgcrypto;
alter table auth.users add column if not exists encrypted_password text, add column if not exists updated_at timestamptz;
do $$
declare owner uuid := gen_random_uuid(); emp uuid := gen_random_uuid(); other uuid := gen_random_uuid(); mgr uuid := gen_random_uuid(); rnd uuid := gen_random_uuid(); b1 bigint; bo bigint; pass int := 0; h1 text; h2 text;
begin
  insert into shops(organization_id, shop_type) values (1,'branch') returning id into b1;
  insert into shops(organization_id, shop_type) values (2,'branch') returning id into bo;
  insert into organizations values (1, owner), (2, gen_random_uuid());
  insert into auth.users(id, email, encrypted_password) values (owner,'o@x.com','x'),(emp,'e@x.com', crypt('oldpassword', gen_salt('bf'))),(other,'s@x.com','x'),(mgr,'m@x.com','x'),(rnd,'r@x.com','x');
  insert into profiles(id, email, role, store_id) values (owner,'o@x.com','shop_owner',b1),(emp,'e@x.com','employee',b1),(other,'s@x.com','employee',bo),(mgr,'m@x.com','employee',b1);
  insert into organization_members(organization_id, user_id, role) values (1, mgr, 'admin');
  insert into user_branches values (emp,b1);
  perform set_config('test.uid', owner::text, false); perform set_config('test.admin','false',false);
  select encrypted_password into h1 from auth.users where id = emp;
  perform public.owner_reset_employee_password(1, emp, 'NewPass#2026');
  select encrypted_password into h2 from auth.users where id = emp;
  if h2 <> h1 and h2 = crypt('NewPass#2026', h2) then pass:=pass+1; raise notice 'PASS 1 password changed and verifies'; else raise notice 'FAIL 1'; end if;
  if h2 <> crypt('oldpassword', h2) then pass:=pass+1; raise notice 'PASS 2 old password no longer works'; else raise notice 'FAIL 2'; end if;
  begin perform public.owner_reset_employee_password(1, emp, 'short'); raise notice 'FAIL 3'; exception when others then pass:=pass+1; raise notice 'PASS 3 short refused'; end;
  begin perform public.owner_reset_employee_password(1, emp, repeat('a',73)); raise notice 'FAIL 4'; exception when others then pass:=pass+1; raise notice 'PASS 4 >72 refused'; end;
  begin perform public.owner_reset_employee_password(1, owner, 'NewPass#2026'); raise notice 'FAIL 5'; exception when others then pass:=pass+1; raise notice 'PASS 5 cannot reset self'; end;
  begin perform public.owner_reset_employee_password(1, mgr, 'NewPass#2026'); raise notice 'FAIL 6'; exception when others then pass:=pass+1; raise notice 'PASS 6 cannot reset org admin'; end;
  begin perform public.owner_reset_employee_password(1, other, 'NewPass#2026'); raise notice 'FAIL 7'; exception when others then pass:=pass+1; raise notice 'PASS 7 other-org user refused'; end;
  if exists (select 1 from permission_audit where action='owner_reset_employee_password' and target_user=emp and coalesce(after_data::text,'') not like '%NewPass%' and note not like '%NewPass%') then pass:=pass+1; raise notice 'PASS 8 audited without password'; else raise notice 'FAIL 8'; end if;
  perform set_config('test.uid', rnd::text, false);
  begin perform public.owner_reset_employee_password(1, emp, 'NewPass#2026'); raise notice 'FAIL 9'; exception when others then pass:=pass+1; raise notice 'PASS 9 non-owner refused'; end;
  raise notice 'TOTAL PASS %/9', pass;
end $$;
