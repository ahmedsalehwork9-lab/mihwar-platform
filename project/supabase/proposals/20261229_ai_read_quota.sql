-- =============================================================
-- رصيد قراءة الفواتير بالذكاء الاصطناعي لكل منشأة — «مقترح للمراجعة، لم يُنفَّذ»
--
-- ما يفعله:
--   1) عمودان في organizations: ai_read_quota (الرصيد الممنوح، 0 = مغلق) و ai_read_used (المستهلك). إجمالي ثابت لا يتجدد.
--   2) ai_read_reserve(p_org): حجز قراءة واحدة ذرّيًا (يزيد المستهلك فقط إذا بقي رصيد). للخادم (service_role) فقط.
--   3) ai_read_refund(p_org): استرجاع حجز لم يصل للخدمة (انقطاع شبكة). للخادم فقط.
--   4) admin_set_ai_read_quota(p_org, p_quota): تعديل الرصيد من صفحة الأدمن (is_admin()).
--   5) حارس trg_guard_org_ai_quota: يمنع غير الأدمن (مالك المنشأة مثلًا) من تعديل العمودين مباشرة عبر الـAPI.
--   6) رصيد ابتدائي 200 لمنشأة 1 (سما السابعة)؛ كل المنشآت الأخرى تبقى مغلقة (0).
-- لا يحذف ولا يعدّل أي بيانات محاسبية. لا يُنفَّذ إلا بموافقة صريحة على قاعدة الإنتاج.
-- الترتيب: هذا الـSQL أولًا ← نشر الدالة invoice-extract (v5) ← نشر الواجهة.
-- =============================================================

alter table public.organizations add column if not exists ai_read_quota integer not null default 0 check (ai_read_quota >= 0);
alter table public.organizations add column if not exists ai_read_used  integer not null default 0 check (ai_read_used  >= 0);

create or replace function public.guard_org_ai_quota() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if new.ai_read_quota is distinct from old.ai_read_quota or new.ai_read_used is distinct from old.ai_read_used then
    raise exception 'Only the platform administrator can change AI reading limits' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_org_ai_quota on public.organizations;
create trigger trg_guard_org_ai_quota before update on public.organizations for each row execute function public.guard_org_ai_quota();

create or replace function public.ai_read_reserve(p_org bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q integer; u integer;
begin
  update public.organizations set ai_read_used = ai_read_used + 1
   where id = p_org and ai_read_used < ai_read_quota
   returning ai_read_quota, ai_read_used into q, u;
  if found then return jsonb_build_object('ok', true, 'quota', q, 'used', u); end if;
  select ai_read_quota, ai_read_used into q, u from public.organizations where id = p_org;
  return jsonb_build_object('ok', false, 'quota', coalesce(q, 0), 'used', coalesce(u, 0));
end $$;
revoke all on function public.ai_read_reserve(bigint) from public, anon, authenticated;
grant execute on function public.ai_read_reserve(bigint) to service_role;

create or replace function public.ai_read_refund(p_org bigint) returns void
language sql security definer set search_path = public as $$
  update public.organizations set ai_read_used = greatest(ai_read_used - 1, 0) where id = p_org;
$$;
revoke all on function public.ai_read_refund(bigint) from public, anon, authenticated;
grant execute on function public.ai_read_refund(bigint) to service_role;

create or replace function public.admin_set_ai_read_quota(p_org bigint, p_quota integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q integer; u integer;
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = '42501'; end if;
  if p_quota is null or p_quota < 0 then raise exception 'invalid quota' using errcode = '22023'; end if;
  update public.organizations set ai_read_quota = p_quota where id = p_org returning ai_read_quota, ai_read_used into q, u;
  if not found then raise exception 'organization not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('quota', q, 'used', u);
end $$;
revoke all on function public.admin_set_ai_read_quota(bigint, integer) from public, anon;
grant execute on function public.admin_set_ai_read_quota(bigint, integer) to authenticated;

update public.organizations set ai_read_quota = 200 where id = 1;
