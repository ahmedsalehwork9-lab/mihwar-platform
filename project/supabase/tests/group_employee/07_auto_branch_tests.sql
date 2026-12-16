-- بعد 00_stubs.sql ثم المقترح 20261216_group_employee_auto_branches.sql
do $$
declare g uuid := gen_random_uuid(); s uuid := gen_random_uuid(); o uuid := gen_random_uuid(); a uuid := gen_random_uuid(); b1 bigint; b2 bigint; b3 bigint; nb bigint; ob bigint; pass int := 0;
begin
  insert into shops(organization_id, shop_type) values (1,'branch') returning id into b1;
  insert into shops(organization_id, shop_type) values (1,'branch') returning id into b2;
  insert into shops(organization_id, shop_type) values (1,'branch') returning id into b3;
  insert into profiles(id, role) values (g,'employee'),(s,'employee'),(o,'shop_owner'),(a,'employee');
  insert into user_branches values (g,b1),(g,b2),(g,b3),(s,b1),(o,b1),(o,b2),(o,b3),(a,b1),(a,b2);
  insert into shops(organization_id, shop_type) values (1,'branch') returning id into nb;
  if exists (select 1 from user_branches where user_id=g and branch_id=nb) then pass:=pass+1; raise notice 'PASS 1 group employee gets new branch'; else raise notice 'FAIL 1'; end if;
  if not exists (select 1 from user_branches where user_id=s and branch_id=nb) then pass:=pass+1; raise notice 'PASS 2 single-branch employee untouched'; else raise notice 'FAIL 2'; end if;
  if not exists (select 1 from user_branches where user_id=a and branch_id=nb) then pass:=pass+1; raise notice 'PASS 3 partial-access employee untouched'; else raise notice 'FAIL 3'; end if;
  if not exists (select 1 from user_branches where user_id=o and branch_id=nb) then pass:=pass+1; raise notice 'PASS 4 non-employee untouched'; else raise notice 'FAIL 4'; end if;
  insert into shops(organization_id, shop_type) values (1,'warehouse') returning id into ob;
  if not exists (select 1 from user_branches where branch_id=ob) then pass:=pass+1; raise notice 'PASS 5 warehouse ignored'; else raise notice 'FAIL 5'; end if;
  insert into shops(organization_id, shop_type) values (2,'branch') returning id into ob;
  if not exists (select 1 from user_branches where branch_id=ob) then pass:=pass+1; raise notice 'PASS 6 other org ignored'; else raise notice 'FAIL 6'; end if;
  -- فرع ثانٍ جديد: g لديه الآن كل السابقة (4) فيحصل عليه؛ لا ازدواج
  insert into shops(organization_id, shop_type) values (1,'branch') returning id into ob;
  if (select count(*) from user_branches where user_id=g and branch_id=ob)=1 then pass:=pass+1; raise notice 'PASS 7 chained grant, no duplicate'; else raise notice 'FAIL 7'; end if;
  raise notice 'RESULT % / 7', pass;
end $$;
