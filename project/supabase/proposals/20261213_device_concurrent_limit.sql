-- =============================================================
-- 20261213_device_concurrent_limit.sql — حد تسجيل دخول متزامن (3) بدل «سجل أجهزة دائم».
-- مقترح للمراجعة: لا يُنفَّذ على القاعدة الحقيقية إلا بموافقة صريحة. يعتمد على 20261129_device_tracking.sql (مطبّق).
--
-- السلوك الجديد:
--  * الحد الافتراضي 3 لكل مستخدم (ديمو ومدفوع). تبقى تجاوزات مالك المنصة (حد الشركة/المستخدم) سارية كما هي.
--  * الجهاز يُحسب فقط وهو «حي»: آخر نبضة خلال نافذة 10 دقائق (التطبيق ينبض كل دقيقة).
--  * تسجيل الخروج يحرّر المكان فورًا (device_release) — لا يُحفظ الجهاز.
--  * الجهاز الذي أُغلق متصفحه دون خروج يسقط تلقائيًا بعد انتهاء النافذة ويُحذف من السجل (تدقيق: device_expired).
--  * الأجهزة الملغاة من المالك (revoked) تبقى مسجّلة لتبقى محجوبة؛ ولا يحرّرها الخروج.
--  * جهاز غاب أكثر من النافذة ثم عاد: لو الأماكن امتلأت بغيره يُرفض (limit_reached)، وإلا يُقبل ويُحدَّث.
--  * منطق الحجب المتكرر (rate_limited: 8 محاولات جديدة/10 دقائق) كما هو.
-- التراجع: 20261213_device_concurrent_limit_rollback.sql
-- =============================================================

-- 1) الحد الافتراضي 3 للجميع، ونافذة «الجهاز الحي»
create or replace function public.device_default_max(p_type text)
returns integer language sql immutable as $$ select 3 $$;

create or replace function public.device_live_window()
returns interval language sql immutable as $$ select interval '10 minutes' $$;

-- 2) device_checkin: إسقاط الأجهزة المنقطعة قبل العدّ + إعادة فحص الجهاز العائد بعد غياب
create or replace function public.device_checkin(p_device_id uuid, p_user_agent text default null, p_browser text default null, p_os text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  sid uuid := nullif(auth.jwt()->>'session_id', '')::uuid;
  org bigint; lim integer; act integer; recent integer; adm boolean; cip text := public.device_client_ip();
  rec public.user_devices%rowtype; new_id uuid; expired integer;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_device_id is null then raise exception 'device_id required' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));

  org := public.device_user_org(uid);
  adm := coalesce(public.is_admin(), false);
  lim := public.device_effective_limit(uid, org);

  -- أجهزة هذا المستخدم التي توقفت نبضاتها: تُسقط من السجل (لا نحتفظ بالأجهزة). الملغاة (revoked) تبقى.
  with gone as (
    delete from public.user_devices
     where user_id = uid and status = 'active' and device_id <> p_device_id and last_seen_at < now() - public.device_live_window()
    returning id)
  select count(*) into expired from gone;
  if expired > 0 then
    perform public.device_audit(uid, 'device_expired', uid, org, null, jsonb_build_object('count', expired));
  end if;

  select * into rec from public.user_devices where user_id = uid and device_id = p_device_id;
  if found then
    if rec.status = 'revoked' then
      perform public.device_end_session(sid);
      perform public.device_audit(uid, 'login_refused_revoked', uid, org, rec.id, jsonb_build_object('browser', p_browser, 'os', p_os));
      return jsonb_build_object('status', 'revoked');
    end if;
    select count(*) into act from public.user_devices where user_id = uid and status = 'active' and id <> rec.id;
    -- جهاز عاد بعد غياب أطول من النافذة: يحتاج مكانًا كأنه جديد (قد يكون غيره أخذ مكانه)
    if rec.last_seen_at < now() - public.device_live_window() and not adm and org is not null and act >= lim then
      delete from public.user_devices where id = rec.id;
      insert into public.device_attempts(user_id, device_id, outcome) values (uid, p_device_id, 'blocked');
      perform public.device_audit(uid, 'login_blocked_limit', uid, org, null,
        jsonb_build_object('device_id', p_device_id, 'browser', p_browser, 'os', p_os, 'limit', lim, 'active', act, 'returning', true));
      perform public.device_end_session(sid);
      return jsonb_build_object('status', 'limit_reached', 'limit', lim, 'active', act);
    end if;
    update public.user_devices
       set last_seen_at = now(), ip = coalesce(cip, rec.ip), session_id = coalesce(sid, rec.session_id), company_id = org,
           user_agent = coalesce(left(p_user_agent, 400), rec.user_agent),
           browser = coalesce(left(p_browser, 60), rec.browser), os = coalesce(left(p_os, 60), rec.os)
     where id = rec.id;
    return jsonb_build_object('status', 'ok', 'limit', lim, 'active', act + 1);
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

-- 3) تحرير الجهاز عند تسجيل الخروج: يحذف سجل هذا الجهاز النشط للمستخدم الحالي فقط (لا يمس الملغاة ولا أجهزة غيره)
create or replace function public.device_release(p_device_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); rec public.user_devices%rowtype;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select * into rec from public.user_devices where user_id = uid and device_id = p_device_id and status = 'active';
  if not found then return jsonb_build_object('released', false); end if;
  delete from public.user_devices where id = rec.id;
  perform public.device_audit(uid, 'device_released', uid, rec.company_id, rec.id, jsonb_build_object('browser', rec.browser, 'os', rec.os));
  return jsonb_build_object('released', true);
end $$;

revoke all on function public.device_release(uuid), public.device_live_window() from public, anon;
grant execute on function public.device_release(uuid) to authenticated;
