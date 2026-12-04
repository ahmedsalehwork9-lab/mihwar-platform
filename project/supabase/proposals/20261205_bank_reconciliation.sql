-- =============================================================
-- مقترح (غير مُطبَّق): التسوية البنكية — مطابقة كشف حساب البنك مع قيود الخزينة.
-- • لا يعدّل أي قيد محاسبي ولا جدول قائم: المطابقة جدول منفصل يشير إلى gl_journal_lines فقط.
-- • الكتابة عبر الدوال فقط (security definer) — لا سياسات insert/update/delete.
-- • قيد المطابقة: سطر الدفتر يُطابَق مرة واحدة فقط (فهرس فريد)، وبنفس مبلغه وإشارته، وعلى حساب الخزينة نفسها،
--   وقيده مُرحَّل.
-- • الحذف: كشف بلا أي مطابقة فقط (استيراد خاطئ). المطابقات والقيود لا تُحذف.
-- =============================================================
create table if not exists public.bank_statements (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id),
  treasury_id bigint not null references public.gl_treasuries(id),
  title text not null,
  period_from date, period_to date,
  opening_balance numeric(18,2) not null default 0,
  closing_balance numeric(18,2) not null default 0,
  status text not null default 'open' check (status in ('open','reconciled')),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  reconciled_by uuid, reconciled_at timestamptz
);
create index if not exists bs_org_treasury on public.bank_statements (organization_id, treasury_id);

create table if not exists public.bank_statement_lines (
  id bigint generated always as identity primary key,
  statement_id bigint not null references public.bank_statements(id),
  organization_id bigint not null,
  tx_date date not null,
  description text,
  reference text,
  amount numeric(18,2) not null check (amount <> 0),   -- موجب = إيداع (مدين للخزينة)، سالب = سحب (دائن)
  matched_line_id bigint references public.gl_journal_lines(id),
  matched_by uuid, matched_at timestamptz
);
create index if not exists bsl_statement on public.bank_statement_lines (statement_id);
create unique index if not exists bsl_one_match on public.bank_statement_lines (matched_line_id) where matched_line_id is not null;

alter table public.bank_statements enable row level security;
alter table public.bank_statement_lines enable row level security;
drop policy if exists bs_select on public.bank_statements;
create policy bs_select on public.bank_statements for select to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()));
drop policy if exists bsl_select on public.bank_statement_lines;
create policy bsl_select on public.bank_statement_lines for select to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()));

-- ---------- استيراد كشف ----------
-- p = {treasury_id, title, period_from, period_to, opening_balance, closing_balance, lines:[{date, description, reference, amount}]}
create or replace function public.import_bank_statement(p_org bigint, p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_uid uuid := auth.uid(); v_tr bigint := nullif(p->>'treasury_id','')::bigint; v_br bigint; v_id bigint; it jsonb; n integer := 0; v_amt numeric;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  select t.branch_id into v_br from public.gl_treasuries t where t.id = v_tr and t.organization_id = p_org;
  if not found then raise exception 'Treasury not found' using errcode = '23514'; end if;
  if v_br is not null and not public.can_access_branch(v_br::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  if jsonb_typeof(p->'lines') is distinct from 'array' or jsonb_array_length(p->'lines') = 0 then raise exception 'No lines' using errcode = '23514'; end if;
  if jsonb_array_length(p->'lines') > 5000 then raise exception 'Too many lines (max 5000)' using errcode = '23514'; end if;
  insert into public.bank_statements (organization_id, treasury_id, title, period_from, period_to, opening_balance, closing_balance)
  values (p_org, v_tr, coalesce(nullif(trim(p->>'title'),''), 'Statement'), nullif(p->>'period_from','')::date, nullif(p->>'period_to','')::date,
          coalesce(nullif(p->>'opening_balance','')::numeric,0), coalesce(nullif(p->>'closing_balance','')::numeric,0)) returning id into v_id;
  for it in select x from jsonb_array_elements(p->'lines') x loop
    v_amt := round(nullif(it->>'amount','')::numeric, 2);
    if v_amt is null or v_amt = 0 then continue; end if;
    insert into public.bank_statement_lines (statement_id, organization_id, tx_date, description, reference, amount)
    values (v_id, p_org, (it->>'date')::date, nullif(left(it->>'description',500),''), nullif(left(it->>'reference',120),''), v_amt);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'No valid lines' using errcode = '23514'; end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'lines', n);
end $function$;

-- ---------- مطابقة سطر ----------
create or replace function public.match_bank_line(p_org bigint, p_line bigint, p_gl_line bigint)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_uid uuid := auth.uid(); b record; g record; t record;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  select l.*, s.treasury_id, s.status into b from public.bank_statement_lines l join public.bank_statements s on s.id = l.statement_id
    where l.id = p_line and l.organization_id = p_org for update of l;
  if not found then raise exception 'Statement line not found' using errcode = '23514'; end if;
  if b.status = 'reconciled' then raise exception 'Statement is closed' using errcode = '23514'; end if;
  if b.matched_line_id is not null then raise exception 'Line already matched' using errcode = '23514'; end if;
  select * into t from public.gl_treasuries where id = b.treasury_id;
  select jl.id, jl.account_id, jl.debit, jl.credit, e.status, e.organization_id into g from public.gl_journal_lines jl
    join public.gl_journal_entries e on e.id = jl.entry_id where jl.id = p_gl_line;
  if not found or g.organization_id <> p_org then raise exception 'Ledger line not found' using errcode = '23514'; end if;
  if g.status <> 'posted' then raise exception 'Ledger entry is not posted' using errcode = '23514'; end if;
  if g.account_id <> t.account_id then raise exception 'Ledger line is on a different account' using errcode = '23514'; end if;
  if round(coalesce(g.debit,0) - coalesce(g.credit,0), 2) <> b.amount then raise exception 'Amounts differ' using errcode = '23514'; end if;
  update public.bank_statement_lines set matched_line_id = p_gl_line, matched_by = v_uid, matched_at = now() where id = p_line;
  return jsonb_build_object('ok', true);
exception when unique_violation then raise exception 'Ledger line already matched' using errcode = '23505';
end $function$;

create or replace function public.unmatch_bank_line(p_org bigint, p_line bigint)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare v_uid uuid := auth.uid(); b record;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  select l.id, s.status into b from public.bank_statement_lines l join public.bank_statements s on s.id = l.statement_id where l.id = p_line and l.organization_id = p_org for update of l;
  if not found then raise exception 'Statement line not found' using errcode = '23514'; end if;
  if b.status = 'reconciled' then raise exception 'Statement is closed' using errcode = '23514'; end if;
  update public.bank_statement_lines set matched_line_id = null, matched_by = null, matched_at = null where id = p_line;
  return jsonb_build_object('ok', true);
end $function$;

-- ---------- إغلاق/فتح الكشف ----------
create or replace function public.set_bank_statement_status(p_org bigint, p_id bigint, p_status text)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  if p_status not in ('open','reconciled') then raise exception 'Invalid status' using errcode = '23514'; end if;
  update public.bank_statements set status = p_status,
    reconciled_by = case when p_status = 'reconciled' then v_uid end, reconciled_at = case when p_status = 'reconciled' then now() end
   where id = p_id and organization_id = p_org;
  if not found then raise exception 'Statement not found' using errcode = '23514'; end if;
  return jsonb_build_object('ok', true);
end $function$;

-- ---------- حذف كشف بلا مطابقات (استيراد خاطئ) ----------
create or replace function public.delete_bank_statement(p_org bigint, p_id bigint)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  if not exists (select 1 from public.bank_statements where id = p_id and organization_id = p_org) then raise exception 'Statement not found' using errcode = '23514'; end if;
  if exists (select 1 from public.bank_statement_lines where statement_id = p_id and matched_line_id is not null) then
    raise exception 'Statement has matched lines; unmatch first' using errcode = '23514'; end if;
  delete from public.bank_statement_lines where statement_id = p_id;
  delete from public.bank_statements where id = p_id;
  return jsonb_build_object('ok', true);
end $function$;

revoke all on function public.import_bank_statement(bigint, jsonb) from public, anon;
revoke all on function public.match_bank_line(bigint, bigint, bigint) from public, anon;
revoke all on function public.unmatch_bank_line(bigint, bigint) from public, anon;
revoke all on function public.set_bank_statement_status(bigint, bigint, text) from public, anon;
revoke all on function public.delete_bank_statement(bigint, bigint) from public, anon;
grant execute on function public.import_bank_statement(bigint, jsonb) to authenticated;
grant execute on function public.match_bank_line(bigint, bigint, bigint) to authenticated;
grant execute on function public.unmatch_bank_line(bigint, bigint) to authenticated;
grant execute on function public.set_bank_statement_status(bigint, bigint, text) to authenticated;
grant execute on function public.delete_bank_statement(bigint, bigint) to authenticated;
