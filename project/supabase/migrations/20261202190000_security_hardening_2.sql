-- =============================================================
-- تحصين أمني (2): بنود D (دالة عامة للتحقق من الطلب) + E (organizations) + F (notifications) + G (ملفات الشعارات/الصور).
-- إسقاط سياسة orders للزائر (بند D) في ملف منفصل بعد نشر الواجهة.
-- لا حذف بيانات؛ تضييق صلاحيات فقط.
-- =============================================================

-- [D] دالة التحقق العامة: أعمدة محدودة لطلب واحد + أسماء الطرفين -------------------
create or replace function public.get_order_public(p_order bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'status', o.status, 'total_amount', o.total_amount, 'created_at', o.created_at, 'notes', o.notes,
    'from_shop', (select to_jsonb(s) from (select shop_name, logo_url, whatsapp, city, commercial_registration, website from shops where id = o.from_shop_id) s),
    'to_shop',   (select to_jsonb(s) from (select shop_name, logo_url, whatsapp, city, commercial_registration, website from shops where id = o.to_shop_id) s))
  from orders o where o.id = p_order;
$$;
revoke all on function public.get_order_public(bigint) from public;
grant execute on function public.get_order_public(bigint) to anon, authenticated;

-- [E] organizations: المدير أو منشآتي فقط (كان: كل مسجّل يقرأ كل المنشآت مع internal_notes وtax_number) ----
drop policy if exists organizations_select on public.organizations;
create policy organizations_select on public.organizations for select to authenticated
  using (public.is_admin() or owner_id = auth.uid() or id in (select public.my_organizations()));

-- [F] notifications: الإدراج فقط لمنشأتي أو لطرف في طلب أنا طرف فيه (كان: أي مسجّل لأي منشأة) ----
create or replace function public.can_notify_shop(p_shop bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    public.is_admin()
    or p_shop in (select public.my_shop_ids())
    or exists (select 1 from orders o where o.created_at > now() - interval '2 days'
               and ((o.to_shop_id = p_shop   and o.from_shop_id in (select public.my_shop_ids()))
                 or (o.from_shop_id = p_shop and o.to_shop_id   in (select public.my_shop_ids())))));
$$;
revoke all on function public.can_notify_shop(bigint) from public, anon;
grant execute on function public.can_notify_shop(bigint) to authenticated;
drop policy if exists "Allow insert notifications" on public.notifications;
create policy "notifications_insert_scoped" on public.notifications for insert to authenticated
  with check (public.can_notify_shop(shop_id));

-- [G] shop-logos / product-images: التعديل والحذف لرافع الملف أو المدير أو صاحب مجلد shop-<id> (كان: أي مسجّل لأي ملف) ----
create or replace function public.storage_can_modify(p_name text, p_owner text, p_owner_uuid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.uid() is not null and (
    public.is_admin()
    or p_owner = auth.uid()::text
    or p_owner_uuid = auth.uid()
    or (split_part(p_name, '/', 1) ~ '^shop-[0-9]+$' and substr(split_part(p_name, '/', 1), 6)::bigint in (select public.my_shop_ids()))), false);
$$;
revoke all on function public.storage_can_modify(text, text, uuid) from public, anon;
grant execute on function public.storage_can_modify(text, text, uuid) to authenticated;
drop policy if exists "Authenticated logo update" on storage.objects;
drop policy if exists "Authenticated logo delete" on storage.objects;
drop policy if exists "Authenticated update product images" on storage.objects;
drop policy if exists "Authenticated delete product images" on storage.objects;
create policy "logo_update_scoped" on storage.objects for update to authenticated
  using (bucket_id = 'shop-logos' and public.storage_can_modify(name, owner_id, owner));
create policy "logo_delete_scoped" on storage.objects for delete to authenticated
  using (bucket_id = 'shop-logos' and public.storage_can_modify(name, owner_id, owner));
create policy "product_image_update_scoped" on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and public.storage_can_modify(name, owner_id, owner));
create policy "product_image_delete_scoped" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and public.storage_can_modify(name, owner_id, owner));
