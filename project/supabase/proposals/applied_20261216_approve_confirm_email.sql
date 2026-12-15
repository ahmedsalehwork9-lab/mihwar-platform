-- إصلاح: «Email not confirmed» عند أول دخول للموظف بعد الاعتماد.
-- السبب: الحساب يُنشأ بـ signUp والمشروع يشترط تأكيد البريد، ولا أحد يؤكّده؛ والاعتماد كان يرفع الحظر فقط.
-- الحل: approve_user_request تؤكّد البريد (email_confirmed_at) عند الاعتماد لأن المنفّذ صاحب المنصة. تغيير سطر واحد فقط عن النسخة الحية.
-- ✅ طُبّق على القاعدة الحقيقية بموافقة صريحة (2026-12-15) وتم التحقق.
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
  -- اعتماد صاحب المنصة = توثيق للبريد: بدونه يظهر «Email not confirmed» عند الدخول (المشروع يشترط تأكيد البريد).
  update auth.users set banned_until = null, email_confirmed_at = coalesce(email_confirmed_at, now()) where id = uid;
  update user_requests set status = 'approved', decided_by = auth.uid(), decided_at = now(), result_user_id = uid where id = p_id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.approve_user_request(bigint) from public, anon, authenticated;
grant execute on function public.approve_user_request(bigint) to authenticated;
