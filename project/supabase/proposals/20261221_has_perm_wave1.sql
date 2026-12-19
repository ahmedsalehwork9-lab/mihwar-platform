-- =============================================================
-- 20261221_has_perm_wave1.sql — فرض صلاحيات الصفحات/الإجراءات في القاعدة (الموجة 1: الحذف فقط).
-- يعكس منطق الواجهة canDo (src/pages/lib/permModel.ts):
--   أدمن (is_admin أو role='admin') → مسموح · page_permissions فارغ/null = كل الصفحات · الصفحة غير مدرجة → مرفوض ·
--   action_permissions null = كل الإجراءات · وإلا فقط المدرَج للصفحة. (وضع القراءة فقط يحرسه ro_block_* القائم.)
-- النمط مطابق لـ ro_block_*: سياسات RESTRICTIVE (تُضيّق فقط ولا توسّع أي وصول) — حذف السياسة يعيد الحال كما كان.
-- الموجة 1 = DELETE على جداول المستندات فقط (أقل خطرًا من رفض خاطئ؛ الإضافة/التعديل تأتي من مسارات متعددة وتُحلَّل لاحقًا).
-- التراجع: 20261221_has_perm_wave1_rollback.sql — لا يُنفَّذ على القاعدة الحقيقية إلا بموافقة صريحة.
-- =============================================================
create or replace function public.has_perm(p_page text, p_action text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when auth.uid() is null then true                              -- الخدمة/الدوال الخادمية/المحفزات
    else coalesce((
      select case
        when coalesce(p.is_admin, false) or p.role = 'admin' then true
        else (p.page_permissions is null or jsonb_typeof(p.page_permissions) <> 'array' or jsonb_array_length(p.page_permissions) = 0 or p.page_permissions ? p_page)
         and (p.action_permissions is null or jsonb_typeof(p.action_permissions) <> 'object'
              or (jsonb_typeof(p.action_permissions -> p_page) = 'array' and (p.action_permissions -> p_page) ? p_action))
      end
      from public.profiles p where p.id = auth.uid()), true)        -- بلا ملف شخصي: لا نضيف رفضًا (بقية السياسات تحكم)
  end $$;
revoke all on function public.has_perm(text, text) from public, anon;
grant execute on function public.has_perm(text, text) to authenticated;

-- الموجة 1: الحذف على المستندات
do $$
declare r record;
begin
  for r in select * from (values
    ('gl_sales_invoices',   'sales-invoice'),
    ('gl_sales_quotations', 'quotation'),
    ('gl_sales_returns',    'sales-returns'),
    ('gl_purchase_invoices','purchase-invoices'),
    ('gl_purchase_orders',  'purchase-orders'),
    ('gl_purchase_returns', 'purchase-returns'),
    ('gl_supplier_payments','supplier-payments'),
    ('products',            'inventory')
  ) as v(tbl, pg) loop
    execute format('drop policy if exists perm_block_del on public.%I', r.tbl);
    execute format('create policy perm_block_del on public.%I as restrictive for delete to authenticated using (public.has_perm(%L, %L))', r.tbl, r.pg, 'delete');
  end loop;
end $$;
