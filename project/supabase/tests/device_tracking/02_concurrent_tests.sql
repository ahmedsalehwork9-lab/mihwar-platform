-- اختبارات الحد المتزامن (3) وتحرير الجهاز عند الخروج. شغّل: 00_stubs.sql ثم 20261129_device_tracking.sql ثم 20261213_device_concurrent_limit.sql ثم هذا الملف.
-- (01_tests.sql يخصّ السلوك السابق بحد ديمو=2 ولا يُشغَّل بعد هذا التعديل.)
create schema t;
create function t.ok(c boolean, m text) returns void language plpgsql as $$ begin if c is not true then raise exception 'FAIL: %', m; end if; raise notice 'PASS: %', m; end $$;
create function t.login(u uuid, s uuid) returns void language sql as $$ select set_config('test.uid', u::text, false), set_config('test.jwt', jsonb_build_object('session_id', s)::text, false) $$;
create function t.dev(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function t.sess(n int) returns uuid language sql immutable as $$ select ('11111111-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function t.usr(n int) returns uuid language sql immutable as $$ select ('22222222-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;

insert into auth.users select t.usr(i) from generate_series(1, 4) i;
insert into public.organizations(name, owner_id) values ('Demo Co', null), ('Paid Co', null);
update public.organizations set account_type = 'demo' where name = 'Demo Co';
insert into public.shops(organization_id, owner_id) values (1, null), (2, null);
insert into public.profiles(id, email, full_name, is_admin, store_id) values
 (t.usr(1), 'a@x.com', 'A', false, 1), (t.usr(2), 'b@x.com', 'B', false, 2), (t.usr(3), 'c@x.com', 'C', false, 2), (t.usr(4), 'owner@x.com', 'OWNER', true, null);
insert into auth.sessions(id, user_id) select t.sess(i), t.usr(((i - 1) % 4) + 1) from generate_series(1, 60) i;

do $$ declare r jsonb; n int; st text; begin
  -- 1) الحد الافتراضي 3 حتى للديمو
  perform t.ok(public.device_default_max('demo') = 3 and public.device_default_max('paid') = 3, 'T1 default limit is 3 for demo and paid');
  perform t.login(t.usr(1), t.sess(1)); r := public.device_checkin(t.dev(1), 'UA', 'Chrome', 'Windows');
  perform t.ok(r->>'status' = 'ok' and (r->>'limit')::int = 3, 'T1 demo user sees limit 3');

  -- 2) ثلاثة أجهزة مقبولة والرابع مرفوض
  perform t.login(t.usr(1), t.sess(5)); r := public.device_checkin(t.dev(2), 'UA', 'Firefox', 'Linux');
  perform t.login(t.usr(1), t.sess(9)); r := public.device_checkin(t.dev(3), 'UA', 'Safari', 'iOS');
  perform t.ok(r->>'status' = 'ok' and (r->>'active')::int = 3, 'T2 third device accepted');
  perform t.login(t.usr(1), t.sess(13)); r := public.device_checkin(t.dev(4), 'UA', 'Edge', 'Windows');
  perform t.ok(r->>'status' = 'limit_reached' and (r->>'limit')::int = 3, 'T2 fourth device refused');
  perform t.ok(not exists (select 1 from auth.sessions where id = t.sess(13)), 'T2 refused session terminated');

  -- 3) تسجيل الخروج يحرّر المكان
  perform t.login(t.usr(1), t.sess(5)); r := public.device_release(t.dev(2));
  perform t.ok((r->>'released')::boolean, 'T3 release returns released=true');
  perform t.ok(not exists (select 1 from public.user_devices where user_id = t.usr(1) and device_id = t.dev(2)), 'T3 device row deleted (not remembered)');
  perform t.ok(exists (select 1 from public.device_audit_log where action = 'device_released' and target_user_id = t.usr(1)), 'T3 audit: device_released');
  perform t.login(t.usr(1), t.sess(17)); r := public.device_checkin(t.dev(4), 'UA', 'Edge', 'Windows');
  perform t.ok(r->>'status' = 'ok', 'T3 fourth device accepted after a release');
  perform t.login(t.usr(1), t.sess(5)); r := public.device_release(t.dev(2));
  perform t.ok(not (r->>'released')::boolean, 'T3 releasing an unknown device is a no-op');

  -- 4) الخروج لا يمس أجهزة الآخرين ولا يفك الإلغاء
  perform t.login(t.usr(2), t.sess(2)); r := public.device_checkin(t.dev(21), 'UA', 'Chrome', 'Windows');
  perform t.login(t.usr(3), t.sess(3)); r := public.device_release(t.dev(21));
  perform t.ok(not (r->>'released')::boolean and exists (select 1 from public.user_devices where user_id = t.usr(2) and device_id = t.dev(21)), 'T4 cannot release another user device');
  perform t.login(t.usr(4), t.sess(4)); perform public.owner_revoke_device((select id from public.user_devices where user_id = t.usr(2) and device_id = t.dev(21)));
  perform t.login(t.usr(2), t.sess(2)); r := public.device_release(t.dev(21));
  perform t.ok(not (r->>'released')::boolean and (select status from public.user_devices where user_id = t.usr(2) and device_id = t.dev(21)) = 'revoked', 'T4 release does not unrevoke / delete a revoked device');
  r := public.device_checkin(t.dev(21), 'UA', 'Chrome', 'Windows');
  perform t.ok(r->>'status' = 'revoked', 'T4 revoked device still refused after release attempt');

  -- 5) جهاز توقفت نبضاته يسقط ويُحرَّر مكانه تلقائيًا
  update public.user_devices set last_seen_at = now() - interval '11 minutes' where user_id = t.usr(1) and device_id = t.dev(1);
  perform t.login(t.usr(1), t.sess(21)); r := public.device_checkin(t.dev(5), 'UA', 'Opera', 'Mac');
  perform t.ok(r->>'status' = 'ok', 'T5 new device accepted because a silent device expired');
  perform t.ok(not exists (select 1 from public.user_devices where user_id = t.usr(1) and device_id = t.dev(1)), 'T5 silent device removed from the registry');
  perform t.ok(exists (select 1 from public.device_audit_log where action = 'device_expired' and target_user_id = t.usr(1)), 'T5 audit: device_expired');
  update public.user_devices set last_seen_at = now() - interval '9 minutes' where user_id = t.usr(1) and device_id = t.dev(3);
  perform t.login(t.usr(1), t.sess(25)); r := public.device_checkin(t.dev(6), 'UA', 'Brave', 'Linux');
  perform t.ok(r->>'status' = 'limit_reached', 'T5 device silent for 9 min (< window) still counts');

  -- 6) جهاز عاد بعد غياب أطول من النافذة وقد امتلأت الأماكن بغيره: يُرفض
  update public.user_devices set last_seen_at = now() - interval '12 minutes' where user_id = t.usr(1) and device_id = t.dev(3);
  perform t.login(t.usr(4), t.sess(4)); perform public.owner_set_user_limit(t.usr(1), 2);
  perform t.login(t.usr(1), t.sess(29)); r := public.device_checkin(t.dev(3), 'UA', 'Safari', 'iOS');
  perform t.ok(r->>'status' = 'limit_reached', 'T6 returning device after long absence refused when slots are taken');
  perform t.ok(not exists (select 1 from public.user_devices where user_id = t.usr(1) and device_id = t.dev(3)), 'T6 its stale row is dropped');

  -- 7) جهاز عاد خلال النافذة: يُقبل ويحدَّث دائمًا
  perform t.login(t.usr(4), t.sess(4)); perform public.owner_set_user_limit(t.usr(1), 3);
  perform t.login(t.usr(1), t.sess(33)); r := public.device_checkin(t.dev(5), 'UA', 'Opera', 'Mac');
  perform t.ok(r->>'status' = 'ok', 'T7 live device heartbeat accepted');

  -- 8) تجاوز المالك للحد ما زال سارياً
  perform t.login(t.usr(4), t.sess(4)); perform public.owner_set_user_limit(t.usr(2), 5);
  perform t.login(t.usr(2), t.sess(2));
  for i in 31..36 loop r := public.device_checkin(t.dev(i), 'UA', 'C', 'W'); end loop;
  select count(*) into n from public.user_devices where user_id = t.usr(2) and status = 'active';
  perform t.ok(n = 5, 'T8 per-user override (5) still applies');

  -- 9) صلاحيات
  set local role anon; begin perform public.device_release(t.dev(1)); st := 'none'; exception when others then st := sqlstate; end; reset role;
  perform t.ok(st = '42501', 'T9 anon cannot execute device_release');
  perform t.ok(has_function_privilege('authenticated', 'public.device_release(uuid)', 'execute'), 'T9 authenticated can execute device_release');
end $$;
