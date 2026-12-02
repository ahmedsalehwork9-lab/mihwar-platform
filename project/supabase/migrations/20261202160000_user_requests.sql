-- =============================================================
-- طلبات إضافة موظف (مستخدم) بموافقة صاحب المنصة.
-- المالك يرسل الطلب (بدون كلمة مرور). صاحب المنصة ينشئ حساب الدخول من واجهته (نفس مسار إنشاء الموظف الحالي،
-- بدون Service Role في الواجهة) ثم يستدعي approve_user_request لتثبيت الربط وإغلاق الطلب.
-- لا حذف ولا تعديل لبيانات تاريخية. غير مطبّق على القاعدة الحقيقية.
-- =============================================================
create table if not exists public.user_requests (
  id              bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id) on delete cascade,
  requested_by    uuid   not null default auth.uid(),
  status          text   not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  payload         jsonb  not null,
  reject_reason   text   check (reject_reason is null or char_length(reject_reason) <= 500),
  decided_by      uuid,
  decided_at      timestamptz,
  result_user_id  uuid,
  created_at      timestamptz not null default now()
);
create index if not exists user_requests_org_idx on public.user_requests(organization_id, status);
alter table public.user_requests enable row level security;
drop policy if exists "user_requests_select" on public.user_requests;
create policy "user_requests_select" on public.user_requests for select to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()));
revoke all on public.user_requests from anon, authenticated;
grant select on public.user_requests to authenticated;

create or replace function public.submit_user_request(p_org bigint, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb := coalesce(p_payload, '{}'::jsonb); nm text := btrim(coalesce(v->>'full_name','')); em text := lower(btrim(coalesce(v->>'email','')));
        br bigint := nullif(v->>'branch_id','')::bigint; rid bigint;
begin
  if not public._branch_req_can_request(p_org) then raise exception 'غير مصرّح لك بإضافة موظفين لهذه المنشأة' using errcode = '42501'; end if;
  if char_length(nm) < 2 or char_length(nm) > 120 then raise exception 'الاسم الكامل مطلوب'; end if;
  if em !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(em) > 200 then raise exception 'بريد إلكتروني غير صالح'; end if;
  if br is null or not exists (select 1 from shops where id = br and organization_id = p_org) then raise exception 'الفرع لا يتبع المنشأة'; end if;
  if exists (select 1 from auth.users u where lower(u.email) = em) then raise exception 'هذا البريد مسجّل مسبقًا'; end if;
  if exists (select 1 from user_requests where status = 'pending' and lower(payload->>'email') = em) then raise exception 'يوجد طلب معلّق بنفس البريد'; end if;
  insert into user_requests (organization_id, requested_by, payload)
    values (p_org, auth.uid(), jsonb_build_object('full_name', nm, 'email', em, 'phone', nullif(btrim(coalesce(v->>'phone','')), ''), 'branch_id', br))
    returning id into rid;
  return jsonb_build_object('ok', true, 'id', rid, 'status', 'pending');
end $$;

create or replace function public.approve_user_request(p_id bigint, p_user_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; pr record;
begin
  if not public.is_admin() then raise exception 'لصاحب المنصة فقط' using errcode = '42501'; end if;
  select * into r from user_requests where id = p_id for update;
  if not found or r.status <> 'pending' then raise exception 'الطلب غير موجود أو ليس بانتظار الاعتماد'; end if;
  select * into pr from auth.users where id = p_user_id;
  if not found or lower(pr.email) <> lower(r.payload->>'email') then raise exception 'حساب الدخول غير مطابق للطلب'; end if;
  insert into profiles (id, email, full_name, phone, store_id, role, is_admin, is_active)
    values (p_user_id, lower(r.payload->>'email'), r.payload->>'full_name', r.payload->>'phone', (r.payload->>'branch_id')::bigint, 'employee', false, true)
  on conflict (id) do update set full_name = excluded.full_name, phone = excluded.phone, store_id = excluded.store_id, is_active = true;
  update user_requests set status = 'approved', decided_by = auth.uid(), decided_at = now(), result_user_id = p_user_id where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.reject_user_request(p_id bigint, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'لصاحب المنصة فقط' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'سبب الرفض مطلوب'; end if;
  update user_requests set status = 'rejected', reject_reason = left(btrim(p_reason), 500), decided_by = auth.uid(), decided_at = now()
    where id = p_id and status = 'pending';
  if not found then raise exception 'الطلب غير موجود أو ليس بانتظار الاعتماد'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.cancel_user_request(p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select * into r from user_requests where id = p_id;
  if not found then raise exception 'الطلب غير موجود'; end if;
  if not (public.is_admin() or r.requested_by = auth.uid() or public._branch_req_can_request(r.organization_id)) then
    raise exception 'غير مصرّح' using errcode = '42501'; end if;
  update user_requests set status = 'cancelled', decided_by = auth.uid(), decided_at = now() where id = p_id and status = 'pending';
  if not found then raise exception 'الطلب ليس بانتظار الاعتماد'; end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.submit_user_request(bigint, jsonb), public.approve_user_request(bigint, uuid),
  public.reject_user_request(bigint, text), public.cancel_user_request(bigint) from public, anon, authenticated;
grant execute on function public.submit_user_request(bigint, jsonb), public.approve_user_request(bigint, uuid),
  public.reject_user_request(bigint, text), public.cancel_user_request(bigint) to authenticated;
