-- [D-2] يُطبَّق بعد نشر الواجهة التي تستخدم get_order_public: إغلاق قراءة الزائر لجدول orders.
drop policy if exists "public_invoice_verification" on public.orders;
