-- =============================================================
-- عملاء مراكز الصيانة: سجل ثابت لكل مركز (العميل المحاسبي = المركز، والمستفيد = عميل المركز)
-- الفاتورة والدفعات على المركز؛ العميل النهائي مرجع تحليلي يربط الفاتورة بعميل المركز.
-- لا حذف: التعطيل فقط (لا حذف لبيانات محاسبية).
-- =============================================================
create table if not exists public.gl_end_customers (
  id bigint generated always as identity primary key,
  organization_id bigint not null,
  party_id bigint not null references public.gl_parties(id),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  phone text check (phone is null or char_length(phone) <= 30),
  vehicle text check (vehicle is null or char_length(vehicle) <= 120),
  notes text check (notes is null or char_length(notes) <= 500),
  is_active boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists gl_end_customers_uq on public.gl_end_customers (party_id, lower(btrim(name)), coalesce(phone, ''));
create index if not exists gl_end_customers_org on public.gl_end_customers (organization_id, party_id);

alter table public.gl_sales_invoices add column if not exists end_customer_id bigint references public.gl_end_customers(id);
create index if not exists gl_sales_invoices_end_customer on public.gl_sales_invoices (end_customer_id) where end_customer_id is not null;

-- المركز يجب أن يتبع نفس المنشأة
create or replace function public.gl_end_customers_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.gl_parties p where p.id = new.party_id and p.organization_id = new.organization_id) then
    raise exception 'المركز لا يتبع هذه المنشأة' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.party_id <> old.party_id or new.organization_id <> old.organization_id) then
    raise exception 'لا يمكن نقل العميل إلى مركز آخر' using errcode = '42501';
  end if;
  new.name := btrim(new.name);
  return new;
end $$;
drop trigger if exists gl_end_customers_guard on public.gl_end_customers;
create trigger gl_end_customers_guard before insert or update on public.gl_end_customers for each row execute function public.gl_end_customers_guard();

alter table public.gl_end_customers enable row level security;
drop policy if exists end_customers_select on public.gl_end_customers;
drop policy if exists end_customers_insert on public.gl_end_customers;
drop policy if exists end_customers_update on public.gl_end_customers;
create policy end_customers_select on public.gl_end_customers for select to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()));
create policy end_customers_insert on public.gl_end_customers for insert to authenticated
  with check (public.is_admin() or organization_id in (select public.my_organizations()));
create policy end_customers_update on public.gl_end_customers for update to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()))
  with check (public.is_admin() or organization_id in (select public.my_organizations()));
-- لا سياسة delete عمدًا.

-- مستخدم القراءة فقط لا يكتب (إن كان ملف read_only مطبقًا)
do $$ begin
  if to_regprocedure('public.is_read_only()') is not null then
    execute 'drop policy if exists ro_block_ins on public.gl_end_customers';
    execute 'drop policy if exists ro_block_upd on public.gl_end_customers';
    execute 'create policy ro_block_ins on public.gl_end_customers as restrictive for insert to authenticated with check (not public.is_read_only())';
    execute 'create policy ro_block_upd on public.gl_end_customers as restrictive for update to authenticated using (not public.is_read_only()) with check (not public.is_read_only())';
  end if;
end $$;

-- ربط فاتورة مرحّلة بعميل نهائي (نفس المنشأة ونفس المركز)
create or replace function public.set_invoice_end_customer(p_invoice bigint, p_end bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare inv record; ec record;
begin
  if auth.uid() is null then raise exception 'غير مصرّح' using errcode = '42501'; end if;
  if public.is_read_only() then raise exception 'حسابك للقراءة فقط' using errcode = '42501'; end if;
  select id, organization_id, party_id into inv from public.gl_sales_invoices where id = p_invoice;
  if not found then raise exception 'الفاتورة غير موجودة'; end if;
  if not (public.is_admin() or inv.organization_id in (select public.my_organizations())) then raise exception 'غير مصرّح' using errcode = '42501'; end if;
  if p_end is null then
    update public.gl_sales_invoices set end_customer_id = null where id = p_invoice;
    return jsonb_build_object('ok', true);
  end if;
  select * into ec from public.gl_end_customers where id = p_end;
  if not found or ec.organization_id <> inv.organization_id then raise exception 'العميل غير موجود'; end if;
  if inv.party_id is null or ec.party_id <> inv.party_id then raise exception 'العميل لا يتبع مركز الفاتورة'; end if;
  if not ec.is_active then raise exception 'العميل معطّل'; end if;
  update public.gl_sales_invoices set end_customer_id = p_end where id = p_invoice;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.set_invoice_end_customer(bigint, bigint) from public, anon;
grant execute on function public.set_invoice_end_customer(bigint, bigint) to authenticated;
