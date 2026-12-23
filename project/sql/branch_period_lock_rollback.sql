-- تراجع «إقفال الفترة لكل فرع»: يعيد دالتي الحارس إلى نسخة إقفال المنشأة فقط (كما في 20261222150000) ويحذف دالة الفرع.
-- لا يحذف جدول gl_branch_period_locks (تُحفظ سجلات الإقفال)؛ احذفه يدويًا إن أردت: drop table public.gl_branch_period_locks;
create or replace function public.gl__period_guard_entry()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.bypass_period_lock', true), '') = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'INSERT' then
    if new.status = 'posted' then perform public.gl__check_period(new.organization_id, new.date); end if;
    return new;
  elsif tg_op = 'DELETE' then
    if old.status = 'posted' then perform public.gl__check_period(old.organization_id, old.date); end if;
    return old;
  else
    if old.status is distinct from new.status or old.date is distinct from new.date or old.entry_type is distinct from new.entry_type then
      if old.status = 'posted' then perform public.gl__check_period(old.organization_id, old.date); end if;
      if new.status = 'posted' then perform public.gl__check_period(new.organization_id, new.date); end if;
    end if;
    return new;
  end if;
end $$;
create or replace function public.gl__period_guard_line()
returns trigger language plpgsql security definer set search_path = public as $$
declare e record;
begin
  if coalesce(current_setting('app.bypass_period_lock', true), '') = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'UPDATE'
     and old.entry_id is not distinct from new.entry_id and old.account_id is not distinct from new.account_id
     and old.debit is not distinct from new.debit and old.credit is not distinct from new.credit then
    return new;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    select organization_id, status, date into e from public.gl_journal_entries where id = new.entry_id;
    if found and e.status = 'posted' then perform public.gl__check_period(e.organization_id, e.date); end if;
  end if;
  if tg_op in ('DELETE', 'UPDATE') then
    select organization_id, status, date into e from public.gl_journal_entries where id = old.entry_id;
    if found and e.status = 'posted' then perform public.gl__check_period(e.organization_id, e.date); end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop function if exists public.gl_branch_period_set_lock(bigint, bigint, date, text);
drop function if exists public.gl__check_period_branch(bigint, date, bigint);
