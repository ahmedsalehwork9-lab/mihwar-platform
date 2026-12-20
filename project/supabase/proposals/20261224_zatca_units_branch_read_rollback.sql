drop policy if exists zatca_units_read on public.zatca_units;
create policy zatca_units_read on public.zatca_units for select to authenticated using (
  exists (select 1 from public.organizations o where o.id = zatca_units.organization_id and o.owner_id = auth.uid())
  or exists (select 1 from public.organization_members m where m.organization_id = zatca_units.organization_id and m.user_id = auth.uid())
  or exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin)
);
