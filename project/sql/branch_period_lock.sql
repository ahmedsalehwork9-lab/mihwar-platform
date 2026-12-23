-- =============================================================
-- «إقفال الفترة لكل فرع» — للمراجعة، لم يُنفَّذ.
-- يضيف طبقة إقفال خاصة بالفرع فوق إقفال المنشأة (gl_journal_settings.lock_through) دون المساس به:
--   • جدول gl_branch_period_locks (منشأة، فرع) → lock_through. القراءة لأعضاء المنشأة، والكتابة عبر الدالة فقط (لا سياسات كتابة).
--   • القيد/السطر المرحَّل بتاريخ <= إقفال فرعه ممنوع إضافته أو تعديله أو حذفه (نفس منطق إقفال المنشأة).
--   • السطر بلا فرع يخضع لإقفال المنشأة فقط. تغيير فرع سطر مرحَّل يُمنع إن كان الفرع القديم أو الجديد مُقفلًا في تاريخ القيد.
--   • الدالة gl_branch_period_set_lock(p_org, p_branch, p_through, p_reason): للمدير فقط، السبب إلزامي، ترفض الإقفال مع وجود
--     مسودات للفرع في الفترة، وتسجّل في gl_journal_audit (branch_period_close / branch_period_reopen). p_through = null يُعيد الفتح.
--   • التجاوز للصيانة من SQL فقط: select set_config('app.bypass_period_lock','on', true);  (كما في إقفال المنشأة)
-- لا يغيّر أي بيانات قائمة؛ بلا صفوف في الجدول لا يُمنع شيء. يستبدل دالتي الحارس gl__period_guard_entry / gl__period_guard_line
-- بنسختين تحتفظان بكل سلوك الإقفال الحالي وتضيفان فحص الفرع. Idempotent.
-- =============================================================
create table if not exists public.gl_branch_period_locks (
  organization_id bigint not null,
  branch_id       bigint not null,
  lock_through    date   not null,
  updated_at      timestamptz not null default now(),
  updated_by      uuid default auth.uid(),
  primary key (organization_id, branch_id)
);
alter table public.gl_branch_period_locks enable row level security;
drop policy if exists bpl_select on public.gl_branch_period_locks;
create policy bpl_select on public.gl_branch_period_locks for select to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()));
revoke all on public.gl_branch_period_locks from public, anon;
revoke insert, update, delete on public.gl_branch_period_locks from authenticated;
grant select on public.gl_branch_period_locks to authenticated;

create or replace function public.gl__check_period_branch(p_org bigint, p_date date, p_branch bigint)
returns void language plpgsql security definer set search_path = public as $$
declare lk date;
begin
  if p_branch is null then return; end if;
  select lock_through into lk from public.gl_branch_period_locks where organization_id = p_org and branch_id = p_branch;
  if lk is not null and p_date <= lk then
    raise exception 'branch period is closed through % (entry date %) — فترة الفرع مقفلة حتى % (تاريخ القيد %)', lk, p_date, lk, p_date
      using errcode = '23514';
  end if;
end $$;
revoke all on function public.gl__check_period_branch(bigint, date, bigint) from public, anon, authenticated;

create or replace function public.gl__period_guard_entry()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.bypass_period_lock', true), '') = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'INSERT' then
    if new.status = 'posted' then
      perform public.gl__check_period(new.organization_id, new.date);
      perform public.gl__check_period_branch(new.organization_id, new.date, new.branch_id);
    end if;
    return new;
  elsif tg_op = 'DELETE' then
    if old.status = 'posted' then
      perform public.gl__check_period(old.organization_id, old.date);
      perform public.gl__check_period_branch(old.organization_id, old.date, old.branch_id);
    end if;
    return old;
  else
    if old.status is distinct from new.status or old.date is distinct from new.date or old.entry_type is distinct from new.entry_type
       or old.branch_id is distinct from new.branch_id then
      if old.status = 'posted' then
        perform public.gl__check_period(old.organization_id, old.date);
        perform public.gl__check_period_branch(old.organization_id, old.date, old.branch_id);
      end if;
      if new.status = 'posted' then
        perform public.gl__check_period(new.organization_id, new.date);
        perform public.gl__check_period_branch(new.organization_id, new.date, new.branch_id);
      end if;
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
    -- تغيير تحليلي: مسموح، إلا نقل السطر من/إلى فرع مُقفل
    if old.branch_id is distinct from new.branch_id then
      select organization_id, status, date into e from public.gl_journal_entries where id = new.entry_id;
      if found and e.status = 'posted' then
        perform public.gl__check_period_branch(e.organization_id, e.date, old.branch_id);
        perform public.gl__check_period_branch(e.organization_id, e.date, new.branch_id);
      end if;
    end if;
    return new;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    select organization_id, status, date into e from public.gl_journal_entries where id = new.entry_id;
    if found and e.status = 'posted' then
      perform public.gl__check_period(e.organization_id, e.date);
      perform public.gl__check_period_branch(e.organization_id, e.date, new.branch_id);
    end if;
  end if;
  if tg_op in ('DELETE', 'UPDATE') then
    select organization_id, status, date into e from public.gl_journal_entries where id = old.entry_id;
    if found and e.status = 'posted' then
      perform public.gl__check_period(e.organization_id, e.date);
      perform public.gl__check_period_branch(e.organization_id, e.date, old.branch_id);
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create or replace function public.gl_branch_period_set_lock(p_org bigint, p_branch bigint, p_through date, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare cur date; drafts int;
begin
  perform public.gl__assert_org(p_org);
  if not public.is_admin() then raise exception 'only an administrator can change the period lock — تغيير إقفال الفترة للمدير فقط'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'a reason is required — السبب إلزامي'; end if;
  if not exists (select 1 from public.shops s where s.id = p_branch and s.organization_id = p_org) then raise exception 'branch does not belong to the organization — الفرع لا يتبع المنشأة'; end if;
  select lock_through into cur from public.gl_branch_period_locks where organization_id = p_org and branch_id = p_branch;
  if p_through is not null and (cur is null or p_through > cur) then
    select count(*) into drafts from public.gl_journal_entries e
      where e.organization_id = p_org and e.status = 'draft' and e.date <= p_through
        and (e.branch_id = p_branch or exists (select 1 from public.gl_journal_lines l where l.entry_id = e.id and l.branch_id = p_branch));
    if drafts > 0 then raise exception 'draft entries exist in the period (%) — توجد % قيود مسودة للفرع ضمن الفترة، رحّلها أو احذفها أولًا', drafts, drafts; end if;
  end if;
  if p_through is null then
    delete from public.gl_branch_period_locks where organization_id = p_org and branch_id = p_branch;
  else
    insert into public.gl_branch_period_locks(organization_id, branch_id, lock_through, updated_at, updated_by) values (p_org, p_branch, p_through, now(), auth.uid())
      on conflict (organization_id, branch_id) do update set lock_through = excluded.lock_through, updated_at = now(), updated_by = auth.uid();
  end if;
  perform public.gl__audit(p_org, null, case when p_through is null or (cur is not null and p_through < cur) then 'branch_period_reopen' else 'branch_period_close' end,
    jsonb_build_object('branch_id', p_branch, 'lock_through', cur), jsonb_build_object('branch_id', p_branch, 'lock_through', p_through), p_reason);
  return jsonb_build_object('branch_id', p_branch, 'before', cur, 'after', p_through);
end $$;
revoke all on function public.gl_branch_period_set_lock(bigint, bigint, date, text) from public, anon;
grant execute on function public.gl_branch_period_set_lock(bigint, bigint, date, text) to authenticated;
