-- =============================================================
-- مقترح (غير مُطبَّق): المصروفات المقدمة — سجل التوزيع + أقساطه الشهرية.
-- جدولان جديدان فقط؛ لا يلمس أي جدول/قيد/دالة موجودة (الأصول والإهلاك والفواتير وPOS وCOGS كما هي).
-- لا حذف: الإيقاف فقط. القسط لا يُرحَّل إلا مرة واحدة (قيد فريد + مطالبة atomic عبر posted_at).
-- المراجعة مطلوبة من المالك قبل التطبيق على القاعدة الحقيقية.
-- =============================================================
create table if not exists public.gl_prepaid (
  id bigint generated always as identity primary key,
  organization_id bigint not null,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  total_amount numeric(14,2) not null check (total_amount > 0),
  start_date date not null,
  months integer not null check (months between 1 and 120),
  prepaid_account_id bigint not null references public.gl_accounts(id),
  expense_account_id bigint not null references public.gl_accounts(id),
  branch_id bigint,
  initial_entry_id bigint,
  notes text check (notes is null or char_length(notes) <= 500),
  is_active boolean not null default true,
  stopped_at timestamptz,
  stop_reason text check (stop_reason is null or char_length(stop_reason) <= 300),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (prepaid_account_id <> expense_account_id)
);
create index if not exists gl_prepaid_org on public.gl_prepaid (organization_id, is_active);

create table if not exists public.gl_prepaid_periods (
  id bigint generated always as identity primary key,
  prepaid_id bigint not null references public.gl_prepaid(id),
  organization_id bigint not null,
  period_no integer not null check (period_no >= 1),
  due_date date not null,
  amount numeric(14,2) not null check (amount >= 0),
  entry_id bigint,
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (prepaid_id, period_no)
);
create index if not exists gl_prepaid_periods_due on public.gl_prepaid_periods (organization_id, due_date) where entry_id is null;

-- الحسابات يجب أن تتبع نفس المنشأة وأن تكون غير تجميعية؛ والحقول المالية لا تتغيّر بعد بدء الترحيل
create or replace function public.gl_prepaid_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.gl_accounts a where a.id = new.prepaid_account_id and a.organization_id = new.organization_id and not a.is_group)
     or not exists (select 1 from public.gl_accounts a where a.id = new.expense_account_id and a.organization_id = new.organization_id and not a.is_group) then
    raise exception 'حسابات المصروف المقدم يجب أن تتبع هذه المنشأة وألا تكون تجميعية' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' then
    if new.organization_id <> old.organization_id then raise exception 'لا يمكن نقل السجل إلى منشأة أخرى' using errcode = '42501'; end if;
    if (new.total_amount <> old.total_amount or new.start_date <> old.start_date or new.months <> old.months
        or new.prepaid_account_id <> old.prepaid_account_id or new.expense_account_id <> old.expense_account_id)
       and exists (select 1 from public.gl_prepaid_periods p where p.prepaid_id = old.id and p.entry_id is not null) then
      raise exception 'لا يمكن تعديل مبلغ/مدة/حسابات سجل بدأ ترحيله' using errcode = '42501';
    end if;
  end if;
  new.name := btrim(new.name);
  return new;
end $$;
drop trigger if exists gl_prepaid_guard on public.gl_prepaid;
create trigger gl_prepaid_guard before insert or update on public.gl_prepaid for each row execute function public.gl_prepaid_guard();

create or replace function public.gl_prepaid_periods_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.gl_prepaid h where h.id = new.prepaid_id and h.organization_id = new.organization_id) then
    raise exception 'القسط لا يتبع هذا السجل/المنشأة' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' then
    if new.prepaid_id <> old.prepaid_id or new.period_no <> old.period_no or new.due_date <> old.due_date or new.amount <> old.amount then
      raise exception 'لا يمكن تعديل بيانات القسط' using errcode = '42501';
    end if;
    if old.entry_id is not null and new.entry_id is distinct from old.entry_id then
      raise exception 'القسط مُرحَّل ولا يمكن تغيير قيده' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists gl_prepaid_periods_guard on public.gl_prepaid_periods;
create trigger gl_prepaid_periods_guard before insert or update on public.gl_prepaid_periods for each row execute function public.gl_prepaid_periods_guard();

alter table public.gl_prepaid enable row level security;
alter table public.gl_prepaid_periods enable row level security;
drop policy if exists gl_prepaid_select on public.gl_prepaid;
drop policy if exists gl_prepaid_insert on public.gl_prepaid;
drop policy if exists gl_prepaid_update on public.gl_prepaid;
create policy gl_prepaid_select on public.gl_prepaid for select to authenticated using (public.is_admin() or organization_id in (select public.my_organizations()));
create policy gl_prepaid_insert on public.gl_prepaid for insert to authenticated with check (public.is_admin() or organization_id in (select public.my_organizations()));
create policy gl_prepaid_update on public.gl_prepaid for update to authenticated using (public.is_admin() or organization_id in (select public.my_organizations())) with check (public.is_admin() or organization_id in (select public.my_organizations()));
drop policy if exists gl_prepaid_periods_select on public.gl_prepaid_periods;
drop policy if exists gl_prepaid_periods_insert on public.gl_prepaid_periods;
drop policy if exists gl_prepaid_periods_update on public.gl_prepaid_periods;
create policy gl_prepaid_periods_select on public.gl_prepaid_periods for select to authenticated using (public.is_admin() or organization_id in (select public.my_organizations()));
create policy gl_prepaid_periods_insert on public.gl_prepaid_periods for insert to authenticated with check (public.is_admin() or organization_id in (select public.my_organizations()));
create policy gl_prepaid_periods_update on public.gl_prepaid_periods for update to authenticated using (public.is_admin() or organization_id in (select public.my_organizations())) with check (public.is_admin() or organization_id in (select public.my_organizations()));
-- لا سياسة delete عمدًا.

do $$ begin
  if to_regprocedure('public.is_read_only()') is not null then
    execute 'drop policy if exists ro_block_ins on public.gl_prepaid';
    execute 'drop policy if exists ro_block_upd on public.gl_prepaid';
    execute 'create policy ro_block_ins on public.gl_prepaid as restrictive for insert to authenticated with check (not public.is_read_only())';
    execute 'create policy ro_block_upd on public.gl_prepaid as restrictive for update to authenticated using (not public.is_read_only()) with check (not public.is_read_only())';
    execute 'drop policy if exists ro_block_ins on public.gl_prepaid_periods';
    execute 'drop policy if exists ro_block_upd on public.gl_prepaid_periods';
    execute 'create policy ro_block_ins on public.gl_prepaid_periods as restrictive for insert to authenticated with check (not public.is_read_only())';
    execute 'create policy ro_block_upd on public.gl_prepaid_periods as restrictive for update to authenticated using (not public.is_read_only()) with check (not public.is_read_only())';
  end if;
end $$;
