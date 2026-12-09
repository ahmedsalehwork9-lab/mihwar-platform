-- =============================================================
-- مُطبَّق على قاعدة البيانات الحقيقية بتاريخ 2026-12-07 بموافقة المستخدم (migration: bank_group_match): المطابقة البنكية المجمّعة — عدة أسطر كشف مقابل سطر دفتر أو أكثر بشرط تساوي المجموعين.
-- • لا يعدّل أي قيد محاسبي. يضيف عمود match_group على أسطر الكشف وجدولًا لأسطر الدفتر المطابقة جماعيًا.
-- • المطابقة 1:1 القائمة تبقى كما هي؛ سطر الدفتر لا يُطابَق إلا مرة واحدة (فرديًا أو ضمن مجموعة).
-- • الكتابة عبر الدوال فقط (security definer) وبـ my_organizations. التنفيذ للمستخدمين authenticated فقط.
-- • التراجع: 20261207_bank_group_match_rollback.sql (يفك كل المجموعات ثم يزيل الإضافات).
-- =============================================================
alter table public.bank_statement_lines add column if not exists match_group uuid;
create index if not exists bsl_match_group on public.bank_statement_lines (match_group) where match_group is not null;

create table if not exists public.bank_match_group_gl (
  group_id uuid not null,
  organization_id bigint not null,
  statement_id bigint not null references public.bank_statements(id),
  gl_line_id bigint not null references public.gl_journal_lines(id),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  primary key (group_id, gl_line_id)
);
create unique index if not exists bmgg_gl_one on public.bank_match_group_gl (gl_line_id);
create index if not exists bmgg_statement on public.bank_match_group_gl (statement_id);
alter table public.bank_match_group_gl enable row level security;
drop policy if exists bmgg_select on public.bank_match_group_gl;
create policy bmgg_select on public.bank_match_group_gl for select to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()));

-- ---------- مطابقة مجمّعة ----------
create or replace function public.match_bank_group(p_org bigint, p_lines bigint[], p_gl bigint[])
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_uid uuid := auth.uid(); v_group uuid := gen_random_uuid(); v_stmt bigint; v_tr bigint; v_acc bigint; v_status text;
  v_nb int; v_ng int; v_sb numeric; v_sg numeric; v_cnt int;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  v_nb := coalesce(array_length(p_lines, 1), 0); v_ng := coalesce(array_length(p_gl, 1), 0);
  if v_nb = 0 or v_ng = 0 then raise exception 'Select lines on both sides' using errcode = '23514'; end if;
  if v_nb > 50 or v_ng > 50 then raise exception 'Too many lines (max 50 per side)' using errcode = '23514'; end if;
  if (select count(distinct x) from unnest(p_lines) x) <> v_nb or (select count(distinct x) from unnest(p_gl) x) <> v_ng then raise exception 'Duplicate lines' using errcode = '23514'; end if;
  -- أسطر الكشف: من كشف واحد مفتوح، غير مطابقة
  select count(*), min(l.statement_id), max(l.statement_id), coalesce(sum(l.amount), 0)
    into v_cnt, v_stmt, v_tr, v_sb
    from public.bank_statement_lines l where l.id = any(p_lines) and l.organization_id = p_org and l.matched_line_id is null and l.match_group is null;
  if v_cnt <> v_nb then raise exception 'Some statement lines are missing or already matched' using errcode = '23514'; end if;
  if v_stmt is distinct from v_tr then raise exception 'Lines belong to different statements' using errcode = '23514'; end if;
  select s.status, t.account_id into v_status, v_acc from public.bank_statements s join public.gl_treasuries t on t.id = s.treasury_id where s.id = v_stmt and s.organization_id = p_org for update of s;
  if not found then raise exception 'Statement not found' using errcode = '23514'; end if;
  if v_status = 'reconciled' then raise exception 'Statement is closed' using errcode = '23514'; end if;
  -- أسطر الدفتر: مُرحَّلة، على حساب الخزينة، غير مطابَقة
  select count(*), coalesce(sum(round(coalesce(jl.debit,0) - coalesce(jl.credit,0), 2)), 0) into v_cnt, v_sg
    from public.gl_journal_lines jl join public.gl_journal_entries e on e.id = jl.entry_id
   where jl.id = any(p_gl) and e.organization_id = p_org and e.status = 'posted' and jl.account_id = v_acc;
  if v_cnt <> v_ng then raise exception 'Some ledger lines are missing, not posted, or on a different account' using errcode = '23514'; end if;
  if exists (select 1 from public.bank_statement_lines where matched_line_id = any(p_gl)) or exists (select 1 from public.bank_match_group_gl where gl_line_id = any(p_gl)) then
    raise exception 'Ledger line already matched' using errcode = '23505'; end if;
  if round(v_sb, 2) <> round(v_sg, 2) then raise exception 'Amounts differ' using errcode = '23514'; end if;
  insert into public.bank_match_group_gl (group_id, organization_id, statement_id, gl_line_id) select v_group, p_org, v_stmt, x from unnest(p_gl) x;
  update public.bank_statement_lines set match_group = v_group, matched_by = v_uid, matched_at = now() where id = any(p_lines);
  return jsonb_build_object('ok', true, 'group_id', v_group);
end $function$;

-- ---------- فك مجموعة ----------
create or replace function public.unmatch_bank_group(p_org bigint, p_group uuid)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare v_uid uuid := auth.uid(); v_stmt bigint; v_status text;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  select l.statement_id into v_stmt from public.bank_statement_lines l where l.match_group = p_group and l.organization_id = p_org limit 1;
  if v_stmt is null then raise exception 'Group not found' using errcode = '23514'; end if;
  select s.status into v_status from public.bank_statements s where s.id = v_stmt for update;
  if v_status = 'reconciled' then raise exception 'Statement is closed' using errcode = '23514'; end if;
  update public.bank_statement_lines set match_group = null, matched_by = null, matched_at = null where match_group = p_group and organization_id = p_org;
  delete from public.bank_match_group_gl where group_id = p_group and organization_id = p_org;
  return jsonb_build_object('ok', true);
end $function$;

-- ---------- تحديث دالة المطابقة الفردية: لا تقبل سطر دفتر مطابَقًا ضمن مجموعة ----------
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
  if b.matched_line_id is not null or b.match_group is not null then raise exception 'Line already matched' using errcode = '23514'; end if;
  select * into t from public.gl_treasuries where id = b.treasury_id;
  select jl.id, jl.account_id, jl.debit, jl.credit, e.status, e.organization_id into g from public.gl_journal_lines jl
    join public.gl_journal_entries e on e.id = jl.entry_id where jl.id = p_gl_line;
  if not found or g.organization_id <> p_org then raise exception 'Ledger line not found' using errcode = '23514'; end if;
  if g.status <> 'posted' then raise exception 'Ledger entry is not posted' using errcode = '23514'; end if;
  if g.account_id <> t.account_id then raise exception 'Ledger line is on a different account' using errcode = '23514'; end if;
  if round(coalesce(g.debit,0) - coalesce(g.credit,0), 2) <> b.amount then raise exception 'Amounts differ' using errcode = '23514'; end if;
  if exists (select 1 from public.bank_match_group_gl where gl_line_id = p_gl_line) then raise exception 'Ledger line already matched' using errcode = '23505'; end if;
  update public.bank_statement_lines set matched_line_id = p_gl_line, matched_by = v_uid, matched_at = now() where id = p_line;
  return jsonb_build_object('ok', true);
exception when unique_violation then raise exception 'Ledger line already matched' using errcode = '23505';
end $function$;

-- ---------- تحديث حذف الكشف: لا يُحذف كشف فيه مطابقات مجمّعة ----------
create or replace function public.delete_bank_statement(p_org bigint, p_id bigint)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  if not exists (select 1 from public.bank_statements where id = p_id and organization_id = p_org) then raise exception 'Statement not found' using errcode = '23514'; end if;
  if exists (select 1 from public.bank_statement_lines where statement_id = p_id and (matched_line_id is not null or match_group is not null)) then
    raise exception 'Statement has matched lines; unmatch first' using errcode = '23514'; end if;
  delete from public.bank_statement_lines where statement_id = p_id;
  delete from public.bank_statements where id = p_id;
  return jsonb_build_object('ok', true);
end $function$;

revoke all on function public.match_bank_group(bigint, bigint[], bigint[]) from public, anon;
revoke all on function public.unmatch_bank_group(bigint, uuid) from public, anon;
grant execute on function public.match_bank_group(bigint, bigint[], bigint[]) to authenticated;
grant execute on function public.unmatch_bank_group(bigint, uuid) to authenticated;
