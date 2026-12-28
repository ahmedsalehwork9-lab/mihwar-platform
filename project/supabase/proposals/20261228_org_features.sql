-- =============================================================
-- ميزات اختيارية على مستوى الشركة (organizations.features) — مقترح، لا يُنفَّذ إلا بموافقة صريحة: «نفذ SQL ميزات الشركة».
-- أول ميزة: vehicle_fitment (توافق الأصناف مع المركبات) لشركات قطع الغيار. غيابها = مطفأة، فلا تتأثر باقي الأنشطة.
-- التغيير يتم عبر الدالة gl_org_feature_set (مالك المنصة أو مالك الشركة فقط)، والقائمة البيضاء للمفاتيح داخل الدالة.
-- =============================================================
alter table public.organizations add column if not exists features jsonb not null default '{}'::jsonb;
do $$ begin
  alter table public.organizations add constraint organizations_features_obj_chk check (jsonb_typeof(features) = 'object');
exception when duplicate_object then null; end $$;

create or replace function public.gl_org_feature_set(p_org bigint, p_feature text, p_enabled boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_res jsonb;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  if p_feature is null or p_feature not in ('vehicle_fitment') then raise exception 'unknown feature — ميزة غير معروفة' using errcode = '23514'; end if;
  if p_enabled is null then raise exception 'enabled required' using errcode = '23514'; end if;
  if not (public.is_admin() or exists (select 1 from public.organizations o where o.id = p_org and o.owner_id = v_uid)) then
    raise exception 'platform admin or company owner only — لمالك المنصة أو مالك الشركة فقط' using errcode = '42501';
  end if;
  update public.organizations set features = coalesce(features, '{}'::jsonb) || jsonb_build_object(p_feature, p_enabled) where id = p_org returning features into v_res;
  if v_res is null then raise exception 'company not found — الشركة غير موجودة' using errcode = '23514'; end if;
  return v_res;
end $$;
revoke all on function public.gl_org_feature_set(bigint, text, boolean) from public, anon;
grant execute on function public.gl_org_feature_set(bigint, text, boolean) to authenticated;

-- تفعيل الميزة لشركة قطع الغيار الحالية (مجموعة سماء السابعة، id=1) حتى لا تختفي الصفحة بعد النشر. غيّر الرقم أو احذف السطر إن لزم.
update public.organizations set features = coalesce(features, '{}'::jsonb) || '{"vehicle_fitment": true}'::jsonb where id = 1;
