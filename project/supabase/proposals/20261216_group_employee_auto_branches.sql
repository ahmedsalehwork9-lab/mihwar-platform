-- مقترح (لم يُطبَّق): عند إضافة فرع جديد للمنشأة يُمنَح تلقائيًا للموظفين على مستوى المجموعة.
-- «موظف مجموعة» = موظف (role='employee') لديه صف user_branches لكل فروع المنشأة السابقة (عددها ≥ 2). لا أعمدة جديدة.
-- لا يمس أي صف موجود؛ يُدرج فقط صفوفًا ناقصة للفرع الجديد. التراجع: ..._rollback.sql
create or replace function public.trg_shops_grant_group_employees() returns trigger
language plpgsql security definer set search_path = public as $$
declare prev_cnt int;
begin
  if new.shop_type is distinct from 'branch' or new.organization_id is null then return new; end if;
  select count(*) into prev_cnt from shops s where s.organization_id = new.organization_id and s.shop_type = 'branch' and s.id <> new.id;
  if prev_cnt < 2 then return new; end if;
  insert into user_branches(user_id, branch_id)
  select p.id, new.id
    from profiles p
   where p.role = 'employee'
     and (select count(*) from user_branches ub join shops s on s.id = ub.branch_id
           where ub.user_id = p.id and s.organization_id = new.organization_id and s.shop_type = 'branch' and s.id <> new.id) = prev_cnt
     and not exists (select 1 from user_branches x where x.user_id = p.id and x.branch_id = new.id);
  return new;
end $$;

drop trigger if exists shops_grant_group_employees on public.shops;
create trigger shops_grant_group_employees after insert on public.shops
  for each row execute function public.trg_shops_grant_group_employees();
