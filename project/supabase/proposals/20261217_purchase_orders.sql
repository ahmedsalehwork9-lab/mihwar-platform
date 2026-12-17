-- مقترح (لم يُطبَّق): أوامر الشراء المحفوظة (gl_purchase_orders) — على نموذج gl_sales_quotations (نفس RLS وحجب «قراءة فقط»).
-- لا يمس أي جدول موجود. التراجع: ..._rollback.sql (يحذف الجدول الجديد فقط).
create table if not exists public.gl_purchase_orders (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id),
  branch_id bigint references public.shops(id),
  po_no integer not null,
  po_year integer not null,
  date date not null default current_date,
  expected_date date,
  party_id bigint references public.gl_parties(id),
  supplier_name text,
  items jsonb not null default '[]'::jsonb,
  subtotal numeric not null default 0,
  discount_amount numeric not null default 0,
  tax_rate numeric not null default 15,
  tax_amount numeric not null default 0,
  total numeric not null default 0,
  notes text,
  status text not null default 'draft',
  purchase_invoice_id bigint references public.gl_purchase_invoices(id),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint gl_purchase_orders_status_check check (status in ('draft','sent','received','cancelled')),
  constraint chk_po_amounts check (subtotal >= 0 and discount_amount >= 0 and tax_amount >= 0 and total >= 0),
  constraint chk_po_items check (jsonb_typeof(items) = 'array'),
  constraint gl_purchase_orders_no_uniq unique (organization_id, po_year, po_no)
);
create index if not exists gl_purchase_orders_org_date_idx on public.gl_purchase_orders (organization_id, date desc);
alter table public.gl_purchase_orders enable row level security;
create policy gl_purchase_orders_all on public.gl_purchase_orders for all
  using (organization_id in (select my_organizations())) with check (organization_id in (select my_organizations()));
create policy ro_block_ins on public.gl_purchase_orders as restrictive for insert with check (not is_read_only());
create policy ro_block_upd on public.gl_purchase_orders as restrictive for update using (not is_read_only()) with check (not is_read_only());
create policy ro_block_del on public.gl_purchase_orders as restrictive for delete using (not is_read_only());
