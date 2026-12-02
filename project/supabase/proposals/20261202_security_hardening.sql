-- =============================================================
-- مقترح تحصين أمني — غير مطبّق. يُطبَّق بنودًا منفصلة بعد موافقتك على كل بند.
-- كله تضييق صلاحيات؛ لا حذف ولا تعديل لبيانات.
-- =============================================================

-- [A] عرضان مفتوحان للزائر غير المسجّل (SECURITY DEFINER views) ------------------
--   organizations_summary (id, name, created_at, branches_count)
--   inventory_transfer_summary (id, status, quantity, created_at, from_shop, to_shop, product_name)
alter view public.organizations_summary set (security_invoker = true);
alter view public.inventory_transfer_summary set (security_invoker = true);
revoke select on public.organizations_summary, public.inventory_transfer_summary from anon;

-- [B] approve_order بلا فحص صلاحية: أي مستخدم مسجّل يعتمد أي طلب ويحرّك المخزون ----
--   الإصلاح: المنفّذ يجب أن يكون مدير منصة أو من فريق المنشأة المورّدة (to_shop). يُدمج الفحص داخل الدالة الحالية دون إعادة كتابتها.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.approve_order(integer)'::regprocedure);
  if position('-- Lock the order' in d) = 0 or position(E'SECURITY DEFINER\nAS' in d) = 0 then
    raise exception 'unexpected approve_order definition; aborting';
  end if;
  d := replace(d, '-- Lock the order',
    E'IF auth.uid() IS NULL OR NOT (public.is_admin() OR EXISTS (SELECT 1 FROM public.orders o0 WHERE o0.id = p_order_id AND public.can_access_branch(o0.to_shop_id::int))) THEN\n    RAISE EXCEPTION ''غير مصرّح باعتماد هذا الطلب'' USING ERRCODE = ''42501'';\n  END IF;\n\n  -- Lock the order');
  d := replace(d, E'SECURITY DEFINER\nAS', E'SECURITY DEFINER\n SET search_path TO ''public''\nAS');
  execute d;
end $$;

-- [C] مرفقات القيود المحاسبية: أي مسجّل يقرأ/يحذف مرفقات أي منشأة (الشرط على الـbucket فقط) --
--   المسار في التطبيق: <orgId>/<entryId>/<file> فنقيّد بالمجلد الأول.
create or replace function public.att_path_org_ok(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select split_part(p_name, '/', 1) ~ '^[0-9]+$'
     and split_part(p_name, '/', 1)::bigint in (select public.my_organizations());
$$;
revoke all on function public.att_path_org_ok(text) from public, anon;
grant execute on function public.att_path_org_ok(text) to authenticated;
drop policy if exists jatt_obj_read   on storage.objects;
drop policy if exists jatt_obj_insert on storage.objects;
drop policy if exists jatt_obj_delete on storage.objects;
create policy jatt_obj_read   on storage.objects for select to authenticated using (bucket_id = 'journal-attachments' and public.att_path_org_ok(name));
create policy jatt_obj_insert on storage.objects for insert to authenticated with check (bucket_id = 'journal-attachments' and public.att_path_org_ok(name));
create policy jatt_obj_delete on storage.objects for delete to authenticated using (bucket_id = 'journal-attachments' and public.att_path_org_ok(name));

-- [D] orders: قراءة الزائر لكل الطلبات (policy public_invoice_verification = true) ----
--   يُطبَّق بعد أن تستخدم صفحة التحقق دالة بأعمدة محدودة (تحتاج تعديل واجهة صغير، أجهّزه عند موافقتك).
-- drop policy "public_invoice_verification" on public.orders;

-- [E] organizations: أي مسجّل يقرأ كل المنشآت (فيها internal_notes وtax_number) --------
--   يُضيَّق إلى: المدير أو منشآتي. يحتاج اختبار الصفحات التي تعرض أسماء منشآت أخرى (تصفح 12 موضعًا).
-- drop policy organizations_select on public.organizations;
-- create policy organizations_select on public.organizations for select to authenticated
--   using (public.is_admin() or id in (select public.my_organizations()));

-- [F] notifications: INSERT بشرط true لكل مسجّل (إغراق/تضليل إشعارات منشآت أخرى) -------
--   يحتاج معرفة من يُدرج الإشعارات (واجهة أم مشغّلات) قبل التضييق.
-- [G] bucket shop-logos / product-images: أي مسجّل يعدّل/يحذف أي ملف. تقييد بمجلد صاحبه بعد معرفة صيغة المسار.
-- [H] Auth: تفعيل Leaked Password Protection من لوحة Supabase (إعداد لا SQL).
