-- =============================================================
-- مقترح (غير مُطبَّق): أقساط فواتير المبيعات — متابعة فقط (لا قيود محاسبية، ولا سند قبض تلقائي).
-- • خطة واحدة نشطة لكل فاتورة. الأقساط والدفعات جداول جديدة؛ لا تمسّ الفاتورة ولا القيود.
-- • الكتابة عبر الدوال فقط (إنشاء خطة / تسجيل دفعة / إلغاء دفعة / إلغاء خطة).
-- • إلغاء الخطة مسموح فقط إن لم تُسجَّل عليها دفعات؛ ويُلغى تسجيل الدفعة (لا حذف) مع بقاء أثره بالسجل.
-- =============================================================
create table if not exists public.installment_plans (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id),
  branch_id bigint,
  invoice_id bigint not null references public.gl_sales_invoices(id),
  party_id bigint,
  customer_name text,
  total_amount numeric(18,2) not null check (total_amount > 0),
  status text not null default 'active' check (status in ('active','cancelled')),
  notes text,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), cancelled_at timestamptz
);
create unique index if not exists ip_one_active on public.installment_plans (invoice_id) where status = 'active';
create index if not exists ip_org on public.installment_plans (organization_id, status);

create table if not exists public.installments (
  id bigint generated always as identity primary key,
  plan_id bigint not null references public.installment_plans(id),
  organization_id bigint not null,
  seq integer not null,
  due_date date not null,
  amount numeric(18,2) not null check (amount > 0),
  paid_amount numeric(18,2) not null default 0 check (paid_amount >= 0),
  unique (plan_id, seq),
  check (paid_amount <= amount)
);
create index if not exists inst_org_due on public.installments (organization_id, due_date);

create table if not exists public.installment_payments (
  id bigint generated always as identity primary key,
  installment_id bigint not null references public.installments(id),
  organization_id bigint not null,
  amount numeric(18,2) not null check (amount > 0),
  paid_date date not null,
  note text,
  voided boolean not null default false,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  voided_by uuid, voided_at timestamptz
);
create index if not exists ipay_inst on public.installment_payments (installment_id);

alter table public.installment_plans enable row level security;
alter table public.installments enable row level security;
alter table public.installment_payments enable row level security;
drop policy if exists ip_select on public.installment_plans;
create policy ip_select on public.installment_plans for select to authenticated using (public.is_admin() or organization_id in (select public.my_organizations()));
drop policy if exists inst_select on public.installments;
create policy inst_select on public.installments for select to authenticated using (public.is_admin() or organization_id in (select public.my_organizations()));
drop policy if exists ipay_select on public.installment_payments;
create policy ipay_select on public.installment_payments for select to authenticated using (public.is_admin() or organization_id in (select public.my_organizations()));

-- p = {invoice_id, notes, items:[{seq, due, amount}]}
create or replace function public.create_installment_plan(p_org bigint, p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_uid uuid := auth.uid(); v_inv record; v_plan bigint; it jsonb; v_sum numeric := 0; v_n integer := 0; v_amt numeric; v_seen integer[] := '{}'; v_seq integer;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  select id, organization_id, branch_id, party_id, customer_name, total, coalesce(paid_amount,0) paid, status into v_inv
    from public.gl_sales_invoices where id = nullif(p->>'invoice_id','')::bigint and organization_id = p_org;
  if not found then raise exception 'Invoice not found' using errcode = '23514'; end if;
  if v_inv.status <> 'posted' then raise exception 'Invoice is not posted' using errcode = '23514'; end if;
  if v_inv.branch_id is not null and not public.can_access_branch(v_inv.branch_id::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') = 0 or jsonb_array_length(p->'items') > 120 then raise exception 'Invalid installments' using errcode = '23514'; end if;
  for it in select x from jsonb_array_elements(p->'items') x loop
    v_amt := round(nullif(it->>'amount','')::numeric, 2); v_seq := nullif(it->>'seq','')::integer;
    if v_amt is null or v_amt <= 0 or v_seq is null or v_seq = any(v_seen) or (it->>'due') is null then raise exception 'Invalid installment line' using errcode = '23514'; end if;
    v_seen := v_seen || v_seq; v_sum := v_sum + v_amt;
  end loop;
  if v_sum > v_inv.total - v_inv.paid + 0.005 then raise exception 'Installments exceed the invoice outstanding balance' using errcode = '23514'; end if;
  insert into public.installment_plans (organization_id, branch_id, invoice_id, party_id, customer_name, total_amount, notes)
  values (p_org, v_inv.branch_id, v_inv.id, v_inv.party_id, v_inv.customer_name, round(v_sum,2), nullif(btrim(coalesce(p->>'notes','')),'')) returning id into v_plan;
  for it in select x from jsonb_array_elements(p->'items') x loop
    insert into public.installments (plan_id, organization_id, seq, due_date, amount) values (v_plan, p_org, (it->>'seq')::integer, (it->>'due')::date, round((it->>'amount')::numeric,2)); v_n := v_n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'id', v_plan, 'installments', v_n);
exception when unique_violation then raise exception 'This invoice already has an active installment plan' using errcode = '23505';
end $function$;

create or replace function public.record_installment_payment(p_org bigint, p_installment bigint, p_amount numeric, p_date date, p_note text default null)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare v_uid uuid := auth.uid(); i record; v_amt numeric := round(coalesce(p_amount,0), 2);
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  select i2.*, pl.status plan_status, pl.branch_id into i from public.installments i2 join public.installment_plans pl on pl.id = i2.plan_id
    where i2.id = p_installment and i2.organization_id = p_org for update of i2;
  if not found then raise exception 'Installment not found' using errcode = '23514'; end if;
  if i.plan_status <> 'active' then raise exception 'Plan is cancelled' using errcode = '23514'; end if;
  if i.branch_id is not null and not public.can_access_branch(i.branch_id::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  if v_amt <= 0 or p_date is null then raise exception 'Invalid payment' using errcode = '23514'; end if;
  if v_amt > i.amount - i.paid_amount then raise exception 'Amount exceeds the remaining balance' using errcode = '23514'; end if;
  insert into public.installment_payments (installment_id, organization_id, amount, paid_date, note) values (p_installment, p_org, v_amt, p_date, nullif(btrim(coalesce(p_note,'')),''));
  update public.installments set paid_amount = paid_amount + v_amt where id = p_installment;
  return jsonb_build_object('ok', true);
end $function$;

create or replace function public.void_installment_payment(p_org bigint, p_payment bigint)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare v_uid uuid := auth.uid(); pay record; v_br bigint;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  select * into pay from public.installment_payments where id = p_payment and organization_id = p_org for update;
  if not found then raise exception 'Payment not found' using errcode = '23514'; end if;
  if pay.voided then raise exception 'Payment already voided' using errcode = '23514'; end if;
  select pl.branch_id into v_br from public.installments i join public.installment_plans pl on pl.id = i.plan_id where i.id = pay.installment_id;
  if v_br is not null and not public.can_access_branch(v_br::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  update public.installment_payments set voided = true, voided_by = v_uid, voided_at = now() where id = p_payment;
  update public.installments set paid_amount = greatest(0, paid_amount - pay.amount) where id = pay.installment_id;
  return jsonb_build_object('ok', true);
end $function$;

create or replace function public.cancel_installment_plan(p_org bigint, p_plan bigint)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare v_uid uuid := auth.uid(); v_br bigint;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  select branch_id into v_br from public.installment_plans where id = p_plan and organization_id = p_org and status = 'active' for update;
  if not found then raise exception 'Active plan not found' using errcode = '23514'; end if;
  if v_br is not null and not public.can_access_branch(v_br::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  if exists (select 1 from public.installments where plan_id = p_plan and paid_amount > 0) then raise exception 'Plan has payments; void them first' using errcode = '23514'; end if;
  update public.installment_plans set status = 'cancelled', cancelled_at = now() where id = p_plan;
  return jsonb_build_object('ok', true);
end $function$;

revoke all on function public.create_installment_plan(bigint, jsonb) from public, anon;
revoke all on function public.record_installment_payment(bigint, bigint, numeric, date, text) from public, anon;
revoke all on function public.void_installment_payment(bigint, bigint) from public, anon;
revoke all on function public.cancel_installment_plan(bigint, bigint) from public, anon;
grant execute on function public.create_installment_plan(bigint, jsonb) to authenticated;
grant execute on function public.record_installment_payment(bigint, bigint, numeric, date, text) to authenticated;
grant execute on function public.void_installment_payment(bigint, bigint) to authenticated;
grant execute on function public.cancel_installment_plan(bigint, bigint) to authenticated;
