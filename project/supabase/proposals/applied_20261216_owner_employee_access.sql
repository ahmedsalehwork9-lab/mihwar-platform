-- صلاحيات الموظفين لمالك المنشأة: قائمة موظفي منشأته + تعديل (الصفحات، قراءة فقط، التفعيل، الفروع) دون المرور بصاحب المنصة.
-- ✅ طُبّق على القاعدة الحقيقية بموافقة صريحة (2026-12-15) وتم التحقق.
-- ⚠️ يعدّل حارسين أمنيين (profiles_guard و profiles_protect_read_only) بسطر واحد لكلٍّ: يسمحان بالتعديل فقط داخل transaction
--    تضبط فيها الدالة owner_set_employee_access العلم المحلي app.owner_employee_edit (set_config(...,true))؛ لا يستطيع العميل ضبطه عبر الـ API.
--    بدونه يمنع الحارس المالك (غير الأدمن) من كتابة هذه الحقول، وهذا مقصود لكل ما عدا هذه الدالة المنضبطة.
-- ضوابط الدالة: المالك/مدير المنشأة فقط (_branch_req_can_request) · الهدف موظف (role='employee' وغير أدمن) ضمن منشأته ·
--    ليس نفسه وليس مالك المنشأة · الصفحات تُتحقق (نمط + قائمة المحظورة نفسها في submit_user_request) · الفروع كلها من فروع المنشأة ·
--    فرع واحد على الأقل · تدقيق في permission_audit.
create or replace function public.profiles_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if coalesce(current_setting('app.owner_employee_edit', true), '') = 'on' then return new; end if;   -- مسار owner_set_employee_access فقط
  if new.id               is distinct from old.id
  or new.is_admin         is distinct from old.is_admin
  or new.role             is distinct from old.role
  or new.is_active        is distinct from old.is_active
  or new.store_id         is distinct from old.store_id
  or new.email            is distinct from old.email
  or new.page_permissions is distinct from old.page_permissions
  or new.action_permissions is distinct from old.action_permissions then
    raise exception 'not allowed to change protected profile fields' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.profiles_protect_read_only() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.read_only is distinct from old.read_only and auth.uid() is not null and not public.is_admin()
     and coalesce(current_setting('app.owner_employee_edit', true), '') <> 'on' then
    raise exception 'لا يمكن تعديل مستوى القراءة فقط' using errcode = '42501';
  end if;
  return new;
end $$;

-- موظفو المنشأة (للقراءة)
create or replace function public.owner_list_employees(p_org bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public._branch_req_can_request(p_org) then raise exception 'غير مصرّح' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', p.id, 'full_name', p.full_name, 'email', p.email, 'phone', p.phone,
             'is_active', coalesce(p.is_active, true), 'read_only', coalesce(p.read_only, false),
             'store_id', p.store_id, 'pages', coalesce(p.page_permissions, '[]'::jsonb),
             'branches', coalesce((select jsonb_agg(ub.branch_id order by ub.branch_id) from user_branches ub join shops s on s.id = ub.branch_id where ub.user_id = p.id and s.organization_id = p_org), '[]'::jsonb)
           ) order by p.full_name)
      from profiles p
     where p.id in (select public._org_user_ids(p_org))
       and p.role = 'employee' and coalesce(p.is_admin, false) = false
       and p.id is distinct from (select o.owner_id from organizations o where o.id = p_org)
       and not exists (select 1 from organization_members m where m.organization_id = p_org and m.user_id = p.id and m.role in ('owner','admin'))
  ), '[]'::jsonb);
end $$;

create or replace function public.owner_set_employee_access(p_org bigint, p_user uuid, p_pages jsonb, p_read_only boolean, p_is_active boolean, p_branches bigint[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pr record; pg text; bs bigint[]; home bigint; before jsonb; after jsonb;
  denied constant text[] := array['admin','shops','create-shop','users','permissions','system-settings','organizations','subscription-requests','branch-requests','owner-devices','trial-reset'];
begin
  if not public._branch_req_can_request(p_org) then raise exception 'غير مصرّح لك بإدارة موظفي هذه المنشأة' using errcode = '42501'; end if;
  if p_user is null or p_user = auth.uid() then raise exception 'لا يمكنك تعديل صلاحيات حسابك'; end if;
  if not exists (select 1 from public._org_user_ids(p_org) w where w = p_user) then raise exception 'المستخدم لا يتبع المنشأة'; end if;
  select * into pr from profiles where id = p_user;
  if not found or pr.role <> 'employee' or coalesce(pr.is_admin, false) then raise exception 'يُسمح بتعديل الموظفين فقط'; end if;
  if exists (select 1 from organizations o where o.id = p_org and o.owner_id = p_user)
     or exists (select 1 from organization_members m where m.organization_id = p_org and m.user_id = p_user and m.role in ('owner','admin')) then
    raise exception 'لا يمكن تعديل مالك المنشأة أو مديرها';
  end if;
  if p_pages is null or jsonb_typeof(p_pages) <> 'array' or jsonb_array_length(p_pages) < 1 or jsonb_array_length(p_pages) > 60 then raise exception 'حدّد صفحة واحدة على الأقل'; end if;
  for pg in select jsonb_array_elements_text(p_pages) loop
    if pg !~ '^[a-z][a-z0-9-]{1,40}$' or pg = any(denied) then raise exception 'صفحة غير مسموحة: %', pg; end if;
  end loop;
  select coalesce(array_agg(distinct x), '{}') into bs from unnest(coalesce(p_branches, '{}')) x;
  if coalesce(array_length(bs, 1), 0) < 1 then raise exception 'حدّد فرعًا واحدًا على الأقل'; end if;
  if exists (select 1 from unnest(bs) b where not exists (select 1 from shops s where s.id = b and s.organization_id = p_org and s.shop_type = 'branch')) then
    raise exception 'فرع لا يتبع المنشأة';
  end if;
  home := case when pr.store_id = any(bs) then pr.store_id else bs[1] end;

  before := jsonb_build_object('pages', pr.page_permissions, 'read_only', pr.read_only, 'is_active', pr.is_active, 'store_id', pr.store_id,
            'branches', (select coalesce(jsonb_agg(ub.branch_id order by ub.branch_id), '[]'::jsonb) from user_branches ub join shops s on s.id = ub.branch_id where ub.user_id = p_user and s.organization_id = p_org));
  perform set_config('app.owner_employee_edit', 'on', true);
  update profiles set page_permissions = p_pages, read_only = coalesce(p_read_only, false), is_active = coalesce(p_is_active, true), store_id = home where id = p_user;
  perform set_config('app.owner_employee_edit', 'off', true);
  delete from user_branches where user_id = p_user and branch_id in (select id from shops where organization_id = p_org);
  insert into user_branches (user_id, branch_id) select p_user, b from unnest(bs) b;
  update auth.users set banned_until = case when coalesce(p_is_active, true) then null else 'infinity'::timestamptz end where id = p_user;   -- التعطيل يمنع الدخول فعليًا
  after := jsonb_build_object('pages', p_pages, 'read_only', coalesce(p_read_only, false), 'is_active', coalesce(p_is_active, true), 'store_id', home, 'branches', to_jsonb(bs));
  insert into permission_audit (target_user, action, before_data, after_data, note) values (p_user, 'owner_set_employee_access', before, after, 'org ' || p_org);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.owner_list_employees(bigint), public.owner_set_employee_access(bigint, uuid, jsonb, boolean, boolean, bigint[]) from public, anon, authenticated;
grant execute on function public.owner_list_employees(bigint), public.owner_set_employee_access(bigint, uuid, jsonb, boolean, boolean, bigint[]) to authenticated;
