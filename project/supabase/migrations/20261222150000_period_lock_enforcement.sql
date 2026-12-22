-- =============================================================
-- إنفاذ إقفال الفترة المحاسبية على مستوى القاعدة + RPC مُدقَّق لتغيير الإقفال.
--
-- الوضع قبل هذا الملف: gl_journal_settings.lock_through موجود، لكن gl__check_period يُستدعى فقط من
-- gl_journal_create / gl_journal_reverse / gl_journal_update_draft / gl_journal_post. أما دوال الترحيل التالية فلا تفحصه:
-- post_sales_invoice, post_pos_invoice, post_purchase_invoice, post_voucher, post_sales_return, post_purchase_return,
-- post_sales_debit_note, post_landed_cost, post_shift_expense, receive_branch_transfer, apply_sale_inventory,
-- apply_sale_return_inventory, convert_gl_sales_quotation_to_invoice — وكذلك الكتابة المباشرة على الجداول.
--
-- ما يفعله هذا الملف (لا حذف لأي بيانات، ولا تعديل لأي قيد):
--  1) gl__check_period: رسالة ثنائية اللغة (تبقى بادئة "period is closed" التي تعتمد عليها الواجهة).
--  2) مُشغّلات على gl_journal_entries / gl_journal_lines تمنع ترحيل/حذف/تعديل مبالغ قيد مرحّل تاريخه ≤ lock_through.
--     مسموح داخل الفترة المغلقة: تعديل الحقول التحليلية فقط (فرع/طرف/ملاحظة) وربط العكس (reversed_by) بقيد في فترة مفتوحة.
--  3) gl_period_set_lock(p_org, p_through, p_reason): للمدير فقط، السبب إلزامي، يرفض الإقفال مع وجود مسودات، ويسجّل في gl_journal_audit.
--  4) تجاوز للصيانة من SQL فقط: select set_config('app.bypass_period_lock','on', true);
--
-- بلا أثر عند التطبيق: lock_through = null لكل المؤسسات حاليًا، فلا يُمنع شيء حتى يُضبط إقفال.
-- =============================================================

create or replace function public.gl__check_period(p_org bigint, p_date date)
returns void language plpgsql security definer set search_path = public as $$
declare lk date;
begin
  select lock_through into lk from public.gl_journal_settings where organization_id = p_org;
  if lk is not null and p_date <= lk then
    raise exception 'period is closed through % (entry date %) — الفترة المحاسبية مغلقة حتى % (تاريخ القيد %)', lk, p_date, lk, p_date
      using errcode = '23514';
  end if;
end $$;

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
    -- التحليلي (فرع الرأس/وصف/ملاحظات/reversed_by) مسموح؛ تغيير الحالة أو التاريخ أو النوع هو المحظور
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
    return new;  -- تغيير تحليلي فقط (فرع/طرف/ملاحظة)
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

drop trigger if exists trg_period_guard_entry on public.gl_journal_entries;
create trigger trg_period_guard_entry before insert or update or delete on public.gl_journal_entries
  for each row execute function public.gl__period_guard_entry();

drop trigger if exists trg_period_guard_line on public.gl_journal_lines;
create trigger trg_period_guard_line before insert or update or delete on public.gl_journal_lines
  for each row execute function public.gl__period_guard_line();

-- تغيير الإقفال بسبب إلزامي وتدقيق (لا upsert مباشر من الواجهة بعد الآن)
create or replace function public.gl_period_set_lock(p_org bigint, p_through date, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare cur date; drafts int;
begin
  perform public.gl__assert_org(p_org);
  if not public.is_admin() then raise exception 'only an administrator can change the period lock — تغيير إقفال الفترة للمدير فقط'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'a reason is required — السبب إلزامي'; end if;
  select lock_through into cur from public.gl_journal_settings where organization_id = p_org;
  if p_through is not null and (cur is null or p_through > cur) then
    select count(*) into drafts from public.gl_journal_entries where organization_id = p_org and status = 'draft' and date <= p_through;
    if drafts > 0 then raise exception 'draft entries exist in the period (%) — توجد % قيود مسودة ضمن الفترة، رحّلها أو احذفها أولًا', drafts, drafts; end if;
  end if;
  insert into public.gl_journal_settings(organization_id, lock_through, updated_at) values (p_org, p_through, now())
    on conflict (organization_id) do update set lock_through = excluded.lock_through, updated_at = now();
  perform public.gl__audit(p_org, null, case when p_through is null or (cur is not null and p_through < cur) then 'period_reopen' else 'period_close' end,
    jsonb_build_object('lock_through', cur), jsonb_build_object('lock_through', p_through), p_reason);
  return jsonb_build_object('before', cur, 'after', p_through);
end $$;

revoke all on function public.gl_period_set_lock(bigint, date, text) from public;
grant execute on function public.gl_period_set_lock(bigint, date, text) to authenticated;
