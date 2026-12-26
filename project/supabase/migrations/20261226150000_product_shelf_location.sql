-- =============================================================
-- موقع الرف لكل صنف (نص حر مثل A-03-2): عمود واحد اختياري في products.
--  * إضافة فقط: لا حذف ولا تعديل لأي بيانات قائمة، ولا أثر محاسبي ولا على الأرصدة.
--  * القيمة الافتراضية NULL؛ الواجهة تتجاهل الحقل بأمان إن لم يوجد العمود بعد.
--  * الحد الأقصى 40 حرفًا (قيد على الأعمدة الجديدة فقط).
-- =============================================================
alter table public.products add column if not exists shelf_location text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'products_shelf_location_len' and conrelid = 'public.products'::regclass) then
    alter table public.products add constraint products_shelf_location_len check (shelf_location is null or char_length(shelf_location) <= 40);
  end if;
end $$;

comment on column public.products.shelf_location is 'موقع الرف/الممر/الصندوق داخل الفرع (نص حر، حتى 40 حرفًا)';
