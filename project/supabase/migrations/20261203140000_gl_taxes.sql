-- =============================================================
-- مقترح (غير مُطبَّق): جدول ضرائب القيود اليدوية الإضافية (نوع مبيعات/مشتريات) مع حقل «ضريبة شاملة السعر».
-- الخيارات الأربعة الجاهزة (مبيعات/مشتريات × شاملة/غير شاملة) تعمل من الواجهة بدون هذا الجدول؛ الجدول لإضافة ضرائب جديدة فقط.
-- يضيف جدولًا جديدًا فقط؛ لا يلمس أي جدول/قيد/دالة موجودة، ولا يغيّر الفواتير أو POS أو COGS.
-- لا حذف: التعطيل فقط (is_active). price_included افتراضيه false.
-- المراجعة مطلوبة من المالك قبل التطبيق على القاعدة الحقيقية.
-- =============================================================
create table if not exists public.gl_taxes (
  id bigint generated always as identity primary key,
  organization_id bigint not null,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  rate numeric(7,4) not null check (rate >= 0 and rate <= 100),
  price_included boolean not null default false,
  kind text not null check (kind in ('sales','purchases')),    -- مبيعات ← حساب ضريبة المخرجات، مشتريات ← حساب ضريبة المدخلات
  vat_account_id bigint not null references public.gl_accounts(id),
  is_active boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists gl_taxes_uq on public.gl_taxes (organization_id, lower(btrim(name)));
create index if not exists gl_taxes_org on public.gl_taxes (organization_id) where is_active;

-- الحسابات المربوطة يجب أن تتبع نفس المنشأة
create or replace function public.gl_taxes_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.gl_accounts a where a.id = new.vat_account_id and a.organization_id = new.organization_id and not a.is_group) then
    raise exception 'حساب الضريبة لا يتبع هذه المنشأة أو أنه حساب تجميعي' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.organization_id <> old.organization_id then
    raise exception 'لا يمكن نقل الضريبة إلى منشأة أخرى' using errcode = '42501';
  end if;
  new.name := btrim(new.name);
  return new;
end $$;
drop trigger if exists gl_taxes_guard on public.gl_taxes;
create trigger gl_taxes_guard before insert or update on public.gl_taxes for each row execute function public.gl_taxes_guard();

alter table public.gl_taxes enable row level security;
drop policy if exists gl_taxes_select on public.gl_taxes;
drop policy if exists gl_taxes_insert on public.gl_taxes;
drop policy if exists gl_taxes_update on public.gl_taxes;
create policy gl_taxes_select on public.gl_taxes for select to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()));
create policy gl_taxes_insert on public.gl_taxes for insert to authenticated
  with check (public.is_admin() or organization_id in (select public.my_organizations()));
create policy gl_taxes_update on public.gl_taxes for update to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()))
  with check (public.is_admin() or organization_id in (select public.my_organizations()));
-- لا سياسة delete عمدًا.

do $$ begin
  if to_regprocedure('public.is_read_only()') is not null then
    execute 'drop policy if exists ro_block_ins on public.gl_taxes';
    execute 'drop policy if exists ro_block_upd on public.gl_taxes';
    execute 'create policy ro_block_ins on public.gl_taxes as restrictive for insert to authenticated with check (not public.is_read_only())';
    execute 'create policy ro_block_upd on public.gl_taxes as restrictive for update to authenticated using (not public.is_read_only()) with check (not public.is_read_only())';
  end if;
end $$;
