-- ⚠️ للتجربة المحلية فقط — لا تُشغَّل على القاعدة الحقيقية.
do $$ begin
  begin create role anon nologin; exception when duplicate_object then null; end;
  begin create role authenticated nologin; exception when duplicate_object then null; end;
end $$;
create schema auth;
create table auth.users (id uuid primary key, email text, created_at timestamptz default now(), banned_until timestamptz);
create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.profiles (id uuid primary key, email text, full_name text, phone text, store_id bigint, role text, is_admin boolean default false, is_active boolean default true, page_permissions jsonb, read_only boolean default false);
create table public.shops (id bigint generated always as identity primary key, organization_id bigint, shop_type text);
create table public.user_branches (user_id uuid, branch_id bigint);
create table public.user_requests (id bigint generated always as identity primary key, organization_id bigint, requested_by uuid, status text not null default 'pending', payload jsonb not null, reject_reason text, decided_by uuid, decided_at timestamptz, result_user_id uuid, created_at timestamptz default now());
create function public.is_admin() returns boolean language sql as $$ select true $$;
create function public._branch_req_can_request(p bigint) returns boolean language sql as $$ select true $$;
