-- =============================================================
-- 20261220_org_owner_update_products.sql — يسمح لمالك المنشأة بتحديث أصناف فروع منشأته (مثل تسوية الجرد).
-- السبب: سياسة products UPDATE الحالية تسمح لمالك الفرع فقط (shops.owner_id)، فيُرفض تعديل الرصيد بصمت (0 صفوف) لمالك المجموعة.
-- النطاق: UPDATE فقط، أصناف فروع منشأته فقط. ro_block_upd (للقراءة فقط) يبقى ساريًا.
-- التراجع: 20261220_org_owner_update_products_rollback.sql — لا يُنفَّذ على القاعدة الحقيقية إلا بموافقة صريحة.
-- =============================================================
drop policy if exists "Org owner can update org products" on public.products;
create policy "Org owner can update org products" on public.products
  for update to authenticated
  using (exists (select 1 from public.shops s join public.organizations o on o.id = s.organization_id where s.id = products.shop_id and o.owner_id = auth.uid()))
  with check (exists (select 1 from public.shops s join public.organizations o on o.id = s.organization_id where s.id = products.shop_id and o.owner_id = auth.uid()));
