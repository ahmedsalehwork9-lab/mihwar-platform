-- =============================================================
-- مُطبَّق على قاعدة الإنتاج بموافقة صريحة بتاريخ 2026-12-10 (migration: zatca_national_address) وتم التحقق بعده.
-- (كان مقترحًا): حقول «العنوان الوطني» المطلوبة للفاتورة الإلكترونية (ZATCA المرحلة 2).
-- • إضافة أعمدة اختيارية (nullable) فقط؛ لا حذف ولا تعديل لبيانات أو قيود قائمة، ولا تغيير على القيود المحاسبية.
-- • shops: عنوان البائع (البائع = المنشأة/الفرع). عمود city موجود أصلًا فلا يُضاف.
-- • gl_parties: عنوان المشتري للفاتورة القياسية (B2B). عمود address النصي الحر يبقى كما هو.
-- • الصيغ حسب الهيئة: رقم المبنى 4 أرقام، الرمز البريدي 5 أرقام. القيم الفارغة مسموحة (لا يتأثر السجل القديم).
-- • RLS: لا تغيير؛ الأعمدة الجديدة تتبع سياسات الجدول القائمة. الدوال العامة تختار أعمدة بعينها فلا تكشف الجديدة.
-- • التراجع: 20261210_zatca_national_address_rollback.sql (يحذف الأعمدة الجديدة فقط).
-- يُنفَّذ يدويًا بعد مراجعتك وموافقتك الصريحة. لا يُنفَّذ تلقائيًا.
-- =============================================================
begin;

alter table public.shops
  add column if not exists street_name text,
  add column if not exists building_number text,
  add column if not exists district text,
  add column if not exists postal_code text;

alter table public.gl_parties
  add column if not exists street_name text,
  add column if not exists building_number text,
  add column if not exists district text,
  add column if not exists city text,
  add column if not exists postal_code text;

-- صيغ الهيئة (تتجاهل الفارغ): نضيف القيود فقط إن لم تكن موجودة
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'shops_building_number_fmt') then
    alter table public.shops add constraint shops_building_number_fmt check (building_number is null or building_number ~ '^[0-9]{4}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'shops_postal_code_fmt') then
    alter table public.shops add constraint shops_postal_code_fmt check (postal_code is null or postal_code ~ '^[0-9]{5}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'gl_parties_building_number_fmt') then
    alter table public.gl_parties add constraint gl_parties_building_number_fmt check (building_number is null or building_number ~ '^[0-9]{4}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'gl_parties_postal_code_fmt') then
    alter table public.gl_parties add constraint gl_parties_postal_code_fmt check (postal_code is null or postal_code ~ '^[0-9]{5}$');
  end if;
end $$;

comment on column public.shops.building_number is 'ZATCA: رقم المبنى (4 أرقام) — العنوان الوطني للبائع';
comment on column public.shops.postal_code     is 'ZATCA: الرمز البريدي (5 أرقام) — العنوان الوطني للبائع';
comment on column public.gl_parties.building_number is 'ZATCA: رقم مبنى المشتري (4 أرقام) للفاتورة القياسية';
comment on column public.gl_parties.postal_code     is 'ZATCA: الرمز البريدي للمشتري (5 أرقام) للفاتورة القياسية';

commit;

-- تحقق بعد التنفيذ (قراءة فقط):
-- select column_name from information_schema.columns where table_schema='public' and table_name in ('shops','gl_parties')
--   and column_name in ('street_name','building_number','district','city','postal_code') order by table_name, column_name;
-- select polname from pg_policy where polrelid in ('public.shops'::regclass,'public.gl_parties'::regclass);  -- السياسات كما هي
