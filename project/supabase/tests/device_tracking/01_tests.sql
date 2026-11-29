-- اختبارات منطق نظام الأجهزة على قاعدة مؤقتة. شغّل 00_stubs.sql ثم المقترح 20261129_device_tracking.sql ثم هذا الملف.
create schema t;
create function t.ok(c boolean, m text) returns void language plpgsql as $$ begin if c is not true then raise exception 'FAIL: %', m; end if; raise notice 'PASS: %', m; end $$;
create function t.login(u uuid, s uuid) returns void language sql as $$ select set_config('test.uid', u::text, false), set_config('test.jwt', jsonb_build_object('session_id', s)::text, false) $$;
create function t.dev(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function t.sess(n int) returns uuid language sql immutable as $$ select ('11111111-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function t.usr(n int) returns uuid language sql immutable as $$ select ('22222222-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;

-- بيانات: شركة ديمو (حد 2) فيها A,B ؛ شركة مدفوعة (حد 3) فيها C ؛ D مدير شركة الديمو (ليس is_admin) ؛ OWNER مالك المنصة ؛ E بلا شركة
insert into auth.users select t.usr(i) from generate_series(1, 7) i;
insert into public.organizations(name, owner_id) values ('Demo Co', t.usr(4)), ('Paid Co', null);
update public.organizations set account_type = 'demo' where name = 'Demo Co';
insert into public.shops(organization_id, owner_id) values (1, null), (2, null);
insert into public.profiles(id, email, full_name, is_admin, store_id) values
 (t.usr(1), 'a@x.com', 'A', false, 1), (t.usr(2), 'b@x.com', 'B', false, 1), (t.usr(3), 'c@x.com', 'C', false, 2),
 (t.usr(4), 'd@x.com', 'D', false, null), (t.usr(5), 'owner@x.com', 'OWNER', true, null), (t.usr(6), 'e@x.com', 'E', false, null);
insert into auth.sessions(id, user_id) select t.sess(i), t.usr(((i - 1) % 6) + 1) from generate_series(1, 30) i;

do $$ declare r jsonb; n int; st text; begin
  -- 1) تسجيل جهاز جديد
  perform t.login(t.usr(1), t.sess(1));
  r := public.device_checkin(t.dev(1), 'UA1', 'Chrome', 'Windows');
  perform t.ok(r->>'status' = 'ok' and (r->>'limit')::int = 2, 'T1 new device registered under limit (demo limit=2)');
  perform t.ok((select count(*) from public.user_devices where user_id = t.usr(1)) = 1, 'T1 row stored');
  perform t.ok((select company_id from public.user_devices where user_id = t.usr(1)) = 1, 'T1 company_id resolved from profile store');
  perform t.ok(exists (select 1 from public.device_audit_log where action = 'device_registered' and target_user_id = t.usr(1)), 'T1 audit: device_registered');

  -- 2) نفس الجهاز مرة أخرى = تحديث last_seen فقط
  update public.user_devices set last_seen_at = now() - interval '1 day' where user_id = t.usr(1);
  r := public.device_checkin(t.dev(1), 'UA1', 'Chrome', 'Windows');
  perform t.ok(r->>'status' = 'ok' and (select count(*) from public.user_devices where user_id = t.usr(1)) = 1, 'T2 known device: no duplicate row');
  perform t.ok((select last_seen_at from public.user_devices where user_id = t.usr(1)) > now() - interval '1 minute', 'T2 last_seen_at refreshed');

  -- 3) جهاز ثانٍ ثم ثالث (مرفوض + إنهاء الجلسة)
  perform t.login(t.usr(1), t.sess(7));
  r := public.device_checkin(t.dev(2), 'UA2', 'Firefox', 'Linux');
  perform t.ok(r->>'status' = 'ok', 'T3 second device accepted');
  perform t.login(t.usr(1), t.sess(13));
  r := public.device_checkin(t.dev(3), 'UA3', 'Safari', 'iOS');
  perform t.ok(r->>'status' = 'limit_reached' and (r->>'limit')::int = 2, 'T3 third device refused at limit');
  perform t.ok(not exists (select 1 from public.user_devices where device_id = t.dev(3)), 'T3 refused device not stored');
  perform t.ok(not exists (select 1 from auth.sessions where id = t.sess(13)), 'T3 refused session terminated server-side');
  perform t.ok(exists (select 1 from public.device_audit_log where action = 'login_blocked_limit' and target_user_id = t.usr(1)), 'T3 audit: login_blocked_limit');

  -- 4) الحد لكل مستخدم: B في نفس الشركة غير متأثر بامتلاء A
  perform t.login(t.usr(2), t.sess(2));
  r := public.device_checkin(t.dev(11), 'UA', 'Chrome', 'Mac');
  perform t.ok(r->>'status' = 'ok', 'T4 other user in same company unaffected (per-user limit)');

  -- 5) مالك المنصة يرفع حد A ثم يدخل الجهاز الثالث
  perform t.login(t.usr(5), t.sess(5));
  perform public.owner_set_user_limit(t.usr(1), 3);
  perform t.login(t.usr(1), t.sess(19));
  r := public.device_checkin(t.dev(3), 'UA3', 'Safari', 'iOS');
  perform t.ok(r->>'status' = 'ok' and (r->>'limit')::int = 3, 'T5 per-user override raises limit');
  perform t.ok(exists (select 1 from public.device_audit_log where action = 'user_limit_changed' and actor_id = t.usr(5)), 'T5 audit: user_limit_changed with actor');

  -- 6) إلغاء جهاز: يُرفض فورًا وتنتهي جلسته
  perform t.login(t.usr(5), t.sess(5));
  perform public.owner_revoke_device((select id from public.user_devices where user_id = t.usr(1) and device_id = t.dev(1)), 'test');
  perform t.ok((select status from public.user_devices where user_id = t.usr(1) and device_id = t.dev(1)) = 'revoked', 'T6 device revoked');
  perform t.ok(not exists (select 1 from auth.sessions where id = t.sess(1)), 'T6 revoked device session terminated');
  perform t.login(t.usr(1), t.sess(25));
  r := public.device_checkin(t.dev(1), 'UA1', 'Chrome', 'Windows');
  perform t.ok(r->>'status' = 'revoked', 'T6 revoked device refused immediately');
  perform t.ok(not exists (select 1 from auth.sessions where id = t.sess(25)), 'T6 session of refused revoked device terminated');
  perform t.ok(exists (select 1 from public.device_audit_log where action = 'device_revoked' and actor_id = t.usr(5)), 'T6 audit: device_revoked');
  perform t.ok((select count(*) from public.user_devices where user_id = t.usr(1) and status = 'active') = 2, 'T6 revoked device does not count toward limit');

  -- 7) صلاحيات: غير المالك (مدير الشركة D) يحصل 42501 على كل دوال owner_*
  perform t.login(t.usr(4), t.sess(4));
  begin perform * from public.owner_devices_overview(); st := 'none'; exception when others then st := sqlstate; end;
  perform t.ok(st = '42501', 'T7 non-owner: owner_devices_overview -> 42501 (403)');
  begin perform * from public.owner_company_devices(1); st := 'none'; exception when others then st := sqlstate; end;
  perform t.ok(st = '42501', 'T7 non-owner: owner_company_devices -> 42501');
  begin perform public.owner_revoke_device(gen_random_uuid()); st := 'none'; exception when others then st := sqlstate; end;
  perform t.ok(st = '42501', 'T7 non-owner: owner_revoke_device -> 42501');
  begin perform public.owner_reset_user_devices(t.usr(1)); st := 'none'; exception when others then st := sqlstate; end;
  perform t.ok(st = '42501', 'T7 non-owner: owner_reset_user_devices -> 42501');
  begin perform public.owner_set_company_limit(1, 50); st := 'none'; exception when others then st := sqlstate; end;
  perform t.ok(st = '42501', 'T7 non-owner: owner_set_company_limit -> 42501');
  begin perform public.owner_set_user_limit(t.usr(1), 50); st := 'none'; exception when others then st := sqlstate; end;
  perform t.ok(st = '42501', 'T7 non-owner: owner_set_user_limit -> 42501');
  begin perform * from public.owner_device_audit(); st := 'none'; exception when others then st := sqlstate; end;
  perform t.ok(st = '42501', 'T7 non-owner: owner_device_audit -> 42501');
  begin update public.organizations set max_devices_per_user = 99 where id = 1; st := 'none'; exception when others then st := sqlstate; end;
  perform t.ok(st = '42501', 'T7 company manager cannot raise own limit by direct UPDATE (trigger)');
  begin update public.organizations set account_type = 'paid' where id = 1; st := 'none'; exception when others then st := sqlstate; end;
  perform t.ok(st = '42501', 'T7 company manager cannot flip demo->paid by direct UPDATE');

  -- 8) مالك المنصة: نظرة عامة وتفاصيل شركة وشارة الحد
  perform t.login(t.usr(5), t.sess(5));
  select count(*) into n from public.owner_devices_overview() where company_name = 'Demo Co' and users_count = 3 and account_type = 'demo' and max_devices = 2;
  perform t.ok(n = 1, 'T8 overview: demo company, 3 users (A,B + manager D via owner_id), limit 2');
  perform t.ok((select users_at_limit from public.owner_devices_overview() where company_name = 'Demo Co') = 0, 'T8 overview: nobody at limit after revoke/override');
  perform t.ok((select count(distinct user_id) from public.owner_company_devices(1)) = 3, 'T8 company detail lists the 3 users (platform owner excluded)');
  perform t.ok((select count(*) from public.owner_company_devices(1) where device_row_id is not null) >= 3, 'T8 company detail lists devices');

  -- 9) المستخدم يحذف جهازه فقط
  perform t.login(t.usr(2), t.sess(2));
  r := public.remove_my_device((select id from public.user_devices where user_id = t.usr(1) limit 1));
  perform t.ok((r->>'removed')::boolean = false, 'T9 user cannot remove another user device');
  r := public.remove_my_device((select id from public.user_devices where user_id = t.usr(2) limit 1));
  perform t.ok((r->>'removed')::boolean = true and not exists (select 1 from public.user_devices where user_id = t.usr(2)), 'T9 user removes own device (frees slot)');
  perform t.ok(exists (select 1 from public.device_audit_log where action = 'device_removed_by_user' and actor_id = t.usr(2)), 'T9 audit: device_removed_by_user');

  -- 10) تصفير أجهزة مستخدم
  perform t.login(t.usr(5), t.sess(5));
  r := public.owner_reset_user_devices(t.usr(1));
  perform t.ok((r->>'removed')::int = 3 and not exists (select 1 from public.user_devices where user_id = t.usr(1)), 'T10 reset removes all user devices');
  perform t.ok(not exists (select 1 from auth.sessions where user_id = t.usr(1)), 'T10 reset ends all user sessions');

  -- 11) مالك المنصة مُعفى، ومستخدم بلا شركة لا يُطبَّق عليه الحد
  for i in 1..5 loop perform t.login(t.usr(5), t.sess(5)); perform public.device_checkin(t.dev(100 + i), 'UA', 'Chrome', 'Win'); end loop;
  perform t.ok((select count(*) from public.user_devices where user_id = t.usr(5)) = 5, 'T11 platform owner exempt from device limit');
  perform t.login(t.usr(6), t.sess(6));
  for i in 1..4 loop r := public.device_checkin(t.dev(200 + i), 'UA', 'Chrome', 'Win'); end loop;
  perform t.ok(r->>'status' = 'ok', 'T11 user without company not limited (tracked only)');

  -- 12) Rate limit على الأجهزة الجديدة
  perform t.login(t.usr(5), t.sess(5));
  perform public.owner_set_user_limit(t.usr(3), 100);
  perform t.login(t.usr(3), t.sess(3));
  for i in 1..8 loop r := public.device_checkin(t.dev(300 + i), 'UA', 'Chrome', 'Win'); end loop;
  perform t.ok(r->>'status' = 'ok', 'T12 eight new devices within window accepted');
  r := public.device_checkin(t.dev(309), 'UA', 'Chrome', 'Win');
  perform t.ok(r->>'status' = 'rate_limited', 'T12 ninth new device within 10 min rate-limited');
  perform t.ok(exists (select 1 from public.device_audit_log where action = 'login_rate_limited' and target_user_id = t.usr(3)), 'T12 audit: login_rate_limited');

  -- 13) سجل التدقيق + تغيير حد/نوع الشركة
  perform t.login(t.usr(5), t.sess(5));
  perform public.owner_set_company_limit(1, 5, 'paid');
  perform t.ok((select account_type from public.organizations where id = 1) = 'paid' and (select max_devices_per_user from public.organizations where id = 1) = 5, 'T13 company type+limit changed by owner');
  perform t.ok((select count(*) from public.owner_device_audit(1, 500) where action = 'company_limit_changed' and actor_email = 'owner@x.com') = 1, 'T13 audit log shows who did what');
  begin perform public.owner_set_company_limit(1, 0); st := 'none'; exception when others then st := sqlstate; end;
  perform t.ok(st = '22023', 'T13 invalid limit rejected');
end $$;

-- 14) RLS: المستخدم يرى أجهزته فقط ولا يكتب مباشرة؛ anon لا ينفّذ الدوال
do $$ declare s_ins text; s_upd text; s_aud text; s_anon text; n int; own int; me uuid := t.usr(2); begin
  perform t.login(me, t.sess(2));
  select count(*) into own from public.user_devices where user_id = me;
  set local role authenticated;
  select count(*) into n from public.user_devices;
  begin insert into public.user_devices(user_id, device_id) values (me, gen_random_uuid()); s_ins := 'none'; exception when others then s_ins := sqlstate; end;
  begin update public.user_devices set status = 'active'; s_upd := 'none'; exception when others then s_upd := sqlstate; end;
  begin perform * from public.device_audit_log; s_aud := 'none'; exception when others then s_aud := sqlstate; end;
  reset role;
  set local role anon;
  begin perform public.device_checkin(gen_random_uuid()); s_anon := 'none'; exception when others then s_anon := sqlstate; end;
  reset role;
  perform t.ok(n = own, 'T14 authenticated sees only own rows');
  perform t.ok(s_ins = '42501', 'T14 direct INSERT denied');
  perform t.ok(s_upd = '42501', 'T14 direct UPDATE denied');
  perform t.ok(s_aud = '42501', 'T14 audit table not readable directly');
  perform t.ok(s_anon = '42501', 'T14 anon cannot execute device_checkin');
end $$;
