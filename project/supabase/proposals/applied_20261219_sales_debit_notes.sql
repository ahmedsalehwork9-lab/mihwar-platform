-- مقترح (لم يُطبَّق): إشعار مدين للمبيعات (Debit Note) مرتبط بفاتورة صادرة — لزيادة قيمتها (تصحيح سعر/كمية أو رسوم إضافية).
-- مثل المرتجع (الإشعار الدائن): جدول + ترقيم مستقل + دالة ذرّية تنشئ القيد والمستند معًا. لا يُحذف ولا يُعدَّل بعد الإصدار (نفس قفل الفواتير).
-- القيد: من ح/ العميل (أو الخزنة نقدًا) = إيراد + ضريبة مخرجات. التراجع: ..._rollback.sql
create table if not exists public.gl_sales_debit_notes (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id),
  branch_id bigint,
  debit_no bigint not null,
  debit_year integer not null,
  date date not null,
  original_invoice_id bigint not null references public.gl_sales_invoices(id) on delete cascade,
  original_invoice_no bigint not null,
  original_invoice_year integer not null,
  party_id bigint,
  customer_name text,
  subtotal numeric not null default 0,
  tax_amount numeric not null default 0,
  total numeric not null default 0,
  items jsonb not null default '[]'::jsonb,
  reason text not null,
  mode text not null,
  cash_account_id bigint,
  entry_id bigint,
  status text not null default 'posted',
  idempotency_key uuid,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  issued_at timestamptz,
  issue_snapshot jsonb,
  constraint chk_debit_total check (total > 0 and subtotal > 0 and tax_amount >= 0),
  constraint chk_debit_reason check (length(trim(reason)) >= 3),
  constraint chk_debit_mode check (mode in ('cash','credit')),
  constraint uq_debit_no unique (organization_id, debit_year, debit_no),
  constraint uq_debit_idem unique (organization_id, idempotency_key)
);
create index if not exists gl_debit_notes_invoice_idx on public.gl_sales_debit_notes (original_invoice_id);
create table if not exists public.gl_sales_debit_sequences (
  organization_id bigint not null, debit_year integer not null, last_no bigint not null default 0,
  primary key (organization_id, debit_year)
);
alter table public.gl_sales_debit_notes enable row level security;
alter table public.gl_sales_debit_sequences enable row level security;
create policy gl_debit_notes_select on public.gl_sales_debit_notes for select using (organization_id in (select my_organizations()));
-- لا سياسة كتابة: الإنشاء عبر الدالة فقط (security definer).
revoke insert, update, delete on public.gl_sales_debit_notes from anon, authenticated;
revoke all on public.gl_sales_debit_sequences from anon, authenticated;

-- نفس ختم الإصدار وقفل المستند المطبّقين على الفواتير والمرتجعات
drop trigger if exists trg_issue_stamp on public.gl_sales_debit_notes;
create trigger trg_issue_stamp before insert on public.gl_sales_debit_notes for each row execute function public.trg_issue_stamp();
drop trigger if exists trg_lock_issued_doc on public.gl_sales_debit_notes;
create trigger trg_lock_issued_doc before update or delete on public.gl_sales_debit_notes for each row execute function public.trg_lock_issued_doc();
do $$ begin
  if to_regprocedure('public.trg_issue_gate()') is not null then
    drop trigger if exists trg_zz_issue_gate on public.gl_sales_debit_notes;
    create trigger trg_zz_issue_gate before insert on public.gl_sales_debit_notes for each row execute function public.trg_issue_gate();
  end if;
end $$;

-- قيد الإشعار المرحَّل محمي كقيد فاتورة/مرتجع
create or replace function public._entry_is_issued(p_entry bigint) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from gl_sales_invoices i where i.entry_id = p_entry and i.status = 'posted')
      or exists (select 1 from gl_sales_returns r where r.entry_id = p_entry and r.status = 'posted')
      or exists (select 1 from gl_sales_debit_notes d where d.entry_id = p_entry and d.status = 'posted')
$$;
revoke all on function public._entry_is_issued(bigint) from public, anon, authenticated;

create or replace function public.post_sales_debit_note(p_org bigint, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_key uuid := nullif(p->>'idempotency_key','')::uuid;
  v_invid bigint := nullif(p->>'original_invoice_id','')::bigint;
  v_date date := (p->>'date')::date;
  v_mode text := coalesce(nullif(p->>'mode',''), 'credit');
  v_cash bigint := nullif(p->>'cash_account_id','')::bigint;
  v_rev bigint := nullif(p->>'revenue_account_id','')::bigint;
  v_taxacc bigint := nullif(p->>'tax_account_id','')::bigint;
  v_reason text := nullif(trim(p->>'reason'),'');
  v_inv record; v_old record; it jsonb; v_q numeric; v_up numeric; v_cacc bigint; v_chk bigint;
  v_out jsonb := '[]'::jsonb; v_sub numeric := 0; v_tax numeric; v_total numeric;
  v_year int; v_no bigint; v_eno int; v_entry bigint; v_id bigint;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode='42501'; end if;
  if public.is_read_only() then raise exception 'read-only account' using errcode='42501'; end if;
  if v_key is null then raise exception 'idempotency_key is required' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('post_sales_debit_note:'||p_org||':'||v_key,0));
  select id, debit_no, debit_year, entry_id into v_old from public.gl_sales_debit_notes where organization_id=p_org and idempotency_key=v_key;
  if found then return jsonb_build_object('ok',true,'duplicate',true,'id',v_old.id,'debit_no',v_old.debit_no,'debit_year',v_old.debit_year,'entry_id',v_old.entry_id); end if;
  if v_date is null or extract(year from v_date) not between 2000 and 2200 then raise exception 'Invalid date' using errcode='22007'; end if;
  if v_reason is null or length(v_reason) < 3 then raise exception 'Reason is required' using errcode='23514'; end if;
  if v_mode not in ('cash','credit') then raise exception 'Invalid mode' using errcode='23514'; end if;
  select * into v_inv from public.gl_sales_invoices where id=v_invid and organization_id=p_org;
  if not found then raise exception 'Original invoice not found' using errcode='23514'; end if;
  if v_inv.status is distinct from 'posted' then raise exception 'Original invoice is not issued' using errcode='23514'; end if;
  if v_inv.branch_id is null or not public.can_access_branch(v_inv.branch_id::integer) then raise exception 'Branch access denied' using errcode='42501'; end if;
  if v_date < v_inv.date then raise exception 'Debit note date is before the invoice date' using errcode='23514'; end if;
  if coalesce(p->'items','[]'::jsonb)='[]'::jsonb then raise exception 'Items are required' using errcode='23514'; end if;
  for it in select * from jsonb_array_elements(p->'items') loop
    v_q := coalesce((it->>'qty')::numeric,0); v_up := coalesce((it->>'unit_price')::numeric,0);
    if v_q <= 0 or v_up <= 0 or coalesce(trim(it->>'description'),'') = '' then raise exception 'Invalid line' using errcode='23514'; end if;
    v_out := v_out || jsonb_build_object('description',trim(it->>'description'),'qty',v_q,'unit_price',v_up,'line_total',round(v_q*v_up,2));
    v_sub := v_sub + round(v_q*v_up,2);
  end loop;
  v_tax := round(v_sub*coalesce(v_inv.tax_rate,0)/100,2); v_total := round(v_sub+v_tax,2);
  if v_total <= 0 then raise exception 'Total must be positive' using errcode='23514'; end if;
  if v_mode='cash' then
    if v_cash is null then raise exception 'Cash account is required' using errcode='23514'; end if;
  else
    select account_id into v_cacc from public.gl_parties where id=v_inv.party_id and organization_id=p_org;
    if v_cacc is null then raise exception 'Customer has no receivable account' using errcode='23514'; end if;
  end if;
  if v_rev is null then raise exception 'Revenue account is required' using errcode='23514'; end if;
  if v_tax>0 and v_taxacc is null then v_taxacc := public.resolve_account(p_org, v_inv.branch_id, 'output_vat'); end if;
  if v_tax>0 and v_taxacc is null then raise exception 'Output VAT account is required' using errcode='23514'; end if;
  for v_chk in select x from unnest(array[v_rev, case when v_tax>0 then v_taxacc end, case when v_mode='cash' then v_cash else v_cacc end]) x where x is not null loop
    if not exists (select 1 from public.gl_accounts a where a.id=v_chk and a.organization_id=p_org and not a.is_group and a.is_active) then
      raise exception 'Account % is invalid for this organization', v_chk using errcode='23514'; end if;
  end loop;

  v_year := extract(year from v_date)::int;
  insert into public.gl_sales_debit_sequences(organization_id, debit_year, last_no) values (p_org, v_year, 1)
    on conflict (organization_id, debit_year) do update set last_no = public.gl_sales_debit_sequences.last_no + 1 returning last_no into v_no;
  perform pg_advisory_xact_lock(hashtextextended('gl_entry_no:'||p_org||':'||v_year,0));
  select coalesce(max(entry_no),0)+1 into v_eno from public.gl_journal_entries where organization_id=p_org and entry_year=v_year;
  insert into public.gl_journal_entries (organization_id,entry_no,entry_year,date,description,branch_id,status,entry_type,notes)
  values (p_org,v_eno,v_year,v_date,'إشعار مدين مبيعات DN-'||v_year||'-'||lpad(v_no::text,4,'0')||' — فاتورة '||v_inv.invoice_no||'/'||v_inv.invoice_year,v_inv.branch_id,'draft','sales_debit_note',v_reason)
  returning id into v_entry;
  if v_mode='cash' then insert into public.gl_journal_lines (entry_id,account_id,debit,credit,branch_id) values (v_entry,v_cash,v_total,0,v_inv.branch_id);
  else insert into public.gl_journal_lines (entry_id,account_id,debit,credit,branch_id,party_id) values (v_entry,v_cacc,v_total,0,v_inv.branch_id,v_inv.party_id); end if;
  insert into public.gl_journal_lines (entry_id,account_id,debit,credit,branch_id) values (v_entry,v_rev,0,v_sub,v_inv.branch_id);
  if v_tax>0 then insert into public.gl_journal_lines (entry_id,account_id,debit,credit,branch_id) values (v_entry,v_taxacc,0,v_tax,v_inv.branch_id); end if;
  update public.gl_journal_entries set status='posted' where id=v_entry;
  insert into public.gl_sales_debit_notes (organization_id,branch_id,debit_no,debit_year,date,original_invoice_id,original_invoice_no,original_invoice_year,party_id,customer_name,
     subtotal,tax_amount,total,items,reason,mode,cash_account_id,entry_id,status,idempotency_key)
  values (p_org,v_inv.branch_id,v_no,v_year,v_date,v_invid,v_inv.invoice_no,v_inv.invoice_year,v_inv.party_id,v_inv.customer_name,v_sub,v_tax,v_total,v_out,v_reason,v_mode,
     case when v_mode='cash' then v_cash end,v_entry,'posted',v_key) returning id into v_id;
  return jsonb_build_object('ok',true,'duplicate',false,'id',v_id,'debit_no',v_no,'debit_year',v_year,'entry_id',v_entry,'subtotal',v_sub,'tax',v_tax,'total',v_total);
end $$;
revoke all on function public.post_sales_debit_note(bigint, jsonb) from public, anon;
grant execute on function public.post_sales_debit_note(bigint, jsonb) to authenticated;
