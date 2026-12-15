-- ⚠️ محلي فقط: يحاكي profiles_guard الحقيقي (نصّه من القاعدة الحية) وhandle_new_user، ويجعل is_admin() يتبع test.admin.
create or replace function public.is_admin() returns boolean language sql as $$ select coalesce(current_setting('test.admin', true), 'false') = 'true' $$;
alter table public.profiles add column if not exists action_permissions jsonb;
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
create or replace function public.handle_new_user() returns trigger language plpgsql security definer as $$ begin insert into public.profiles (id, role) values (new.id, 'shop_owner') on conflict (id) do nothing; return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
alter table public.profiles alter column is_active set default true;
