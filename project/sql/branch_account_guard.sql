-- =============================================================
-- «منع ترحيل فاتورة مبيعات على حساب فرع آخر» — للمراجعة، لم يُنفَّذ.
-- مشكلة: لو كان ربط حسابات فرع (مبيعات/تكلفة/مخزون) يشير لحساب مملوك لفرع آخر (مثل «نسخ الربط» من فرع، أو ربط ناقص)،
-- فالفاتورة تُرحَّل بصمت على إيراد/تكلفة/مخزون فرع آخر. هذا المشغّل يرفضها من الخادم.
--   • BEFORE INSERT على gl_sales_invoices (قيد الفاتورة وأسطره يكونان قد أُنشئا قبل صف الفاتورة في دوال الترحيل).
--   • يرفض إن استخدم أي سطر من قيد الفاتورة حسابًا له branch_id لفرع غير فرع الفاتورة. الحسابات المشتركة (branch_id فارغ) مسموحة.
--   • بلا استثناء للمدير (سلامة بيانات). التجاوز للصيانة من SQL فقط: select set_config('app.bypass_branch_account_guard','on', true);
--   • لا يغيّر أي فاتورة قائمة (فُحصت: لا توجد فاتورة مخالفة)، ولا دوال الترحيل. Idempotent.
-- =============================================================
create or replace function public.gl__guard_branch_accounts()
returns trigger language plpgsql security definer set search_path = public as $$
declare bad record;
begin
  if coalesce(current_setting('app.bypass_branch_account_guard', true), '') = 'on' then return new; end if;
  if new.entry_id is null or new.branch_id is null then return new; end if;
  select a.code, a.name, a.branch_id into bad
    from public.gl_journal_lines l join public.gl_accounts a on a.id = l.account_id
   where l.entry_id = new.entry_id and a.branch_id is not null and a.branch_id <> new.branch_id
   limit 1;
  if found then
    raise exception 'cross-branch account used (% %, owned by branch %, invoice branch %) — الفاتورة تستخدم حسابًا يخص فرعًا آخر (% %، فرع %، فرع الفاتورة %). راجع ربط حسابات الفرع.',
      bad.code, bad.name, bad.branch_id, new.branch_id, bad.code, bad.name, bad.branch_id, new.branch_id using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.gl__guard_branch_accounts() from public, anon, authenticated;
drop trigger if exists trg_branch_account_guard on public.gl_sales_invoices;
create trigger trg_branch_account_guard before insert on public.gl_sales_invoices for each row execute function public.gl__guard_branch_accounts();
