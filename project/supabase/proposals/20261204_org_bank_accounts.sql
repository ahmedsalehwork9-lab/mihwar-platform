-- =============================================================
-- مقترح (غير مُطبَّق): الحسابات البنكية للمنشأة (تظهر أسفل عرض السعر والفواتير المطبوعة)
-- + عمود extra لبيانات عرض السعر الإضافية (مرجع، مدة التسليم، البائع، ممثل العميل، عنوان/جوال العميل).
-- يضيف جدولًا جديدًا وعمودًا اختياريًا فقط؛ لا يلمس أي قيد/دالة/فاتورة قائمة. لا حذف: التعطيل فقط (is_active).
-- المراجعة مطلوبة من المالك قبل التطبيق على القاعدة الحقيقية.
-- =============================================================
create table if not exists public.org_bank_accounts (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id),
  bank_name text not null check (char_length(btrim(bank_name)) between 2 and 120),
  bank_name_en text,
  account_holder text,
  account_number text,
  iban text check (iban is null or iban ~ '^[A-Z]{2}[0-9A-Z]{13,32}$'),
  sort_order int not null default 0,
  show_on_docs boolean not null default true,
  is_active boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists org_bank_accounts_org on public.org_bank_accounts (organization_id) where is_active;

alter table public.org_bank_accounts enable row level security;
drop policy if exists org_bank_accounts_select on public.org_bank_accounts;
drop policy if exists org_bank_accounts_insert on public.org_bank_accounts;
drop policy if exists org_bank_accounts_update on public.org_bank_accounts;
create policy org_bank_accounts_select on public.org_bank_accounts for select to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()));
create policy org_bank_accounts_insert on public.org_bank_accounts for insert to authenticated
  with check (public.is_admin() or organization_id in (select public.my_organizations()));
create policy org_bank_accounts_update on public.org_bank_accounts for update to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()))
  with check (public.is_admin() or organization_id in (select public.my_organizations()));
-- لا سياسة delete عمدًا.

do $$ begin
  if to_regprocedure('public.is_read_only()') is not null then
    execute 'drop policy if exists ro_block_ins on public.org_bank_accounts';
    execute 'drop policy if exists ro_block_upd on public.org_bank_accounts';
    execute 'create policy ro_block_ins on public.org_bank_accounts as restrictive for insert to authenticated with check (not public.is_read_only())';
    execute 'create policy ro_block_upd on public.org_bank_accounts as restrictive for update to authenticated using (not public.is_read_only()) with check (not public.is_read_only())';
  end if;
end $$;

-- بيانات عرض السعر الإضافية (اختيارية؛ العروض القديمة تبقى null)
alter table public.gl_sales_quotations add column if not exists extra jsonb;
