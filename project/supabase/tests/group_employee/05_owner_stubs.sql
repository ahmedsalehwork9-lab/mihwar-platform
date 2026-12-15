-- ⚠️ محلي فقط. يضيف: organizations/organization_members/permission_audit والدوال الحقيقية _branch_req_can_request و_org_user_ids،
-- والحارسين بنصّهما الحي الحالي (قبل المقترح) وتفعيلهما. يُحمَّل بعد 00_stubs.sql.
create table public.organizations (id bigint primary key, owner_id uuid);
create table public.organization_members (id bigint generated always as identity primary key, organization_id bigint, user_id uuid, role text);
create table public.permission_audit (id bigint generated always as identity primary key, at timestamptz default now(), actor uuid default auth.uid(), target_user uuid, action text not null, before_data jsonb, after_data jsonb, note text);
alter table public.profiles add column if not exists action_permissions jsonb;
alter table auth.users add column if not exists email_confirmed_at timestamptz;
create or replace function public.is_admin() returns boolean language sql as $$ select coalesce(current_setting('test.admin', true), 'false') = 'true' $$;
drop function if exists public._branch_req_can_request(bigint);
create function public._branch_req_can_request(p_org bigint) returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from organizations o where o.id = p_org and o.owner_id = auth.uid())
      or exists (select 1 from organization_members m where m.organization_id = p_org and m.user_id = auth.uid() and m.role in ('owner','admin'));
$$;
create or replace function public._org_user_ids(p_org bigint) returns setof uuid language sql stable security definer set search_path = public as $$
  select p.id from profiles p join shops s on s.id = p.store_id where s.organization_id = p_org
  union select ub.user_id from user_branches ub join shops s on s.id = ub.branch_id where s.organization_id = p_org
  union select m.user_id from organization_members m where m.organization_id = p_org
$$;
create or replace function public.profiles_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if new.id is distinct from old.id or new.is_admin is distinct from old.is_admin or new.role is distinct from old.role or new.is_active is distinct from old.is_active
  or new.store_id is distinct from old.store_id or new.email is distinct from old.email or new.page_permissions is distinct from old.page_permissions or new.action_permissions is distinct from old.action_permissions then
    raise exception 'not allowed to change protected profile fields' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger profiles_guard_trg before update on public.profiles for each row execute function public.profiles_guard();
create or replace function public.profiles_protect_read_only() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.read_only is distinct from old.read_only and auth.uid() is not null and not public.is_admin() then raise exception 'لا يمكن تعديل مستوى القراءة فقط' using errcode = '42501'; end if;
  return new;
end $$;
create trigger profiles_protect_read_only before update on public.profiles for each row execute function public.profiles_protect_read_only();
