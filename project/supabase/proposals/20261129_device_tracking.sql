-- =============================================================
-- مقترح (لم يُنفَّذ): نظام تتبع الأجهزة لكل مستخدم + صفحة مالك المنصة.
-- إضافة فقط: أعمدة جديدة في organizations + 4 جداول جديدة + دوال RPC. لا يلمس بيانات محاسبية ولا قيودًا تاريخية.
-- القرارات:
--  * مالك المنصة = public.is_admin() (نفس الدور المستخدم في بقية صفحات الأدمن). مدير الشركة ليس is_admin فلا يصل لأي دالة owner_*.
--  * الحد لكل مستخدم (user) لا لكل شركة. الأولوية: حد المستخدم الخاص > حد الشركة > الافتراضي حسب نوع الحساب.
--  * الافتراضي: ديمو 2، مدفوع 3 (دالة device_default_max — عدّلها لتتبع الباقات لاحقًا).
--  * مالك المنصة مُعفى من الحد (حتى لا يُقفل خارج منصته). المستخدم بلا شركة: يُسجَّل جهازه ولا يُطبَّق عليه الحد.
--  * كل الكتابة عبر دوال SECURITY DEFINER فقط؛ لا INSERT/UPDATE/DELETE مباشر من الواجهة.
--  * إنهاء الجلسة = حذف الصف من auth.sessions (يبطل refresh token). access token الحالي قد يبقى صالحًا حتى انتهائه (≤ ساعة)
--    لذلك الواجهة تعيد التحقق كل دقيقة، وهذا هو سقف ما يمكن عمله بلا Auth Hook/سيرفر وسيط.
-- التراجع: 20261129_device_tracking_rollback.sql
-- =============================================================

-- 1) أعمدة الشركة --------------------------------------------------------------
alter table public.organizations
  add column if not exists account_type text not null default 'paid';
alter table public.organizations
  add column if not exists max_devices_per_user integer;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'organizations_account_type_chk') then
    alter table public.organizations add constraint organizations_account_type_chk check (account_type in ('demo','paid'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'organizations_max_devices_chk') then
    alter table public.organizations add constraint organizations_max_devices_chk check (max_devices_per_user is null or max_devices_per_user between 1 and 100);
  end if;
end $$;
comment on column public.organizations.account_type is 'demo | paid — يحدده مالك المنصة';
comment on column public.organizations.max_devices_per_user is 'الحد الأقصى للأجهزة النشطة لكل مستخدم؛ NULL = الافتراضي حسب النوع';

-- 2) الجداول ------------------------------------------------------------------
create table if not exists public.user_devices (
  id            uuid primary key default gen_random_uuid(),
  company_id    bigint references public.organizations(id) on delete set null,
  user_id       uuid not null references auth.users(id) on delete cascade,
  device_id     uuid not null,
  user_agent    text,
  browser       text,
  os            text,
  ip            text,
  session_id    uuid,
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  status        text not null default 'active' check (status in ('active','revoked')),
  revoked_by    uuid,
  revoked_at    timestamptz,
  unique (user_id, device_id)
);
create index if not exists user_devices_company_idx on public.user_devices (company_id);
create index if not exists user_devices_user_status_idx on public.user_devices (user_id, status);

create table if not exists public.user_device_limits (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  max_devices integer not null check (max_devices between 1 and 100),
  set_by      uuid,
  set_at      timestamptz not null default now()
);

create table if not exists public.device_audit_log (
  id             bigint generated always as identity primary key,
  at             timestamptz not null default now(),
  actor_id       uuid,
  action         text not null,
  target_user_id uuid,
  company_id     bigint,
  device_row_id  uuid,
  details        jsonb not null default '{}'::jsonb
);
create index if not exists device_audit_log_at_idx on public.device_audit_log (at desc);
create index if not exists device_audit_log_company_idx on public.device_audit_log (company_id, at desc);

create table if not exists public.device_attempts (
  id        bigint generated always as identity primary key,
  user_id   uuid not null,
  device_id uuid,
  at        timestamptz not null default now(),
  outcome   text not null
);
create index if not exists device_attempts_user_at_idx on public.device_attempts (user_id, at desc);

-- 3) RLS ----------------------------------------------------------------------
alter table public.user_devices       enable row level security;
alter table public.user_device_limits enable row level security;
alter table public.device_audit_log   enable row level security;
alter table public.device_attempts    enable row level security;

drop policy if exists user_devices_select_own on public.user_devices;
create policy user_devices_select_own on public.user_devices for select to authenticated using (user_id = auth.uid());
drop policy if exists user_devices_select_admin on public.user_devices;
create policy user_devices_select_admin on public.user_devices for select to authenticated using (public.is_admin());

revoke all on public.user_devices, public.user_device_limits, public.device_audit_log, public.device_attempts from anon, authenticated;
grant select on public.user_devices to authenticated;   -- محكوم بـ RLS أعلاه؛ لا كتابة مباشرة لأحد

-- 4) دوال مساعدة (داخلية — لا تُمنح للواجهة) -----------------------------------
create or replace function public.device_default_max(p_type text)
returns integer language sql immutable as $$ select case when p_type = 'demo' then 2 else 3 end $$;

create or replace function public.device_user_org(p_user uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s.organization_id from public.profiles p join public.shops s on s.id = p.store_id where p.id = p_user),
    (select s.organization_id from public.shops s where s.owner_id = p_user and s.organization_id is not null order by s.id limit 1),
    (select m.organization_id from public.organization_members m where m.user_id = p_user order by m.id limit 1),
    (select o.id from public.organizations o where o.owner_id = p_user order by o.id limit 1)
  )
$$;

create or replace function public.device_effective_limit(p_user uuid, p_org bigint)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce(
    (select l.max_devices from public.user_device_limits l where l.user_id = p_user),
    (select coalesce(o.max_devices_per_user, public.device_default_max(o.account_type)) from public.organizations o where o.id = p_org),
    public.device_default_max('paid')
  )
$$;

create or replace function public.device_client_ip()
returns text language plpgsql stable set search_path = public as $$
declare h json;
begin
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then return null; end;
  if h is null then return null; end if;
  return left(nullif(btrim(split_part(coalesce(h->>'cf-connecting-ip', h->>'x-forwarded-for', ''), ',', 1)), ''), 64);
end $$;

create or replace function public.device_end_session(p_session uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_session is null then return; end if;
  begin delete from auth.sessions where id = p_session; exception when others then null; end;
end $$;

create or replace function public.device_audit(p_actor uuid, p_action text, p_target uuid, p_company bigint, p_device uuid, p_details jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.device_audit_log(actor_id, action, target_user_id, company_id, device_row_id, details)
  values (p_actor, p_action, p_target, p_company, p_device, coalesce(p_details, '{}'::jsonb))
$$;

create or replace function public.device_require_admin()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end $$;

revoke all on function public.device_default_max(text), public.device_user_org(uuid), public.device_effective_limit(uuid, bigint),
  public.device_client_ip(), public.device_end_session(uuid), public.device_audit(uuid, text, uuid, bigint, uuid, jsonb),
  public.device_require_admin() from public, anon, authenticated;

-- 5) تسجيل الدخول / نبض الجهاز --------------------------------------------------
create or replace function public.device_checkin(p_device_id uuid, p_user_agent text default null, p_browser text default null, p_os text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  sid uuid := nullif(auth.jwt()->>'session_id', '')::uuid;
  org bigint; lim integer; act integer; recent integer; adm boolean; cip text := public.device_client_ip();
  rec public.user_devices%rowtype; new_id uuid;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_device_id is null then raise exception 'device_id required' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));

  org := public.device_user_org(uid);
  adm := coalesce(public.is_admin(), false);
  lim := public.device_effective_limit(uid, org);

  select * into rec from public.user_devices where user_id = uid and device_id = p_device_id;
  if found then
    if rec.status = 'revoked' then
      perform public.device_end_session(sid);
      perform public.device_audit(uid, 'login_refused_revoked', uid, org, rec.id, jsonb_build_object('browser', p_browser, 'os', p_os));
      return jsonb_build_object('status', 'revoked');
    end if;
    update public.user_devices
       set last_seen_at = now(), ip = coalesce(cip, rec.ip), session_id = coalesce(sid, rec.session_id), company_id = org,
           user_agent = coalesce(left(p_user_agent, 400), rec.user_agent),
           browser = coalesce(left(p_browser, 60), rec.browser), os = coalesce(left(p_os, 60), rec.os)
     where id = rec.id;
    select count(*) into act from public.user_devices where user_id = uid and status = 'active';
    return jsonb_build_object('status', 'ok', 'limit', lim, 'active', act);
  end if;

  -- جهاز جديد
  select count(*) into act from public.user_devices where user_id = uid and status = 'active';

  select count(*) into recent from public.device_attempts
   where user_id = uid and at > now() - interval '10 minutes' and outcome in ('registered', 'blocked');
  if recent >= 8 and not adm then
    insert into public.device_attempts(user_id, device_id, outcome) values (uid, p_device_id, 'rate_limited');
    perform public.device_audit(uid, 'login_rate_limited', uid, org, null, jsonb_build_object('device_id', p_device_id));
    perform public.device_end_session(sid);
    return jsonb_build_object('status', 'rate_limited');
  end if;

  if not adm and org is not null and act >= lim then
    insert into public.device_attempts(user_id, device_id, outcome) values (uid, p_device_id, 'blocked');
    perform public.device_audit(uid, 'login_blocked_limit', uid, org, null,
      jsonb_build_object('device_id', p_device_id, 'browser', p_browser, 'os', p_os, 'limit', lim, 'active', act));
    perform public.device_end_session(sid);
    return jsonb_build_object('status', 'limit_reached', 'limit', lim, 'active', act);
  end if;

  insert into public.user_devices(company_id, user_id, device_id, user_agent, browser, os, ip, session_id)
  values (org, uid, p_device_id, left(p_user_agent, 400), left(p_browser, 60), left(p_os, 60), cip, sid)
  returning id into new_id;
  insert into public.device_attempts(user_id, device_id, outcome) values (uid, p_device_id, 'registered');
  perform public.device_audit(uid, 'device_registered', uid, org, new_id, jsonb_build_object('browser', p_browser, 'os', p_os));
  return jsonb_build_object('status', 'ok', 'limit', lim, 'active', act + 1);
end $$;

-- 6) شاشة العميل ---------------------------------------------------------------
create or replace function public.my_devices()
returns table (id uuid, device_id uuid, browser text, os text, ip text, first_seen_at timestamptz, last_seen_at timestamptz, status text)
language sql stable security definer set search_path = public as $$
  select d.id, d.device_id, d.browser, d.os, d.ip, d.first_seen_at, d.last_seen_at, d.status
    from public.user_devices d where d.user_id = auth.uid() order by d.last_seen_at desc
$$;

create or replace function public.remove_my_device(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); rec public.user_devices%rowtype;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select * into rec from public.user_devices where id = p_id and user_id = uid;
  if not found then return jsonb_build_object('removed', false); end if;
  delete from public.user_devices where id = rec.id;
  perform public.device_end_session(rec.session_id);
  perform public.device_audit(uid, 'device_removed_by_user', uid, rec.company_id, rec.id, jsonb_build_object('browser', rec.browser, 'os', rec.os));
  return jsonb_build_object('removed', true, 'device_id', rec.device_id);
end $$;

-- 7) صفحة مالك المنصة (كلها تتطلب is_admin وإلا 42501 = HTTP 403) ----------------
create or replace function public.owner_devices_overview()
returns table (company_id bigint, company_name text, account_type text, max_devices integer, users_count integer,
               active_devices integer, last_activity timestamptz, users_at_limit integer)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.device_require_admin();
  return query
  with u as (select p.id as uid, public.device_user_org(p.id) as org from public.profiles p where coalesce(p.is_admin, false) = false),
  ua as (
    select u.uid, u.org,
      (select count(*) from public.user_devices d where d.user_id = u.uid and d.status = 'active')::int as act,
      (select max(d.last_seen_at) from public.user_devices d where d.user_id = u.uid) as last_seen,
      public.device_effective_limit(u.uid, u.org) as lim
    from u where u.org is not null)
  select o.id, o.name::text, o.account_type, coalesce(o.max_devices_per_user, public.device_default_max(o.account_type)),
         count(ua.uid)::int, coalesce(sum(ua.act), 0)::int, max(ua.last_seen),
         (count(ua.uid) filter (where ua.act >= ua.lim))::int
    from public.organizations o left join ua on ua.org = o.id
   group by o.id, o.name, o.account_type, o.max_devices_per_user
   order by o.name;
end $$;

create or replace function public.owner_company_devices(p_company bigint)
returns table (user_id uuid, email text, full_name text, user_limit integer, limit_overridden boolean, active_count integer,
               device_row_id uuid, device_id uuid, browser text, os text, ip text, user_agent text,
               first_seen_at timestamptz, last_seen_at timestamptz, status text)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.device_require_admin();
  return query
  select p.id, p.email::text, p.full_name::text, public.device_effective_limit(p.id, p_company),
         exists (select 1 from public.user_device_limits l where l.user_id = p.id),
         (select count(*) from public.user_devices x where x.user_id = p.id and x.status = 'active')::int,
         d.id, d.device_id, d.browser, d.os, d.ip, d.user_agent, d.first_seen_at, d.last_seen_at, d.status
    from public.profiles p
    left join public.user_devices d on d.user_id = p.id
   where coalesce(p.is_admin, false) = false and public.device_user_org(p.id) = p_company
   order by p.email, d.last_seen_at desc nulls last;
end $$;

create or replace function public.owner_revoke_device(p_id uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare rec public.user_devices%rowtype;
begin
  perform public.device_require_admin();
  select * into rec from public.user_devices where id = p_id;
  if not found then return jsonb_build_object('revoked', false); end if;
  update public.user_devices set status = 'revoked', revoked_by = auth.uid(), revoked_at = now() where id = rec.id;
  perform public.device_end_session(rec.session_id);
  perform public.device_audit(auth.uid(), 'device_revoked', rec.user_id, rec.company_id, rec.id,
    jsonb_build_object('browser', rec.browser, 'os', rec.os, 'reason', left(p_reason, 300)));
  return jsonb_build_object('revoked', true);
end $$;

create or replace function public.owner_reset_user_devices(p_user uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n integer; org bigint;
begin
  perform public.device_require_admin();
  org := public.device_user_org(p_user);
  delete from public.user_devices where user_id = p_user;
  get diagnostics n = row_count;
  begin delete from auth.sessions where user_id = p_user; exception when others then null; end;
  perform public.device_audit(auth.uid(), 'user_devices_reset', p_user, org, null, jsonb_build_object('removed', n));
  return jsonb_build_object('removed', n);
end $$;

create or replace function public.owner_set_company_limit(p_company bigint, p_max integer, p_type text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.device_require_admin();
  if p_max is not null and (p_max < 1 or p_max > 100) then raise exception 'invalid limit' using errcode = '22023'; end if;
  if p_type is not null and p_type not in ('demo', 'paid') then raise exception 'invalid type' using errcode = '22023'; end if;
  update public.organizations set max_devices_per_user = p_max, account_type = coalesce(p_type, account_type) where id = p_company;
  if not found then return jsonb_build_object('updated', false); end if;
  perform public.device_audit(auth.uid(), 'company_limit_changed', null, p_company, null, jsonb_build_object('max', p_max, 'type', p_type));
  return jsonb_build_object('updated', true);
end $$;

create or replace function public.owner_set_user_limit(p_user uuid, p_max integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare org bigint;
begin
  perform public.device_require_admin();
  if p_max is not null and (p_max < 1 or p_max > 100) then raise exception 'invalid limit' using errcode = '22023'; end if;
  org := public.device_user_org(p_user);
  if p_max is null then
    delete from public.user_device_limits where user_id = p_user;
  else
    insert into public.user_device_limits(user_id, max_devices, set_by) values (p_user, p_max, auth.uid())
    on conflict (user_id) do update set max_devices = excluded.max_devices, set_by = excluded.set_by, set_at = now();
  end if;
  perform public.device_audit(auth.uid(), 'user_limit_changed', p_user, org, null, jsonb_build_object('max', p_max));
  return jsonb_build_object('updated', true);
end $$;

create or replace function public.owner_device_audit(p_company bigint default null, p_limit integer default 200)
returns table (id bigint, at timestamptz, actor_id uuid, actor_email text, action text, target_user_id uuid, target_email text,
               company_id bigint, device_row_id uuid, details jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.device_require_admin();
  return query
  select a.id, a.at, a.actor_id, ap.email::text, a.action, a.target_user_id, tp.email::text, a.company_id, a.device_row_id, a.details
    from public.device_audit_log a
    left join public.profiles ap on ap.id = a.actor_id
    left join public.profiles tp on tp.id = a.target_user_id
   where p_company is null or a.company_id = p_company
   order by a.at desc, a.id desc
   limit least(greatest(coalesce(p_limit, 200), 1), 1000);
end $$;

-- 8) حماية أعمدة الشركة: لا يغيّرها إلا مالك المنصة (نفس نمط قفل التوطين) -------------
create or replace function public.guard_org_devices()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if public.is_admin() then return new; end if;
  if new.account_type is distinct from old.account_type or new.max_devices_per_user is distinct from old.max_devices_per_user then
    raise exception 'Only the platform administrator can change device settings' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_org_devices on public.organizations;
create trigger trg_guard_org_devices before update on public.organizations for each row execute function public.guard_org_devices();

-- 9) الصلاحيات ------------------------------------------------------------------
revoke all on function public.device_checkin(uuid, text, text, text), public.my_devices(), public.remove_my_device(uuid),
  public.owner_devices_overview(), public.owner_company_devices(bigint), public.owner_revoke_device(uuid, text),
  public.owner_reset_user_devices(uuid), public.owner_set_company_limit(bigint, integer, text),
  public.owner_set_user_limit(uuid, integer), public.owner_device_audit(bigint, integer) from public, anon;
grant execute on function public.device_checkin(uuid, text, text, text), public.my_devices(), public.remove_my_device(uuid),
  public.owner_devices_overview(), public.owner_company_devices(bigint), public.owner_revoke_device(uuid, text),
  public.owner_reset_user_devices(uuid), public.owner_set_company_limit(bigint, integer, text),
  public.owner_set_user_limit(uuid, integer), public.owner_device_audit(bigint, integer) to authenticated;
