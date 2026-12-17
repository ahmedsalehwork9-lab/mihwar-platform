-- مقترح (لم يُطبَّق): ربط سندات القبض (دفعات العملاء) بفواتير المبيعات الآجلة يدويًا.
-- جدول ربط جديد فقط + دالتان. لا يعدّل gl_sales_invoices ولا القيود ولا paid_amount؛ المتبقي = total − paid_amount − مجموع التخصيصات غير الملغاة.
-- الكتابة عبر الدوال فقط (security definer) مع تحقق كامل؛ الإلغاء «void» لا حذف. التراجع: ..._rollback.sql
create table if not exists public.gl_receipt_allocations (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id),
  entry_id bigint not null references public.gl_journal_entries(id),
  invoice_id bigint not null references public.gl_sales_invoices(id),
  party_id bigint not null references public.gl_parties(id),
  amount numeric not null,
  voided boolean not null default false,
  voided_at timestamptz,
  voided_by uuid,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint chk_receipt_alloc_amount check (amount > 0)
);
create index if not exists gl_receipt_alloc_entry_idx on public.gl_receipt_allocations (entry_id) where not voided;
create index if not exists gl_receipt_alloc_invoice_idx on public.gl_receipt_allocations (invoice_id) where not voided;
alter table public.gl_receipt_allocations enable row level security;
create policy gl_receipt_alloc_select on public.gl_receipt_allocations for select using (organization_id in (select my_organizations()));

create or replace function public.allocate_receipt(p_org bigint, p_entry bigint, p_invoice bigint, p_amount numeric)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_amt numeric := round(coalesce(p_amount, 0), 2);
  v_inv record; v_acc bigint; v_receipt numeric; v_used numeric; v_inv_used numeric; v_id bigint;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_org not in (select my_organizations()) then raise exception 'forbidden'; end if;
  if is_read_only() then raise exception 'read-only account'; end if;
  if v_amt <= 0 then raise exception 'amount must be positive'; end if;
  perform 1 from gl_journal_entries e where e.id = p_entry and e.organization_id = p_org and e.entry_type = 'receipt' and e.status = 'posted' and e.reversed_by is null for update;
  if not found then raise exception 'receipt entry not found or not postable'; end if;
  select i.id, i.party_id, i.total, i.paid_amount, i.status into v_inv from gl_sales_invoices i where i.id = p_invoice and i.organization_id = p_org for update;
  if not found then raise exception 'invoice not found'; end if;
  if v_inv.status is distinct from 'posted' then raise exception 'invoice not posted'; end if;
  if v_inv.party_id is null then raise exception 'invoice has no customer'; end if;
  select account_id into v_acc from gl_parties where id = v_inv.party_id and organization_id = p_org;
  if v_acc is null then raise exception 'customer has no account'; end if;
  select coalesce(sum(l.credit - l.debit), 0) into v_receipt from gl_journal_lines l where l.entry_id = p_entry and l.account_id = v_acc;
  if v_receipt <= 0 then raise exception 'receipt does not credit this customer'; end if;
  select coalesce(sum(a.amount), 0) into v_used from gl_receipt_allocations a where a.entry_id = p_entry and not a.voided;
  if v_amt > v_receipt - v_used + 0.005 then raise exception 'amount exceeds the unallocated part of the receipt'; end if;
  select coalesce(sum(a.amount), 0) into v_inv_used from gl_receipt_allocations a where a.invoice_id = p_invoice and not a.voided;
  if v_amt > coalesce(v_inv.total, 0) - coalesce(v_inv.paid_amount, 0) - v_inv_used + 0.005 then raise exception 'amount exceeds the invoice outstanding'; end if;
  insert into gl_receipt_allocations(organization_id, entry_id, invoice_id, party_id, amount) values (p_org, p_entry, p_invoice, v_inv.party_id, v_amt) returning id into v_id;
  return v_id;
end $$;

create or replace function public.void_receipt_allocation(p_alloc bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_org bigint;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select organization_id into v_org from gl_receipt_allocations where id = p_alloc and not voided for update;
  if v_org is null then raise exception 'allocation not found'; end if;
  if v_org not in (select my_organizations()) then raise exception 'forbidden'; end if;
  if is_read_only() then raise exception 'read-only account'; end if;
  update gl_receipt_allocations set voided = true, voided_at = now(), voided_by = auth.uid() where id = p_alloc;
end $$;
revoke all on function public.allocate_receipt(bigint, bigint, bigint, numeric) from public;
revoke all on function public.void_receipt_allocation(bigint) from public;
grant execute on function public.allocate_receipt(bigint, bigint, bigint, numeric) to authenticated;
grant execute on function public.void_receipt_allocation(bigint) to authenticated;
