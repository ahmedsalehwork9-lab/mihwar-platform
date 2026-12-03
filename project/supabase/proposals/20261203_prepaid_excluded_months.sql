-- =============================================================
-- مقترح (غير مُطبَّق): استثناء أشهر من توزيع المصروف المقدم + تخطي قسط قادم.
-- يعدّل جدولي المصروفات المقدمة الجديدين فقط (gl_prepaid / gl_prepaid_periods)، ولا يمس أي جدول أو قيد آخر.
--  1) عمود excluded_months: أشهر مستثناة "YYYY-MM" أو "*-MM" (كل سنة). الافتراضي مصفوفة فارغة.
--  2) دالة حماية الأقساط: يُسمح بتغيير due_date للقسط غير المُرحَّل فقط (تخطي شهر). المُرحَّل والمبلغ ورقم القسط يبقون مقفلين.
-- المراجعة مطلوبة من المالك قبل التطبيق على القاعدة الحقيقية.
-- =============================================================
alter table public.gl_prepaid add column if not exists excluded_months text[] not null default '{}';

create or replace function public.gl_prepaid_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.gl_accounts a where a.id = new.prepaid_account_id and a.organization_id = new.organization_id and not a.is_group)
     or not exists (select 1 from public.gl_accounts a where a.id = new.expense_account_id and a.organization_id = new.organization_id and not a.is_group) then
    raise exception 'حسابات المصروف المقدم يجب أن تتبع هذه المنشأة وألا تكون تجميعية' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(new.excluded_months) m where m !~ '^(\d{4}|\*)-(0[1-9]|1[0-2])$') or coalesce(array_length(new.excluded_months, 1), 0) > 240 then
    raise exception 'صيغة الأشهر المستثناة غير صحيحة' using errcode = '22023';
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
    if new.prepaid_id <> old.prepaid_id or new.period_no <> old.period_no or new.amount <> old.amount then
      raise exception 'لا يمكن تعديل بيانات القسط' using errcode = '42501';
    end if;
    -- التاريخ يتغيّر فقط للقسط غير المُرحَّل (تخطي شهر)
    if new.due_date <> old.due_date and (old.entry_id is not null or old.posted_at is not null) then
      raise exception 'القسط مُرحَّل ولا يمكن تغيير تاريخه' using errcode = '42501';
    end if;
    if old.entry_id is not null and new.entry_id is distinct from old.entry_id then
      raise exception 'القسط مُرحَّل ولا يمكن تغيير قيده' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
