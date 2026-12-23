-- =============================================================
-- مذكرات التسليم (إثبات خروج البضاعة للعميل وتوقيعه) — مرتبطة بفاتورة مبيعات مرحَّلة.
--  * مستند متابعة فقط: لا أثر على المخزون (يُخصم عند ترحيل الفاتورة) ولا على القيود المحاسبية ولا على جدول الفواتير.
--  * الكمية المسلَّمة لكل صنف ≤ المفوتر − المسلَّم سابقًا (من المذكرات غير الملغاة). لقطة البنود تُبنى في الخادم من الفاتورة.
--  * الصلاحية على الخادم: has_perm('delivery-notes', 'create' | 'delete') + حساب القراءة فقط + انتماء الفاتورة للمنشأة وفرعها للمستخدم.
--  * لا كتابة مباشرة ولا حذف: كل التغييرات عبر الدوال، وكلها تُسجَّل في سجل التدقيق (gl_journal_audit بلا قيد).
--  * جدول ودوال جديدة فقط؛ لا أثر على أي بيانات قائمة.
-- =============================================================

create table if not exists public.gl_delivery_notes (
  id bigserial primary key,
  organization_id bigint not null,
  branch_id bigint not null,
  invoice_id bigint not null references public.gl_sales_invoices(id),
  note_year int not null,
  note_no int not null,
  note_date date not null,
  status text not null default 'delivered' check (status in ('delivered', 'cancelled')),
  receiver_name text,
  receiver_phone text,
  driver_name text,
  vehicle_no text,
  notes text,
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) > 0),
  items_count int not null check (items_count > 0),
  total_qty numeric(14, 3) not null check (total_qty > 0),
  created_by uuid,
  created_at timestamptz not null default now(),
  cancelled_by uuid,
  cancelled_at timestamptz,
  cancel_reason text,
  unique (organization_id, note_year, note_no)
);
create index if not exists gl_delivery_invoice on public.gl_delivery_notes (organization_id, invoice_id, status);
create index if not exists gl_delivery_org_date on public.gl_delivery_notes (organization_id, note_date desc, id desc);

alter table public.gl_delivery_notes enable row level security;
drop policy if exists gl_delivery_sel on public.gl_delivery_notes;
create policy gl_delivery_sel on public.gl_delivery_notes for select to authenticated
  using (organization_id in (select public.my_organizations()));
revoke all on public.gl_delivery_notes from anon, authenticated;
grant select on public.gl_delivery_notes to authenticated;
revoke all on sequence public.gl_delivery_notes_id_seq from anon, authenticated;

-- ── إنشاء مذكرة تسليم (صلاحية delivery-notes/create) ──
-- p_items: [{ "product_id": n, "qty": n }, ...] — الأرقام فقط من العميل؛ الكود والوصف والوحدة والمفوتر من الفاتورة في الخادم.
create or replace function public.gl_delivery_note_create(
  p_org bigint, p_invoice bigint, p_date date, p_items jsonb,
  p_receiver text default null, p_phone text default null, p_driver text default null, p_vehicle text default null, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  inv public.gl_sales_invoices%rowtype;
  yr int; nx int; nid bigint; cnt int; out_items jsonb; total numeric(14, 3); nx_over boolean;
  rcv text := nullif(btrim(coalesce(p_receiver, '')), ''); ph text := nullif(btrim(coalesce(p_phone, '')), '');
  drv text := nullif(btrim(coalesce(p_driver, '')), ''); veh text := nullif(btrim(coalesce(p_vehicle, '')), '');
  n text := nullif(btrim(coalesce(p_notes, '')), '');
begin
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  if not public.has_perm('delivery-notes', 'create') then raise exception 'no permission to create delivery notes — لا تملك صلاحية إنشاء مذكرات التسليم' using errcode = '42501'; end if;
  if p_date is null then raise exception 'date is required — التاريخ مطلوب'; end if;
  if p_date > (now() at time zone 'Asia/Riyadh')::date + 1 then raise exception 'date is in the future — التاريخ في المستقبل'; end if;
  if length(coalesce(rcv, '')) > 120 or length(coalesce(ph, '')) > 40 or length(coalesce(drv, '')) > 120 or length(coalesce(veh, '')) > 40 or length(coalesce(n, '')) > 500 then
    raise exception 'a field is too long — حقل أطول من المسموح';
  end if;

  select * into inv from public.gl_sales_invoices where id = p_invoice and organization_id = p_org;
  if not found then raise exception 'invoice not found — الفاتورة غير موجودة'; end if;
  if inv.status <> 'posted' then raise exception 'only posted invoices can be delivered — التسليم لفواتير مرحَّلة فقط'; end if;
  if not exists (select 1 from public.my_branches() b where b.id = inv.branch_id) then
    raise exception 'this invoice branch is not assigned to you — فرع الفاتورة غير مُسنَد إليك' using errcode = '42501';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'items must be an array — البنود مطلوبة'; end if;
  cnt := jsonb_array_length(p_items);
  if cnt < 1 then raise exception 'add at least one item — أضف بندًا واحدًا على الأقل'; end if;
  if cnt > 500 then raise exception 'too many items (max 500) — الحد الأقصى 500 بند'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
    where jsonb_typeof(e -> 'product_id') <> 'number' or jsonb_typeof(e -> 'qty') <> 'number'
       or (e ->> 'qty')::numeric <= 0 or (e ->> 'qty')::numeric > 10000000
  ) then raise exception 'invalid item or quantity — صنف أو كمية غير صالحة'; end if;
  if (select count(distinct (e ->> 'product_id')) from jsonb_array_elements(p_items) e) <> cnt then raise exception 'duplicate items — صنف مكرر'; end if;

  -- قفل لكل فاتورة: يمنع مذكرتين متزامنتين من تجاوز المفوتر
  perform pg_advisory_xact_lock(hashtextextended('gl_delivery_inv:' || p_invoice::text, 0));

  with inv_lines as (
    select (i ->> 'product_id')::bigint as pid,
           sum((i ->> 'qty')::numeric) as inv_qty,
           (array_agg(coalesce(i ->> 'product_code', '') order by ord))[1] as code,
           (array_agg(coalesce(i ->> 'description', i ->> 'name', '') order by ord))[1] as descr,
           (array_agg(coalesce(i ->> 'unit', '') order by ord))[1] as unit
    from jsonb_array_elements(inv.items) with ordinality as t(i, ord)
    where jsonb_typeof(i -> 'product_id') = 'number' and jsonb_typeof(i -> 'qty') = 'number' and (i ->> 'qty')::numeric > 0
    group by 1
  ), done as (
    select (d ->> 'product_id')::bigint as pid, sum((d ->> 'qty')::numeric) as q
    from public.gl_delivery_notes n, jsonb_array_elements(n.items) d
    where n.invoice_id = p_invoice and n.organization_id = p_org and n.status = 'delivered'
    group by 1
  ), want as (
    select (e ->> 'product_id')::bigint as pid, round((e ->> 'qty')::numeric, 3) as qty from jsonb_array_elements(p_items) e
  )
  select
    case when bool_or(l.pid is null) then null else jsonb_agg(jsonb_build_object(
      'product_id', w.pid, 'code', l.code, 'description', l.descr, 'unit', nullif(l.unit, ''),
      'invoiced_qty', l.inv_qty, 'delivered_before', coalesce(d.q, 0), 'qty', w.qty) order by w.pid) end,
    sum(w.qty),
    bool_or(w.qty > l.inv_qty - coalesce(d.q, 0) + 0.0005)
  into out_items, total, nx_over
  from want w left join inv_lines l on l.pid = w.pid left join done d on d.pid = w.pid;

  if out_items is null then raise exception 'an item is not in this invoice — صنف غير موجود في الفاتورة'; end if;
  if nx_over then raise exception 'quantity exceeds the remaining undelivered quantity — الكمية أكبر من المتبقي للتسليم'; end if;

  yr := extract(year from p_date)::int;
  perform pg_advisory_xact_lock(hashtextextended('gl_delivery_no:' || p_org::text, 0));
  select coalesce(max(note_no), 0) + 1 into nx from public.gl_delivery_notes where organization_id = p_org and note_year = yr;
  insert into public.gl_delivery_notes(organization_id, branch_id, invoice_id, note_year, note_no, note_date, receiver_name, receiver_phone, driver_name, vehicle_no, notes, items, items_count, total_qty, created_by)
    values (p_org, inv.branch_id, p_invoice, yr, nx, p_date, rcv, ph, drv, veh, n, out_items, cnt, total, auth.uid()) returning id into nid;
  perform public.gl__audit(p_org, null, 'delivery_create', null,
    jsonb_build_object('note_id', nid, 'note_no', nx, 'note_year', yr, 'invoice_id', p_invoice, 'invoice_no', inv.invoice_no, 'branch_id', inv.branch_id, 'items', cnt, 'total_qty', total), n);
  return jsonb_build_object('id', nid, 'note_no', nx, 'note_year', yr);
end $$;

-- ── إلغاء مذكرة: صاحبها (صلاحية create) أو من يملك delivery-notes/delete. لا حذف؛ الكمية تعود للمتبقي ──
create or replace function public.gl_delivery_note_cancel(p_org bigint, p_id bigint, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.gl_delivery_notes%rowtype; why text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  if why is not null and length(why) > 500 then raise exception 'reason too long — السبب طويل'; end if;
  select * into r from public.gl_delivery_notes where id = p_id and organization_id = p_org for update;
  if not found then raise exception 'delivery note not found — المذكرة غير موجودة'; end if;
  if not ((r.created_by = auth.uid() and public.has_perm('delivery-notes', 'create')) or public.has_perm('delivery-notes', 'delete')) then
    raise exception 'you cannot cancel this delivery note — لا يمكنك إلغاء هذه المذكرة' using errcode = '42501';
  end if;
  if r.status <> 'delivered' then raise exception 'delivery note is already cancelled — المذكرة ملغاة بالفعل'; end if;
  update public.gl_delivery_notes set status = 'cancelled', cancelled_by = auth.uid(), cancelled_at = now(), cancel_reason = why where id = p_id;
  perform public.gl__audit(p_org, null, 'delivery_cancel', jsonb_build_object('note_id', p_id, 'status', r.status),
    jsonb_build_object('note_id', p_id, 'note_no', r.note_no, 'note_year', r.note_year, 'invoice_id', r.invoice_id, 'status', 'cancelled'), why);
  return jsonb_build_object('id', p_id, 'status', 'cancelled');
end $$;

revoke all on function public.gl_delivery_note_create(bigint, bigint, date, jsonb, text, text, text, text, text) from public, anon;
revoke all on function public.gl_delivery_note_cancel(bigint, bigint, text) from public, anon;
grant execute on function public.gl_delivery_note_create(bigint, bigint, date, jsonb, text, text, text, text, text) to authenticated;
grant execute on function public.gl_delivery_note_cancel(bigint, bigint, text) to authenticated;
