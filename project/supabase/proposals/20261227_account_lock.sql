-- إيقاف الحساب عند انتهاء التجربة (أو الإيقاف اليدوي) — فرض على مستوى قاعدة البيانات.
-- لم تُطبَّق. تغيّر is_read_only() (تستخدمها ~177 سياسة ro_block_*) فيصبح مستخدم المجموعة الموقوفة «قراءة فقط»
-- على الخادم، بدون المساس بأي سياسة. أدمن المنصة مستثنى. التجربة بلا تاريخ انتهاء لا تنتهي.
-- ⚠ بعد التطبيق: المجموعة 10 «محور» (انتهت 2026-12-22) ستُوقَف فورًا ما لم يُمدَّد تاريخها.

-- 1) هل المجموعة موقوفة؟ (آخر يوم في التجربة يعمل؛ الإيقاف في اليوم التالي بتوقيت المجموعة)
create or replace function public.org_is_locked(p_org bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organizations o
    where o.id = p_org and coalesce(o.is_internal, false) = false
      and ( o.subscription_status in ('suspended', 'expired')
         or (o.subscription_status = 'trial' and o.trial_ends_at is not null
             and o.trial_ends_at < (now() at time zone coalesce(o.timezone, 'Asia/Riyadh'))::date) ));
$$;

-- 2) حساب المستخدم موقوف إذا كان له مجموعات وكلها موقوفة (وليس أدمن منصة)
create or replace function public.my_account_locked() returns boolean
language sql stable security definer set search_path = public as $$
  select not public.is_admin()
     and exists (select 1 from public.my_organizations() m)
     and not exists (select 1 from public.my_organizations() m where not public.org_is_locked(m));
$$;

-- 3) is_read_only: نفس المنطق القديم + الحساب الموقوف
create or replace function public.is_read_only() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select read_only from public.profiles where id = auth.uid()), false)
      or public.my_account_locked();
$$;

-- 4) أدمن المنصة فقط يغيّر الاشتراك (RLS يسمح للمالك بتعديل صف مجموعته، فنمنع تمديده تجربته بنفسه)
create or replace function public.guard_org_subscription() returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if new.subscription_status is distinct from old.subscription_status
     or new.trial_ends_at   is distinct from old.trial_ends_at
     or new.trial_started_at is distinct from old.trial_started_at
     or new.plan is distinct from old.plan then
    raise exception 'Only the platform administrator can change subscription settings' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_org_subscription on public.organizations;
create trigger trg_guard_org_subscription before update on public.organizations for each row execute function public.guard_org_subscription();

-- 5) دالة الأدمن لتغيير الحالة/التمديد (تسجّل في internal_notes)
create or replace function public.platform_set_org_subscription(p_org bigint, p_status text, p_trial_ends date, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Only the platform administrator' using errcode = '42501'; end if;
  if p_status not in ('trial', 'active', 'suspended', 'expired') then raise exception 'Invalid status %', p_status using errcode = '22023'; end if;
  if p_status = 'trial' and p_trial_ends is null then raise exception 'Trial requires an end date' using errcode = '22023'; end if;
  update public.organizations o set
    subscription_status = p_status,
    trial_ends_at = case when p_status = 'trial' then p_trial_ends else o.trial_ends_at end,
    trial_started_at = case when p_status = 'trial' then coalesce(o.trial_started_at, current_date) else o.trial_started_at end,
    internal_notes = concat_ws(E'\n', nullif(o.internal_notes, ''),
      format('[%s] subscription -> %s%s%s', to_char(now(), 'YYYY-MM-DD HH24:MI'), p_status,
             case when p_status = 'trial' then ' until ' || p_trial_ends::text else '' end,
             case when coalesce(p_reason, '') <> '' then ' (' || p_reason || ')' else '' end))
  where o.id = p_org;
  if not found then raise exception 'Organization % not found', p_org using errcode = 'P0002'; end if;
end $$;

revoke all on function public.org_is_locked(bigint), public.my_account_locked(), public.platform_set_org_subscription(bigint, text, date, text) from public, anon;
grant execute on function public.org_is_locked(bigint), public.my_account_locked(), public.platform_set_org_subscription(bigint, text, date, text) to authenticated;
