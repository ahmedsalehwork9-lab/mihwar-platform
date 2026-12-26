-- تراجع «موقع الرف»: يحذف العمود الجديد فقط (تضيع مواقع الرفوف المدخلة؛ لا أثر محاسبي ولا على الأرصدة).
alter table public.products drop constraint if exists products_shelf_location_len;
alter table public.products drop column if exists shelf_location;
