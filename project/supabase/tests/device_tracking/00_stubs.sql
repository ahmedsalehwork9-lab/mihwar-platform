-- ⚠️ للتجربة على قاعدة محلية/مؤقتة فقط — لا تُشغَّل أبدًا على القاعدة الحقيقية.
-- يحاكي أدنى ما يلزم من مخطط Supabase (auth + الجداول التي يقرأها نظام الأجهزة).
do $$ begin
  begin create role anon nologin; exception when duplicate_object then null; end;
  begin create role authenticated nologin; exception when duplicate_object then null; end;
end $$;
create schema auth;
create table auth.users (id uuid primary key);
create table auth.sessions (id uuid primary key, user_id uuid not null);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('test.jwt', true), ''), '{}')::jsonb $$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.uid(), auth.jwt() to anon, authenticated;
create table public.organizations (id bigint generated always as identity primary key, name text, owner_id uuid);
create table public.profiles (id uuid primary key references auth.users(id), email text, full_name text, is_admin boolean default false, store_id bigint);
create table public.shops (id bigint generated always as identity primary key, organization_id bigint, owner_id uuid);
create table public.organization_members (id bigint generated always as identity primary key, organization_id bigint, user_id uuid, role text);
create function public.is_admin() returns boolean language sql stable security definer set search_path = public as
  $$ select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false) $$;
grant execute on function public.is_admin() to anon, authenticated;
grant select, update on public.organizations to authenticated;
