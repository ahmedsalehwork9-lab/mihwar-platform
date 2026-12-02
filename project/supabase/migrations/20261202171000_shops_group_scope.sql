-- =============================================================
-- تضييق قراءة shops: المنشأة/المجموعة الواحدة فقط (المدير يرى الكل).
-- يُطبَّق بعد نشر الواجهة التي تستخدم get_public_shop / get_order_public_shops.
-- لا يحذف بيانات؛ يستبدل سياستي القراءة المفتوحتين فقط.
-- =============================================================
drop policy if exists "Users can view all shops" on public.shops;
drop policy if exists "public_invoice_shops" on public.shops;

create policy "shops_select_group_scope" on public.shops for select to authenticated
  using (
    public.is_admin()
    or owner_id = auth.uid()
    or id in (select public.my_shop_ids())
    or (organization_id is not null and organization_id in (select public.my_organizations()))
    or (group_id is not null and group_id::bigint in (select public.my_group_ids()))
  );
-- "User can view own shop" القائمة تبقى (owner_id = auth.uid()).
-- الزائر غير المسجّل لا يقرأ الجدول مباشرة؛ الصفحات العامة عبر الدوال أعلاه.
