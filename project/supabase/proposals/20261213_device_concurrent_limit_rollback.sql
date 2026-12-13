-- تراجع عن الحد المتزامن: يعيد نسخة device_checkin السابقة (20261129) والافتراضي القديم (ديمو 2 / مدفوع 3).
-- لا يعيد الأجهزة التي أُسقطت تلقائيًا (تعود تسجّل نفسها عند أول نبضة).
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
create or replace function public.device_default_max(p_type text)
returns integer language sql immutable as $$ select case when p_type = 'demo' then 2 else 3 end $$;
drop function if exists public.device_release(uuid);
drop function if exists public.device_live_window();
