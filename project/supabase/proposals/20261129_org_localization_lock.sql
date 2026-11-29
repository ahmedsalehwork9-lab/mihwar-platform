-- =============================================================
-- مقترح (لم يُنفَّذ): قفل إعدادات «التوطين» في جدول organizations لمالك المنصة فقط.
-- الدولة/العملة/رمز العملة/المنطقة الزمنية/نسبة الضريبة الافتراضية/بداية السنة المالية/شركة تجريبية
-- لا يغيّرها إلا is_admin() (مالك المنصة). الاستعلامات بلا مستخدم (auth.uid() = null: SQL editor / service role / الهجرات) لا تتأثر.
-- إضافة فقط: دالة + Trigger. لا يمس أي بيانات ولا قيود تاريخية. التراجع: *_rollback.sql
-- =============================================================
create or replace function public.guard_org_localization()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is null then return new; end if;     -- هجرات/خدمة: مسموح
  if public.is_admin() then return new; end if;       -- مالك المنصة: مسموح
  if new.country         is distinct from old.country
  or new.currency        is distinct from old.currency
  or new.currency_symbol is distinct from old.currency_symbol
  or new.timezone        is distinct from old.timezone
  or new.default_tax_rate is distinct from old.default_tax_rate
  or new.fiscal_year_start is distinct from old.fiscal_year_start
  or new.is_internal     is distinct from old.is_internal
  then
    raise exception 'Only the platform administrator can change company localization settings'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_org_localization on public.organizations;
create trigger trg_guard_org_localization
  before update on public.organizations
  for each row execute function public.guard_org_localization();
