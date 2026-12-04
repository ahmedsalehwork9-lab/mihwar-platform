-- تراجع: إعادة سياسة قراءة الزائر لجدول orders (كما كانت: SELECT لـ anon بلا شرط).
create policy "public_invoice_verification" on public.orders for select to anon using (true);
