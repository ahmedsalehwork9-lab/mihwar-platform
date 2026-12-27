-- استلام البضاعة على أوامر الشراء (مطابقة ثلاثية: أمر الشراء ↔ الاستلام ↔ فاتورة المورد).
-- وثيقة فقط: لا تغيّر المخزون ولا الأرصدة ولا القيود (المخزون والمحاسبة يبقيان بفاتورة المشتريات كما هو اليوم).
-- لا يعدّل أي جدول موجود. التراجع: sql/goods_receipts_rollback.sql.
create table if not exists public.gl_goods_receipts (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id),
  branch_id bigint references public.shops(id),
  po_id bigint not null references public.gl_purchase_orders(id),
  grn_no integer not null,
  grn_year integer not null,
  date date not null default current_date,
  items jsonb not null default '[]'::jsonb,
  notes text,
  status text not null default 'posted',
  cancelled_at timestamptz,
  cancel_reason text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint gl_goods_receipts_status_check check (status in ('posted', 'cancelled')),
  constraint chk_grn_items check (jsonb_typeof(items) = 'array'),
  constraint gl_goods_receipts_no_uniq unique (organization_id, grn_year, grn_no)
);
create index if not exists gl_goods_receipts_po_idx on public.gl_goods_receipts (po_id);
create index if not exists gl_goods_receipts_org_date_idx on public.gl_goods_receipts (organization_id, date desc);

alter table public.gl_goods_receipts enable row level security;
drop policy if exists gl_goods_receipts_sel on public.gl_goods_receipts;
create policy gl_goods_receipts_sel on public.gl_goods_receipts for select to authenticated
  using (organization_id in (select public.my_organizations()));
drop policy if exists branch_scope on public.gl_goods_receipts;
create policy branch_scope on public.gl_goods_receipts as restrictive for select to authenticated
  using ((select public.my_branch_scope()) is null or branch_id = any (((select public.my_branch_scope()))::bigint[]));
revoke all on public.gl_goods_receipts from anon, authenticated;
grant select on public.gl_goods_receipts to authenticated;

-- تسجيل استلام: p_items = [{line: <فهرس السطر في أمر الشراء من 0>, qty: <كمية>}]. المجموع التراكمي لكل سطر لا يتجاوز كمية الأمر.
create or replace function public.gl_grn_create(p_org bigint, p_po bigint, p_date date, p_items jsonb, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare po record; yr int; nxt int; new_id bigint; n_lines int;
begin
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  if not (public.is_admin() or public.has_perm('purchase-orders', 'create')) then
    raise exception 'no permission to receive goods — لا تملك صلاحية تسجيل الاستلام' using errcode = '42501';
  end if;
  select * into po from public.gl_purchase_orders where id = p_po and organization_id = p_org;
  if not found then raise exception 'purchase order not found — أمر الشراء غير موجود' using errcode = '42501'; end if;
  if not (po.branch_id is null or public.branch_in_scope(po.branch_id)) then raise exception 'branch_out_of_scope: لا تملك صلاحية العمل على هذا الفرع' using errcode = '42501'; end if;
  if po.status not in ('sent', 'received') then raise exception 'order must be sent first — يجب أن يكون الأمر مُرسَلًا أو مستلَمًا'; end if;
  if p_date is null then raise exception 'date required — التاريخ مطلوب'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 then raise exception 'no items — لا توجد أصناف مستلمة'; end if;
  if jsonb_array_length(p_items) > 500 then raise exception 'too many lines — عدد الأسطر كبير'; end if;
  n_lines := jsonb_array_length(po.items);

  perform pg_advisory_xact_lock(hashtext('grn:' || p_org::text));
  drop table if exists pg_temp._grn_src;
  create temporary table _grn_src on commit drop as
    select (e ->> 'line')::int as ln, round((e ->> 'qty')::numeric, 3) as qty from jsonb_array_elements(p_items) e;

  if exists (select 1 from _grn_src where ln is null or qty is null or ln < 0 or ln >= n_lines or qty <= 0) then raise exception 'invalid line — سطر غير صالح'; end if;
  if exists (select 1 from _grn_src group by ln having count(*) > 1) then raise exception 'duplicate lines — أسطر مكررة'; end if;
  if exists (
    select 1 from _grn_src s
    where s.qty + coalesce((select sum((x ->> 'qty')::numeric) from public.gl_goods_receipts g, jsonb_array_elements(g.items) x
                            where g.po_id = p_po and g.status = 'posted' and (x ->> 'line')::int = s.ln), 0)
          > coalesce((po.items -> s.ln ->> 'qty')::numeric, 0) + 0.0005
  ) then raise exception 'received quantity exceeds the ordered quantity — الكمية المستلمة تتجاوز كمية الأمر'; end if;

  yr := extract(year from p_date)::int;
  select coalesce(max(grn_no), 0) + 1 into nxt from public.gl_goods_receipts where organization_id = p_org and grn_year = yr;
  insert into public.gl_goods_receipts(organization_id, branch_id, po_id, grn_no, grn_year, date, items, notes)
    values (p_org, po.branch_id, p_po, nxt, yr, p_date,
            (select jsonb_agg(jsonb_build_object('line', ln, 'qty', qty) order by ln) from _grn_src), nullif(btrim(coalesce(p_notes, '')), ''))
    returning id into new_id;
  perform public.gl__audit(p_org, null, 'grn_create', null, jsonb_build_object('grn_id', new_id, 'po_id', p_po, 'no', nxt, 'year', yr), null);
  return jsonb_build_object('id', new_id, 'grn_no', nxt, 'grn_year', yr);
end $$;

-- إلغاء استلام مسجَّل (لا حذف): يعود الكمية متاحة للاستلام من جديد.
create or replace function public.gl_grn_cancel(p_org bigint, p_grn bigint, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g record;
begin
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  if not (public.is_admin() or public.has_perm('purchase-orders', 'delete')) then
    raise exception 'no permission to cancel receipts — لا تملك صلاحية إلغاء الاستلام' using errcode = '42501';
  end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'reason required — سبب الإلغاء مطلوب'; end if;
  select * into g from public.gl_goods_receipts where id = p_grn and organization_id = p_org for update;
  if not found then raise exception 'receipt not found — الاستلام غير موجود' using errcode = '42501'; end if;
  if not (g.branch_id is null or public.branch_in_scope(g.branch_id)) then raise exception 'branch_out_of_scope: لا تملك صلاحية العمل على هذا الفرع' using errcode = '42501'; end if;
  if g.status = 'cancelled' then raise exception 'already cancelled — ملغى مسبقًا'; end if;
  update public.gl_goods_receipts set status = 'cancelled', cancelled_at = now(), cancel_reason = btrim(p_reason) where id = p_grn;
  perform public.gl__audit(p_org, null, 'grn_cancel', jsonb_build_object('grn_id', p_grn), jsonb_build_object('status', 'cancelled'), btrim(p_reason));
  return jsonb_build_object('id', p_grn, 'status', 'cancelled');
end $$;

revoke all on function public.gl_grn_create(bigint, bigint, date, jsonb, text) from public, anon;
revoke all on function public.gl_grn_cancel(bigint, bigint, text) from public, anon;
grant execute on function public.gl_grn_create(bigint, bigint, date, jsonb, text) to authenticated;
grant execute on function public.gl_grn_cancel(bigint, bigint, text) to authenticated;
