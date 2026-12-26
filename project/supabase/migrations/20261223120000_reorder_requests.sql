-- =============================================================
-- طلبات إعادة الطلب لكل فرع (مسؤول الفرع ينشئ الطلب ← مسؤول المشتريات يعتمده أو يرفضه).
--  * gl_reorder_requests: طلب واحد معلّق كحدٍّ أقصى لكل فرع. الأصناف لقطة (JSON) تُبنى من بيانات الفرع في الخادم لا من العميل.
--  * الصلاحية على الخادم عبر has_perm('reorder', 'create' | 'approve') + حساب القراءة فقط + انتماء الفرع للمنشأة وللمستخدم.
--  * لا كتابة مباشرة ولا حذف: كل التغييرات عبر الدوال، وكلها تُسجَّل في سجل التدقيق (gl_journal_audit بلا قيد).
--  * جدول ودوال جديدة فقط؛ لا أثر على أي بيانات قائمة. الاعتماد هنا حالة فقط (أمر الشراء يأتي في خطوة لاحقة).
-- =============================================================

-- هل للمستخدم الحالي وصول لهذا الفرع كمسؤول؟ (مدير المنصة، معتمد الطلبات، مالك المتجر، فرعه الأساسي، أو فرع مُسنَد له)
create or replace function public.gl__reorder_branch_ok(p_branch bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(auth.uid() is not null and (
    public.is_admin()
    or public.has_perm('reorder', 'approve')
    or exists (select 1 from public.shops s where s.id = p_branch and s.owner_id = auth.uid())
    or exists (select 1 from public.profiles pr where pr.id = auth.uid() and pr.store_id = p_branch)
    or exists (select 1 from public.user_branches ub where ub.user_id = auth.uid() and ub.branch_id = p_branch)
  ), false) -- coalesce: لا يُسمح بـ NULL (كان يتخطى فحص «الفرع غير مُسنَد»)
$$;

create table if not exists public.gl_reorder_requests (
  id bigserial primary key,
  organization_id bigint not null,
  branch_id bigint not null,
  req_year int not null,
  req_no int not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) > 0),
  items_count int not null check (items_count > 0),
  est_value numeric(14, 2) not null default 0,
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  decided_by uuid,
  decided_at timestamptz,
  decision_reason text,
  unique (organization_id, req_year, req_no)
);
-- طلب معلّق واحد لكل فرع
create unique index if not exists gl_reorder_one_pending on public.gl_reorder_requests (organization_id, branch_id) where status = 'pending';
create index if not exists gl_reorder_org_status on public.gl_reorder_requests (organization_id, status, created_at desc);

alter table public.gl_reorder_requests enable row level security;
drop policy if exists gl_reorder_sel on public.gl_reorder_requests;
create policy gl_reorder_sel on public.gl_reorder_requests for select to authenticated
  using (organization_id in (select public.my_organizations()) and public.gl__reorder_branch_ok(branch_id));
revoke all on public.gl_reorder_requests from anon, authenticated;
grant select on public.gl_reorder_requests to authenticated;
revoke all on sequence public.gl_reorder_requests_id_seq from anon, authenticated;

-- ── إنشاء وإرسال طلب (صلاحية reorder/create) ──
create or replace function public.gl_reorder_request_create(p_org bigint, p_branch bigint, p_items jsonb, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  n text := nullif(btrim(coalesce(p_notes, '')), '');
  yr int := extract(year from now())::int;
  nx int; rid bigint; cnt int; out_items jsonb; total numeric(14, 2);
begin
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  if not public.has_perm('reorder', 'create') then raise exception 'no permission to create reorder requests — لا تملك صلاحية إنشاء طلبات إعادة الطلب' using errcode = '42501'; end if;
  if not exists (select 1 from public.shops where id = p_branch and organization_id = p_org and coalesce(is_active, true)) then
    raise exception 'branch is not an active branch of this company — الفرع ليس فرعًا نشطًا في المنشأة' using errcode = '42501';
  end if;
  if not public.gl__reorder_branch_ok(p_branch) then raise exception 'this branch is not assigned to you — هذا الفرع غير مُسنَد إليك' using errcode = '42501'; end if;
  if n is not null and length(n) > 500 then raise exception 'notes too long — الملاحظات طويلة'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'items must be an array — الأصناف مطلوبة'; end if;
  cnt := jsonb_array_length(p_items);
  if cnt < 1 then raise exception 'add at least one item — أضف صنفًا واحدًا على الأقل'; end if;
  if cnt > 500 then raise exception 'too many items (max 500) — الحد الأقصى 500 صنف'; end if;

  -- أرقام الأصناف والكميات من العميل فقط؛ الاسم والكود والرصيد والتكلفة تُقرأ من قاعدة البيانات
  if exists (
    select 1 from jsonb_array_elements(p_items) e
    where jsonb_typeof(e -> 'product_id') <> 'number' or jsonb_typeof(e -> 'qty') <> 'number'
       or (e ->> 'qty')::numeric <= 0 or (e ->> 'qty')::numeric > 10000000
       or (e ? 'suggested' and (jsonb_typeof(e -> 'suggested') <> 'number' or (e ->> 'suggested')::numeric < 0))
  ) then raise exception 'invalid item or quantity — صنف أو كمية غير صالحة'; end if;
  if (select count(distinct (e ->> 'product_id')) from jsonb_array_elements(p_items) e) <> cnt then raise exception 'duplicate items — صنف مكرر في الطلب'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
    where not exists (select 1 from public.products p where p.id = (e ->> 'product_id')::bigint and p.shop_id = p_branch)
  ) then raise exception 'an item does not belong to this branch — صنف لا يتبع هذا الفرع'; end if;

  select jsonb_agg(jsonb_build_object(
           'product_id', p.id, 'code', p.product_code, 'name', p.product_name,
           'on_hand', coalesce(p.quantity, 0), 'reorder_level', p.reorder_level, 'min_qty', p.min_quantity,
           'cost', coalesce(p.price, 0), 'suggested', coalesce((e ->> 'suggested')::numeric, (e ->> 'qty')::numeric),
           'qty', round((e ->> 'qty')::numeric, 3)) order by p.product_name),
         round(sum(round((e ->> 'qty')::numeric, 3) * coalesce(p.price, 0)), 2)
    into out_items, total
    from jsonb_array_elements(p_items) e join public.products p on p.id = (e ->> 'product_id')::bigint;

  perform pg_advisory_xact_lock(hashtextextended('gl_reorder:' || p_org::text, 0));
  if exists (select 1 from public.gl_reorder_requests where organization_id = p_org and branch_id = p_branch and status = 'pending') then
    raise exception 'this branch already has a pending request — لهذا الفرع طلب معلّق بالفعل' using errcode = '23505';
  end if;
  select coalesce(max(req_no), 0) + 1 into nx from public.gl_reorder_requests where organization_id = p_org and req_year = yr;
  insert into public.gl_reorder_requests(organization_id, branch_id, req_year, req_no, items, items_count, est_value, notes, created_by)
    values (p_org, p_branch, yr, nx, out_items, cnt, coalesce(total, 0), n, auth.uid()) returning id into rid;
  perform public.gl__audit(p_org, null, 'reorder_create', null, jsonb_build_object('request_id', rid, 'req_no', nx, 'req_year', yr, 'branch_id', p_branch, 'items', cnt, 'est_value', total), n);
  return jsonb_build_object('id', rid, 'req_no', nx, 'req_year', yr);
end $$;

-- ── اعتماد أو رفض (صلاحية reorder/approve). الرفض يتطلب سببًا ──
create or replace function public.gl_reorder_request_decide(p_org bigint, p_id bigint, p_action text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.gl_reorder_requests%rowtype; why text := nullif(btrim(coalesce(p_reason, '')), ''); st text;
begin
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  if not public.has_perm('reorder', 'approve') then raise exception 'no permission to approve reorder requests — لا تملك صلاحية اعتماد طلبات إعادة الطلب' using errcode = '42501'; end if;
  if p_action not in ('approve', 'reject') then raise exception 'invalid action — إجراء غير صالح'; end if;
  if p_action = 'reject' and why is null then raise exception 'a reason is required to reject — سبب الرفض مطلوب'; end if;
  if why is not null and length(why) > 500 then raise exception 'reason too long — السبب طويل'; end if;
  select * into r from public.gl_reorder_requests where id = p_id and organization_id = p_org for update;
  if not found then raise exception 'request not found — الطلب غير موجود'; end if;
  if r.status <> 'pending' then raise exception 'request is no longer pending — الطلب لم يعد معلّقًا'; end if;
  st := case p_action when 'approve' then 'approved' else 'rejected' end;
  update public.gl_reorder_requests set status = st, decided_by = auth.uid(), decided_at = now(), decision_reason = why where id = p_id;
  perform public.gl__audit(p_org, null, 'reorder_' || p_action, jsonb_build_object('request_id', p_id, 'status', r.status),
    jsonb_build_object('request_id', p_id, 'req_no', r.req_no, 'req_year', r.req_year, 'branch_id', r.branch_id, 'status', st), why);
  return jsonb_build_object('id', p_id, 'status', st);
end $$;

-- ── إلغاء طلب معلّق: صاحبه (صلاحية create) أو معتمد الطلبات ──
create or replace function public.gl_reorder_request_cancel(p_org bigint, p_id bigint, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.gl_reorder_requests%rowtype; why text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  if why is not null and length(why) > 500 then raise exception 'reason too long — السبب طويل'; end if;
  select * into r from public.gl_reorder_requests where id = p_id and organization_id = p_org for update;
  if not found then raise exception 'request not found — الطلب غير موجود'; end if;
  if not ((r.created_by = auth.uid() and public.has_perm('reorder', 'create')) or public.has_perm('reorder', 'approve')) then
    raise exception 'you cannot cancel this request — لا يمكنك إلغاء هذا الطلب' using errcode = '42501';
  end if;
  if r.status <> 'pending' then raise exception 'request is no longer pending — الطلب لم يعد معلّقًا'; end if;
  update public.gl_reorder_requests set status = 'cancelled', decided_by = auth.uid(), decided_at = now(), decision_reason = why where id = p_id;
  perform public.gl__audit(p_org, null, 'reorder_cancel', jsonb_build_object('request_id', p_id, 'status', r.status),
    jsonb_build_object('request_id', p_id, 'req_no', r.req_no, 'req_year', r.req_year, 'branch_id', r.branch_id, 'status', 'cancelled'), why);
  return jsonb_build_object('id', p_id, 'status', 'cancelled');
end $$;

revoke all on function public.gl__reorder_branch_ok(bigint) from public, anon;
revoke all on function public.gl_reorder_request_create(bigint, bigint, jsonb, text) from public, anon;
revoke all on function public.gl_reorder_request_decide(bigint, bigint, text, text) from public, anon;
revoke all on function public.gl_reorder_request_cancel(bigint, bigint, text) from public, anon;
grant execute on function public.gl__reorder_branch_ok(bigint) to authenticated;
grant execute on function public.gl_reorder_request_create(bigint, bigint, jsonb, text) to authenticated;
grant execute on function public.gl_reorder_request_decide(bigint, bigint, text, text) to authenticated;
grant execute on function public.gl_reorder_request_cancel(bigint, bigint, text) to authenticated;
