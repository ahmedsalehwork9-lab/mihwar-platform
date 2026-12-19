-- =============================================================
-- 20261222_perm_gate_sales_invoices.sql — فرض صلاحية «إنشاء» على فواتير المبيعات في القاعدة (الموجة 2، الجدول الأول).
-- لماذا محفّز وليس سياسة RLS؟ معظم الإنشاء يمر عبر دوال SECURITY DEFINER (post_sales_invoice / post_pos_invoice) تتجاوز RLS،
-- بينما auth.uid() يبقى هو المستخدم المنفِّذ داخلها؛ فمحفّز BEFORE INSERT يغطي المسارين (الدوال + الإدراج المباشر) معًا.
-- المسموح: من يملك «إنشاء» في أي من: فاتورة مبيعات (sales-invoice) أو نقاط البيع (pos) أو عروض الأسعار (quotation: تحويل عرض إلى فاتورة).
-- الدوال الخادمية بلا مستخدم (auth.uid() null) والأدمن: مسموح (has_perm). لا يغيّر أي بيانات قائمة. يعتمد على has_perm (الموجة 1).
-- التراجع: 20261222_perm_gate_sales_invoices_rollback.sql — لا يُنفَّذ على القاعدة الحقيقية إلا بموافقة صريحة.
-- =============================================================
create or replace function public.trg_perm_gate_sales_invoice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.has_perm('sales-invoice', 'create') or public.has_perm('pos', 'create') or public.has_perm('quotation', 'create') then
    return new;
  end if;
  raise exception 'ليست لديك صلاحية إنشاء فواتير مبيعات' using errcode = '42501';
end $$;
revoke all on function public.trg_perm_gate_sales_invoice() from public, anon, authenticated;

drop trigger if exists trg_perm_gate_ins on public.gl_sales_invoices;
create trigger trg_perm_gate_ins before insert on public.gl_sales_invoices for each row execute function public.trg_perm_gate_sales_invoice();
