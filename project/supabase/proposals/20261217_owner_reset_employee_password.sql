-- مقترح (لم يُطبَّق): مالك المنشأة يعيد تعيين كلمة مرور موظفه (كلمة مؤقتة يبلّغها له).
-- ⚠️ تعدّل auth.users.encrypted_password لحساب الموظف فقط، عبر دالة security definer منضبطة بنفس ضوابط owner_set_employee_access:
--    المالك/مدير المنشأة (_branch_req_can_request) · الهدف موظف (role='employee' وغير أدمن) ضمن منشأته · ليس نفسه ولا مالك المنشأة ولا مديرها.
-- الكلمة: 8–72 حرفًا (حد bcrypt)، تُجزَّأ بـ bcrypt (pgcrypto) ولا تُسجَّل في أي جدول أو تدقيق. تُنهى جلسات الموظف الحالية فيُطلب دخوله بالكلمة الجديدة.
-- التدقيق في permission_audit بلا الكلمة. التراجع: ..._rollback.sql (حذف الدالة فقط؛ لا يعيد كلمة قديمة).
create or replace function public.owner_reset_employee_password(p_org bigint, p_user uuid, p_password text) returns jsonb
language plpgsql security definer set search_path = public, extensions, auth as $$
declare pr record;
begin
  if not public._branch_req_can_request(p_org) then raise exception 'غير مصرّح لك بإدارة موظفي هذه المنشأة' using errcode = '42501'; end if;
  if p_user is null or p_user = auth.uid() then raise exception 'لا يمكنك إعادة تعيين كلمة مرور حسابك من هنا'; end if;
  if not exists (select 1 from public._org_user_ids(p_org) w where w = p_user) then raise exception 'المستخدم لا يتبع المنشأة'; end if;
  select * into pr from profiles where id = p_user;
  if not found or pr.role <> 'employee' or coalesce(pr.is_admin, false) then raise exception 'يُسمح بالموظفين فقط'; end if;
  if exists (select 1 from organizations o where o.id = p_org and o.owner_id = p_user)
     or exists (select 1 from organization_members m where m.organization_id = p_org and m.user_id = p_user and m.role in ('owner','admin')) then
    raise exception 'لا يمكن تعديل مالك المنشأة أو مديرها';
  end if;
  if p_password is null or char_length(p_password) < 8 or octet_length(p_password) > 72 then raise exception 'كلمة المرور من 8 إلى 72 حرفًا'; end if;
  update auth.users set encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now() where id = p_user;
  if not found then raise exception 'حساب الدخول غير موجود'; end if;
  if to_regclass('auth.refresh_tokens') is not null then delete from auth.refresh_tokens where user_id = p_user::text; end if;
  if to_regclass('auth.sessions') is not null then delete from auth.sessions where user_id = p_user; end if;
  insert into permission_audit (target_user, action, before_data, after_data, note) values (p_user, 'owner_reset_employee_password', null, null, 'org ' || p_org);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.owner_reset_employee_password(bigint, uuid, text) from public, anon, authenticated;
grant execute on function public.owner_reset_employee_password(bigint, uuid, text) to authenticated;
