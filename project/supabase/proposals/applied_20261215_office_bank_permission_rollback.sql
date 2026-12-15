-- تراجع: البنوك للمدير فقط كما كانت.
drop policy if exists office_items_sel on public.office_items;
drop policy if exists office_items_ins on public.office_items;
drop policy if exists office_items_upd on public.office_items;
drop policy if exists office_items_del on public.office_items;
create policy office_items_sel on public.office_items for select to authenticated using (organization_id in (select public.my_organizations()) and (kind <> 'bank' or public.is_admin()));
create policy office_items_ins on public.office_items for insert to authenticated with check (organization_id in (select public.my_organizations()) and (kind <> 'bank' or public.is_admin()));
create policy office_items_upd on public.office_items for update to authenticated using (organization_id in (select public.my_organizations()) and (kind <> 'bank' or public.is_admin())) with check (organization_id in (select public.my_organizations()) and (kind <> 'bank' or public.is_admin()));
create policy office_items_del on public.office_items for delete to authenticated using (organization_id in (select public.my_organizations()) and (kind <> 'bank' or public.is_admin()));
drop function if exists public.office_can_bank();
