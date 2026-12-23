-- =============================================================
-- «مستخدمو هذا الفرع»: دالة قراءة آمنة — للمراجعة، لم تُنفَّذ.
-- المشكلة: صلاحيات profiles و user_branches تسمح بقراءة صفّك أنت فقط (أو لمدير المنصة)، فيرى مدير المجموعة «لا يوجد مستخدمون»
-- رغم وجودهم. الدالة SECURITY DEFINER تعيد (الاسم/البريد/الدور/الحالة) فقط، ولا تعمل إلا لمن:
--   (1) فرع المنشأة ضمن منشآته (my_organizations)، و (2) غير مقيَّد بفرع (my_branch_scope() is null) — أي ليس موظف فرع.
-- لا جداول جديدة ولا تعديل صلاحيات الجداول. Idempotent.
-- =============================================================
create or replace function public.branch_users(p_branch bigint)
returns table (id uuid, full_name text, email text, role text, is_active boolean)
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select p.id, p.full_name, p.email, p.role, p.is_active
  from public.profiles p
  where (select s.organization_id from public.shops s where s.id = p_branch) in (select public.my_organizations())
    and public.my_branch_scope() is null
    and (p.store_id = p_branch or p.id in (select ub.user_id from public.user_branches ub where ub.branch_id = p_branch))
$$;
revoke all on function public.branch_users(bigint) from public, anon;
grant execute on function public.branch_users(bigint) to authenticated;
