-- تراجع عن 20261203_prepaid_excluded_months.sql: يعيد دالتي الحماية لصيغتهما السابقة ويحذف العمود.
-- تنبيه: حذف العمود يفقد قائمة الأشهر المستثناة المسجلة (الأقساط وتواريخها تبقى كما هي).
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
alter table public.gl_prepaid drop column if exists excluded_months;
