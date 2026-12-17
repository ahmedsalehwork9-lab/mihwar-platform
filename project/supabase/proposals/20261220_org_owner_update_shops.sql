-- =============================================================
-- 20261220_org_owner_update_shops.sql — يسمح لمالك المنشأة (organizations.owner_id) بتعديل بيانات فروع منشأته.
-- السبب: سياسات shops الحالية تسمح بالتعديل لمالك الفرع (shops.owner_id) أو مدير النظام فقط؛ فمالك المجموعة الذي
--        لا يملك الفرع لا يستطيع حفظ بيانات الفرع من «إعدادات الشركة والفروع».
-- النطاق: UPDATE فقط، وفروع منشأته فقط. لا يغيّر سياسات قائمة. ro_block_upd (للقراءة فقط) يبقى ساريًا (restrictive).
-- التراجع: 20261220_org_owner_update_shops_rollback.sql
-- لا يُنفَّذ على القاعدة الحقيقية إلا بموافقة صريحة.
-- =============================================================
drop policy if exists "Org owner can update org shops" on public.shops;
create policy "Org owner can update org shops" on public.shops
  for update to authenticated
  using (exists (select 1 from public.organizations o where o.id = shops.organization_id and o.owner_id = auth.uid()))
  with check (exists (select 1 from public.organizations o where o.id = shops.organization_id and o.owner_id = auth.uid()));
