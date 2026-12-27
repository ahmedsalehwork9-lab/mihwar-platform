-- تراجع إيقاف الحساب: يعيد is_read_only() لتعريفها الأصلي ويزيل ما أُضيف.
create or replace function public.is_read_only() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce((select read_only from public.profiles where id = auth.uid()), false);
$$;
drop trigger if exists trg_guard_org_subscription on public.organizations;
drop function if exists public.guard_org_subscription();
drop function if exists public.platform_set_org_subscription(bigint, text, date, text);
drop function if exists public.my_account_locked();
drop function if exists public.org_is_locked(bigint);
