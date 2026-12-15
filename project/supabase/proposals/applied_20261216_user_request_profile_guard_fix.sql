-- إصلاح: «not allowed to change protected profile fields» عند إرسال طلب موظف.
-- السبب: profiles_guard (BEFORE UPDATE) يمنع غير المدير من تغيير store_id/role/is_active/email، بينما submit_user_request
--   كانت تحدّثها بصلاحية المالك على ملف أنشأه handle_new_user عند التسجيل. لذلك لم ينجح أي طلب موظف على القاعدة الحقيقية (جدول user_requests فارغ).
-- الحل بلا تخفيف للحارس: submit_user_request تحدّث الحقول غير المحميّة فقط (الاسم والهاتف)، وتُنقَل الحقول المحميّة
--   (store_id/role/is_active/email) إلى approve_user_request حيث المنفّذ مدير المنصة فيمرّ الحارس. الحساب يبقى محظورًا
--   (auth.users.banned_until) حتى الاعتماد كما كان. يحافظ على منطق all_branches من 20261216_group_wide_employee.sql.
-- ✅ طُبّق على القاعدة الحقيقية بموافقة صريحة (2026-12-15) وتم التحقق.
create or replace function public.submit_user_request(p_org bigint, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb := coalesce(p_payload, '{}'::jsonb);
  nm text := btrim(coalesce(v->>'full_name',''));
  em text := lower(btrim(coalesce(v->>'email','')));
  br bigint := nullif(v->>'branch_id','')::bigint;
  uid uuid := nullif(v->>'user_id','')::uuid;
  pages jsonb := coalesce(v->'pages', '[]'::jsonb);
  ro boolean := coalesce((v->>'read_only')::boolean, false);
  ab boolean := coalesce((v->>'all_branches')::boolean, false);
  ph text := nullif(btrim(coalesce(v->>'phone','')), '');
  pg text; u record; pr record; rid bigint; has_prof boolean;
  denied constant text[] := array['admin','shops','create-shop','users','permissions','system-settings','organizations','subscription-requests','branch-requests','owner-devices','trial-reset'];
begin
  if not public._branch_req_can_request(p_org) then raise exception 'غير مصرّح لك بإضافة موظفين لهذه المنشأة' using errcode = '42501'; end if;
  if char_length(nm) < 2 or char_length(nm) > 120 then raise exception 'الاسم الكامل مطلوب'; end if;
  if em !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(em) > 200 then raise exception 'بريد إلكتروني غير صالح'; end if;
  if br is null or not exists (select 1 from shops where id = br and organization_id = p_org) then raise exception 'الفرع لا يتبع المنشأة'; end if;
  if uid is null then raise exception 'حساب الدخول مطلوب'; end if;
  if jsonb_typeof(pages) <> 'array' or jsonb_array_length(pages) < 1 or jsonb_array_length(pages) > 60 then raise exception 'حدّد صفحة واحدة على الأقل'; end if;
  for pg in select jsonb_array_elements_text(pages) loop
    if pg !~ '^[a-z][a-z0-9-]{1,40}$' or pg = any(denied) then raise exception 'صفحة غير مسموحة: %', pg; end if;
  end loop;

  select * into u from auth.users where id = uid;
  if not found or lower(u.email) <> em then raise exception 'حساب الدخول غير مطابق للطلب'; end if;
  if u.created_at < now() - interval '30 minutes' then raise exception 'انتهت مهلة ربط الحساب؛ أعد المحاولة'; end if;
  select * into pr from profiles where id = uid; has_prof := found;
  if has_prof and (pr.store_id is not null or coalesce(pr.is_admin, false)) then raise exception 'الحساب مرتبط بمنشأة مسبقًا'; end if;
  if exists (select 1 from user_requests where status = 'pending' and (payload->>'user_id')::uuid = uid) then raise exception 'يوجد طلب معلّق لهذا الحساب'; end if;
  if exists (select 1 from user_requests where status = 'pending' and lower(payload->>'email') = em) then raise exception 'يوجد طلب معلّق بنفس البريد'; end if;

  if has_prof then
    update profiles set full_name = nm, phone = ph where id = uid;          -- حقول غير محميّة فقط؛ الباقي عند الاعتماد
  else
    insert into profiles (id, email, full_name, phone, store_id, role, is_admin, is_active)   -- INSERT لا يمرّ بحارس UPDATE
      values (uid, em, nm, ph, br, 'employee', false, false);
  end if;
  update auth.users set banned_until = 'infinity' where id = uid;

  insert into user_requests (organization_id, requested_by, payload)
    values (p_org, auth.uid(), jsonb_build_object('full_name', nm, 'email', em, 'phone', ph,
                                                  'branch_id', br, 'user_id', uid, 'pages', pages, 'read_only', ro, 'all_branches', ab))
    returning id into rid;
  return jsonb_build_object('ok', true, 'id', rid, 'status', 'pending');
end $$;

create or replace function public.approve_user_request(p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; uid uuid; home bigint;
begin
  if not public.is_admin() then raise exception 'لصاحب المنصة فقط' using errcode = '42501'; end if;
  select * into r from user_requests where id = p_id for update;
  if not found or r.status <> 'pending' then raise exception 'الطلب غير موجود أو ليس بانتظار الاعتماد'; end if;
  uid := (r.payload->>'user_id')::uuid;
  home := (r.payload->>'branch_id')::bigint;
  if not exists (select 1 from auth.users where id = uid) then raise exception 'حساب الدخول غير موجود'; end if;
  update profiles set is_active = true, store_id = home, role = 'employee', is_admin = false, email = lower(r.payload->>'email'),
         page_permissions = r.payload->'pages', read_only = coalesce((r.payload->>'read_only')::boolean, false)
   where id = uid;
  if not found then raise exception 'ملف المستخدم غير موجود'; end if;
  if coalesce((r.payload->>'all_branches')::boolean, false) then
    insert into user_branches (user_id, branch_id)
      select uid, s.id from shops s
       where s.organization_id = r.organization_id and (s.shop_type = 'branch' or s.id = home)
         and not exists (select 1 from user_branches ub where ub.user_id = uid and ub.branch_id = s.id);
  end if;
  update auth.users set banned_until = null where id = uid;
  update user_requests set status = 'approved', decided_by = auth.uid(), decided_at = now(), result_user_id = uid where id = p_id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.submit_user_request(bigint, jsonb), public.approve_user_request(bigint) from public, anon, authenticated;
grant execute on function public.submit_user_request(bigint, jsonb), public.approve_user_request(bigint) to authenticated;
