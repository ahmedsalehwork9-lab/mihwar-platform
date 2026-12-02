-- =============================================================
-- طلبات إضافة الفروع بموافقة صاحب المنصة
-- مراجعة قبل التطبيق: كله إضافي، لا يحذف ولا يعدّل بيانات محاسبية.
--  • organizations.max_branches / branch_approval_mode
--  • branch_requests (طلب = حمولة JSON + حالة)
--  • دوال: submit / approve / reject / cancel (ذرّية، SECURITY DEFINER)
--  • محفّز يمنع إنشاء فرع جديد مباشرة خارج مسار الاعتماد (المدير يمر)
-- =============================================================

-- 1) حدود المنشأة -----------------------------------------------------------
alter table public.organizations add column if not exists max_branches integer;
alter table public.organizations add column if not exists branch_approval_mode text not null default 'always';
do $$ begin
  alter table public.organizations add constraint organizations_branch_approval_mode_chk check (branch_approval_mode in ('always','within_limit'));
exception when duplicate_object then null; end $$;

-- المنشآت القائمة: الحد = الأكبر بين ٥ وعدد فروعها الحالية، فلا يُكسر شيء قائم.
update public.organizations o
   set max_branches = greatest(5, (select count(*)::int from public.shops s where s.organization_id = o.id and s.shop_type = 'branch'))
 where o.max_branches is null;
alter table public.organizations alter column max_branches set default 5;
alter table public.organizations alter column max_branches set not null;
do $$ begin
  alter table public.organizations add constraint organizations_max_branches_chk check (max_branches between 1 and 500);
exception when duplicate_object then null; end $$;

-- 2) جدول الطلبات -----------------------------------------------------------
create table if not exists public.branch_requests (
  id              bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id) on delete cascade,
  requested_by    uuid   not null default auth.uid(),
  status          text   not null default 'pending' check (status in ('pending','approved','rejected','cancelled','failed')),
  payload         jsonb  not null,
  reject_reason   text   check (reject_reason is null or char_length(reject_reason) <= 500),
  error           text,
  decided_by      uuid,
  decided_at      timestamptz,
  result_shop_id  bigint references public.shops(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index if not exists branch_requests_org_status_idx on public.branch_requests (organization_id, status);
create index if not exists branch_requests_status_created_idx on public.branch_requests (status, created_at desc);

alter table public.branch_requests enable row level security;
drop policy if exists "branch_requests_select" on public.branch_requests;
create policy "branch_requests_select" on public.branch_requests for select to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()));
-- لا سياسات إدراج/تعديل/حذف: الكتابة عبر الدوال فقط.
revoke all on public.branch_requests from anon, authenticated;
grant select on public.branch_requests to authenticated;

-- 3) دوال مساعدة ------------------------------------------------------------
create or replace function public.org_branch_usage(p_org bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'used',    (select count(*) from shops s where s.organization_id = p_org and s.shop_type = 'branch'),
    'pending', (select count(*) from branch_requests r where r.organization_id = p_org and r.status = 'pending'),
    'max',     (select max_branches from organizations where id = p_org));
$$;

create or replace function public._branch_req_can_request(p_org bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from organizations o where o.id = p_org and o.owner_id = auth.uid())
      or exists (select 1 from organization_members m where m.organization_id = p_org and m.user_id = auth.uid() and m.role in ('owner','admin'));
$$;

-- مستخدمو المنشأة: عبر store_id أو user_branches أو organization_members
create or replace function public._org_user_ids(p_org bigint) returns setof uuid
language sql stable security definer set search_path = public as $$
  select p.id from profiles p join shops s on s.id = p.store_id where s.organization_id = p_org
  union select ub.user_id from user_branches ub join shops s on s.id = ub.branch_id where s.organization_id = p_org
  union select m.user_id from organization_members m where m.organization_id = p_org
$$;

-- 4) التنفيذ الفعلي للطلب (داخلي، ذرّي) ---------------------------------------
create or replace function public._branch_req_exec(p_id bigint, p_actor uuid) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  r record; org record; v jsonb; new_id bigint; src_id bigint;
  inv_acc bigint; u uuid; uids uuid[]; usage jsonb; wh_name text;
begin
  select * into r from branch_requests where id = p_id for update;
  if not found then raise exception 'الطلب غير موجود'; end if;
  if r.status <> 'pending' then raise exception 'الطلب ليس بانتظار الاعتماد (الحالة: %)', r.status; end if;
  select * into org from organizations where id = r.organization_id for update;
  v := r.payload;

  usage := org_branch_usage(org.id);
  if (usage->>'used')::int + 1 > (usage->>'max')::int then
    raise exception 'تجاوز الحد الأقصى للفروع (% من %)', usage->>'used', usage->>'max';
  end if;

  perform set_config('app.branch_exec', '1', true);
  insert into shops (shop_name, phone, city, whatsapp, address, organization_id, owner_id, shop_type, is_active)
  values (btrim(v->>'name'), nullif(btrim(v->>'phone'), ''), nullif(btrim(v->>'city'), ''), nullif(btrim(v->>'whatsapp'), ''),
          nullif(btrim(v->>'address'), ''), org.id, org.owner_id, 'branch', true)
  returning id into new_id;

  src_id := nullif(v->>'copy_from_branch_id', '')::bigint;
  if src_id is not null then
    if not exists (select 1 from shops where id = src_id and organization_id = org.id) then
      raise exception 'الفرع المصدر لا يتبع المنشأة';
    end if;
    if coalesce((v #>> '{copy,margin}')::boolean, false) then
      update shops n set default_margin_percent = s.default_margin_percent, default_profit_margin = s.default_profit_margin
        from shops s where s.id = src_id and n.id = new_id;
    end if;
    if coalesce((v #>> '{copy,print}')::boolean, false) then
      update shops n set print_prefs = s.print_prefs from shops s where s.id = src_id and n.id = new_id;
    end if;
    if coalesce((v #>> '{copy,map}')::boolean, false) then
      insert into gl_account_map (organization_id, branch_id, role, account_id)
        select organization_id, new_id, role, account_id from gl_account_map where branch_id = src_id;
    end if;
  end if;

  if coalesce((v #>> '{warehouse,create}')::boolean, false) then
    wh_name := coalesce(nullif(btrim(v #>> '{warehouse,name}'), ''), 'مخزن ' || btrim(v->>'name'));
    select a.id into inv_acc from gl_account_map m join gl_accounts a on a.id = m.account_id
      where m.organization_id = org.id and m.role = 'inventory' and (m.branch_id = new_id or m.branch_id is null)
        and a.organization_id = org.id and a.type = 'asset' and a.is_active and not a.is_group
      order by (m.branch_id is null) limit 1;
    insert into warehouses (organization_id, branch_id, name, is_default, inventory_account_id)
      values (org.id, new_id, wh_name, true, inv_acc);
  end if;

  select coalesce(array_agg(x::uuid), '{}') into uids from jsonb_array_elements_text(coalesce(v->'user_ids', '[]'::jsonb)) x;
  foreach u in array uids loop
    if not exists (select 1 from _org_user_ids(org.id) w where w = u) then
      raise exception 'المستخدم % لا يتبع المنشأة', u;
    end if;
    insert into user_branches (user_id, branch_id) values (u, new_id) on conflict do nothing;
  end loop;

  update branch_requests set status = 'approved', decided_by = p_actor, decided_at = now(), result_shop_id = new_id, error = null where id = p_id;
  return new_id;
end $$;

-- 5) الواجهة العامة للدوال --------------------------------------------------
create or replace function public.submit_branch_request(p_org bigint, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb := coalesce(p_payload, '{}'::jsonb); nm text := btrim(coalesce(p_payload->>'name', ''));
  org record; usage jsonb; rid bigint; res jsonb; u text; src bigint;
begin
  if auth.uid() is null then raise exception 'يجب تسجيل الدخول'; end if;
  select * into org from organizations where id = p_org;
  if not found then raise exception 'المنشأة غير موجودة'; end if;
  if not _branch_req_can_request(p_org) then raise exception 'غير مصرّح لك بإضافة فروع لهذه المنشأة' using errcode = '42501'; end if;
  if char_length(nm) < 2 or char_length(nm) > 120 then raise exception 'اسم الفرع مطلوب (٢–١٢٠ حرفًا)'; end if;
  if exists (select 1 from shops where organization_id = p_org and lower(btrim(shop_name)) = lower(nm)) then
    raise exception 'يوجد فرع بنفس الاسم في المنشأة'; end if;
  if exists (select 1 from branch_requests where organization_id = p_org and status = 'pending' and lower(btrim(payload->>'name')) = lower(nm)) then
    raise exception 'يوجد طلب معلّق بنفس الاسم'; end if;
  src := nullif(v->>'copy_from_branch_id', '')::bigint;
  if src is not null and not exists (select 1 from shops where id = src and organization_id = p_org) then
    raise exception 'الفرع المصدر لا يتبع المنشأة'; end if;
  for u in select jsonb_array_elements_text(coalesce(v->'user_ids', '[]'::jsonb)) loop
    if not exists (select 1 from _org_user_ids(p_org) w where w = u::uuid) then raise exception 'مستخدم لا يتبع المنشأة'; end if;
  end loop;
  usage := org_branch_usage(p_org);
  if (usage->>'used')::int + (usage->>'pending')::int + 1 > (usage->>'max')::int then
    raise exception 'تجاوز الحد الأقصى للفروع (% مستخدم + % معلّق من %)', usage->>'used', usage->>'pending', usage->>'max'; end if;

  insert into branch_requests (organization_id, requested_by, payload)
    values (p_org, auth.uid(), jsonb_build_object(
      'name', nm, 'city', v->'city', 'phone', v->'phone', 'whatsapp', v->'whatsapp', 'address', v->'address',
      'copy_from_branch_id', v->'copy_from_branch_id', 'copy', coalesce(v->'copy', '{}'::jsonb),
      'warehouse', coalesce(v->'warehouse', '{}'::jsonb), 'user_ids', coalesce(v->'user_ids', '[]'::jsonb)))
    returning id into rid;

  -- وضع «ضمن الحد تلقائيًا»: يُعتمد فورًا (الحد فُحص أعلاه).
  if org.branch_approval_mode = 'within_limit' then
    begin
      perform _branch_req_exec(rid, null);
      res := jsonb_build_object('ok', true, 'id', rid, 'status', 'approved');
    exception when others then
      update branch_requests set status = 'failed', error = sqlerrm where id = rid;
      res := jsonb_build_object('ok', false, 'id', rid, 'status', 'failed', 'error', sqlerrm);
    end;
    return res;
  end if;
  return jsonb_build_object('ok', true, 'id', rid, 'status', 'pending');
end $$;

create or replace function public.approve_branch_request(p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare sid bigint;
begin
  if not public.is_admin() then raise exception 'لصاحب المنصة فقط' using errcode = '42501'; end if;
  begin
    sid := _branch_req_exec(p_id, auth.uid());
    return jsonb_build_object('ok', true, 'shop_id', sid);
  exception when others then
    -- تراجعت كل خطوات التنفيذ تلقائيًا؛ نسجّل السبب فقط.
    update branch_requests set status = 'failed', error = sqlerrm, decided_by = auth.uid(), decided_at = now()
      where id = p_id and status = 'pending';
    return jsonb_build_object('ok', false, 'error', sqlerrm);
  end;
end $$;

create or replace function public.reject_branch_request(p_id bigint, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'لصاحب المنصة فقط' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'سبب الرفض مطلوب'; end if;
  update branch_requests set status = 'rejected', reject_reason = left(btrim(p_reason), 500), decided_by = auth.uid(), decided_at = now()
    where id = p_id and status = 'pending';
  if not found then raise exception 'الطلب غير موجود أو ليس بانتظار الاعتماد'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.cancel_branch_request(p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select * into r from branch_requests where id = p_id;
  if not found then raise exception 'الطلب غير موجود'; end if;
  if not (public.is_admin() or r.requested_by = auth.uid() or _branch_req_can_request(r.organization_id)) then
    raise exception 'غير مصرّح' using errcode = '42501'; end if;
  update branch_requests set status = 'cancelled', decided_by = auth.uid(), decided_at = now() where id = p_id and status = 'pending';
  if not found then raise exception 'الطلب ليس بانتظار الاعتماد'; end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.submit_branch_request(bigint, jsonb), public.approve_branch_request(bigint), public.reject_branch_request(bigint, text),
  public.cancel_branch_request(bigint), public.org_branch_usage(bigint), public._branch_req_exec(bigint, uuid),
  public._branch_req_can_request(bigint), public._org_user_ids(bigint) from public, anon, authenticated;
grant execute on function public.submit_branch_request(bigint, jsonb), public.approve_branch_request(bigint), public.reject_branch_request(bigint, text),
  public.cancel_branch_request(bigint), public.org_branch_usage(bigint) to authenticated;

-- 6) محفّز: لا فرع جديد في منشأة قائمة إلا عبر الاعتماد أو بواسطة المدير -------
create or replace function public.shops_branch_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.shop_type = 'branch' and new.organization_id is not null
     and exists (select 1 from shops s where s.organization_id = new.organization_id)
     and not public.is_admin()
     and coalesce(current_setting('app.branch_exec', true), '') <> '1' then
    raise exception 'إضافة فرع جديدة تتم عبر طلب اعتماد من صاحب المنصة' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists trg_shops_branch_guard on public.shops;
create trigger trg_shops_branch_guard before insert on public.shops for each row execute function public.shops_branch_guard();
