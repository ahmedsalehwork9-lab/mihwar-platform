-- صلاحية مستقلة لبيانات البنوك في مركز المكتب (office-bank).
-- ⚠️ مقترح فقط: لا يُنفَّذ على القاعدة الحقيقية دون موافقة صريحة. يتطلب جداول المكتب (المرحلة 1).
-- القاعدة: المدير، أو من تحوي قائمة صفحاته (profiles.page_permissions) المعرّف 'office-bank' صراحةً.
-- من لديه «وصول كامل» (page_permissions = null) لا يرى البنوك إلا إن كان مديرًا.
create or replace function public.office_can_bank() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or coalesce((
    select jsonb_typeof(p.page_permissions) = 'array' and p.page_permissions ? 'office-bank'
    from public.profiles p where p.id = auth.uid()), false)
$$;
revoke all on function public.office_can_bank() from public, anon;
grant execute on function public.office_can_bank() to authenticated;

drop policy if exists office_items_sel on public.office_items;
drop policy if exists office_items_ins on public.office_items;
drop policy if exists office_items_upd on public.office_items;
drop policy if exists office_items_del on public.office_items;
create policy office_items_sel on public.office_items for select to authenticated
  using (organization_id in (select public.my_organizations()) and (kind <> 'bank' or public.office_can_bank()));
create policy office_items_ins on public.office_items for insert to authenticated
  with check (organization_id in (select public.my_organizations()) and (kind <> 'bank' or public.office_can_bank()));
create policy office_items_upd on public.office_items for update to authenticated
  using (organization_id in (select public.my_organizations()) and (kind <> 'bank' or public.office_can_bank()))
  with check (organization_id in (select public.my_organizations()) and (kind <> 'bank' or public.office_can_bank()));
create policy office_items_del on public.office_items for delete to authenticated
  using (organization_id in (select public.my_organizations()) and (kind <> 'bank' or public.office_can_bank()));
