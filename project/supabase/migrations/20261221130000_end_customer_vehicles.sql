-- =============================================================
-- أسطول سيارات لعميل المركز: لكل عميل عدة سيارات، وتُربط الفاتورة بسيارة محددة (اختياريًا) لتقرير لكل سيارة.
-- لا حذف: تعطيل السيارة فقط. العمود القديم gl_end_customers.vehicle يبقى كما هو (لا يُعدَّل ولا يُحذف).
-- ملاحظة أمان: قفل المستندات الصادرة (trg_lock_issued_doc) يسمح الآن بتعديل end_vehicle_id بعد الترحيل
-- كما يسمح بـ end_customer_id (رابط تحليلي لا يغيّر أي مبلغ ولا قيد). لا شيء آخر يُسمح به.
-- =============================================================
create table if not exists public.gl_end_customer_vehicles (
  id bigint generated always as identity primary key,
  organization_id bigint not null,
  end_customer_id bigint not null references public.gl_end_customers(id),
  plate text check (plate is null or char_length(btrim(plate)) between 1 and 40),
  model text check (model is null or char_length(btrim(model)) between 1 and 120),
  notes text check (notes is null or char_length(notes) <= 300),
  is_active boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint gl_ecv_has_identity check (plate is not null or model is not null)
);
create unique index if not exists gl_ecv_plate_uq on public.gl_end_customer_vehicles (end_customer_id, lower(regexp_replace(plate, '\s+', '', 'g'))) where plate is not null;
create unique index if not exists gl_ecv_model_uq on public.gl_end_customer_vehicles (end_customer_id, lower(regexp_replace(model, '\s+', '', 'g'))) where plate is null;
create index if not exists gl_ecv_org on public.gl_end_customer_vehicles (organization_id, end_customer_id);

alter table public.gl_sales_invoices add column if not exists end_vehicle_id bigint references public.gl_end_customer_vehicles(id);
create index if not exists gl_sales_invoices_end_vehicle on public.gl_sales_invoices (end_vehicle_id) where end_vehicle_id is not null;

-- السيارة تتبع عميلًا من نفس المنشأة ولا تُنقل
create or replace function public.gl_end_customer_vehicles_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.gl_end_customers e where e.id = new.end_customer_id and e.organization_id = new.organization_id) then
    raise exception 'العميل لا يتبع هذه المنشأة' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.end_customer_id <> old.end_customer_id or new.organization_id <> old.organization_id) then
    raise exception 'لا يمكن نقل السيارة إلى عميل آخر' using errcode = '42501';
  end if;
  new.plate := nullif(btrim(new.plate), '');
  new.model := nullif(btrim(new.model), '');
  return new;
end $$;
drop trigger if exists gl_end_customer_vehicles_guard on public.gl_end_customer_vehicles;
create trigger gl_end_customer_vehicles_guard before insert or update on public.gl_end_customer_vehicles for each row execute function public.gl_end_customer_vehicles_guard();

alter table public.gl_end_customer_vehicles enable row level security;
drop policy if exists end_vehicles_select on public.gl_end_customer_vehicles;
drop policy if exists end_vehicles_insert on public.gl_end_customer_vehicles;
drop policy if exists end_vehicles_update on public.gl_end_customer_vehicles;
create policy end_vehicles_select on public.gl_end_customer_vehicles for select to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()));
create policy end_vehicles_insert on public.gl_end_customer_vehicles for insert to authenticated
  with check (public.is_admin() or organization_id in (select public.my_organizations()));
create policy end_vehicles_update on public.gl_end_customer_vehicles for update to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()))
  with check (public.is_admin() or organization_id in (select public.my_organizations()));
-- لا سياسة delete عمدًا.

do $$ begin
  if to_regprocedure('public.is_read_only()') is not null then
    execute 'drop policy if exists ro_block_ins on public.gl_end_customer_vehicles';
    execute 'drop policy if exists ro_block_upd on public.gl_end_customer_vehicles';
    execute 'create policy ro_block_ins on public.gl_end_customer_vehicles as restrictive for insert to authenticated with check (not public.is_read_only())';
    execute 'create policy ro_block_upd on public.gl_end_customer_vehicles as restrictive for update to authenticated using (not public.is_read_only()) with check (not public.is_read_only())';
  end if;
end $$;

-- ترحيل بيانات السيارة القديمة (نص واحد لكل عميل) إلى الجدول الجديد دون تعديل العمود القديم
insert into public.gl_end_customer_vehicles (organization_id, end_customer_id, plate, model)
select e.organization_id, e.id,
       case when char_length(btrim(e.vehicle)) <= 40 then btrim(e.vehicle) end,
       case when char_length(btrim(e.vehicle)) > 40 then btrim(e.vehicle) end
from public.gl_end_customers e
where e.vehicle is not null and btrim(e.vehicle) <> ''
on conflict do nothing;

-- قفل المستندات الصادرة: يُسمح بتعديل end_vehicle_id مع end_customer_id (رابط تحليلي فقط)
create or replace function public.trg_lock_issued_doc()
returns trigger
language plpgsql security definer set search_path to 'public'
as $function$
begin
  if coalesce(current_setting('app.allow_issued_edit', true), '') = 'on' then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'DELETE' then
    if old.status = 'posted' then raise exception 'issued_document_locked: an issued document cannot be deleted; correct it with a credit/debit note' using errcode = '23514'; end if;
    return old;
  end if;
  if old.status is distinct from 'posted' then return new; end if;
  if (to_jsonb(new) - 'end_customer_id' - 'end_vehicle_id' - 'items') is distinct from (to_jsonb(old) - 'end_customer_id' - 'end_vehicle_id' - 'items') then
    raise exception 'issued_document_locked: an issued document cannot be edited; correct it with a credit/debit note' using errcode = '23514';
  end if;
  if new.items is distinct from old.items and not public._items_same_except_cost(old.items, new.items) then
    raise exception 'issued_document_locked: document lines cannot be edited after issue' using errcode = '23514';
  end if;
  return new;
end $function$;

-- ربط فاتورة بعميل وسيارة معًا (السيارة تتبع العميل نفسه، والعميل يتبع مركز الفاتورة)
create or replace function public.set_invoice_end_link(p_invoice bigint, p_end bigint, p_vehicle bigint default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare inv record; ec record; v record;
begin
  if auth.uid() is null then raise exception 'غير مصرّح' using errcode = '42501'; end if;
  if public.is_read_only() then raise exception 'حسابك للقراءة فقط' using errcode = '42501'; end if;
  select id, organization_id, party_id into inv from public.gl_sales_invoices where id = p_invoice;
  if not found then raise exception 'الفاتورة غير موجودة'; end if;
  if not (public.is_admin() or inv.organization_id in (select public.my_organizations())) then raise exception 'غير مصرّح' using errcode = '42501'; end if;
  if p_end is null then
    if p_vehicle is not null then raise exception 'لا يمكن ربط سيارة بلا عميل'; end if;
    update public.gl_sales_invoices set end_customer_id = null, end_vehicle_id = null where id = p_invoice;
    return jsonb_build_object('ok', true);
  end if;
  select * into ec from public.gl_end_customers where id = p_end;
  if not found or ec.organization_id <> inv.organization_id then raise exception 'العميل غير موجود'; end if;
  if inv.party_id is null or ec.party_id <> inv.party_id then raise exception 'العميل لا يتبع مركز الفاتورة'; end if;
  if not ec.is_active then raise exception 'العميل معطّل'; end if;
  if p_vehicle is not null then
    select * into v from public.gl_end_customer_vehicles where id = p_vehicle;
    if not found or v.organization_id <> inv.organization_id or v.end_customer_id <> p_end then raise exception 'السيارة لا تتبع هذا العميل'; end if;
    if not v.is_active then raise exception 'السيارة معطّلة'; end if;
  end if;
  update public.gl_sales_invoices set end_customer_id = p_end, end_vehicle_id = p_vehicle where id = p_invoice;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.set_invoice_end_link(bigint, bigint, bigint) from public, anon;
grant execute on function public.set_invoice_end_link(bigint, bigint, bigint) to authenticated;
