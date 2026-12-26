-- =============================================================
-- الموازنات التقديرية (مقابل الفعلي): مبلغ مقدّر لكل (سنة، حساب، فرع أو موحّد، شهر).
--  * جدول ودالة جديدان فقط: لا أثر على القيود ولا الأرصدة ولا ترحيلها؛ التقرير يقرأ الفعلي من الدفتر الحالي.
--  * القراءة لأعضاء المنشأة (RLS)؛ الكتابة الوحيدة عبر gl_budget_save (مدير أو صلاحية accounting/edit)، وتُسجَّل في سجل التدقيق.
--  * branch_id = NULL يعني موازنة موحّدة للمنشأة. الخلية بمبلغ 0 أو null تُحذف.
-- =============================================================
create table if not exists public.gl_budgets (
  id bigserial primary key,
  organization_id bigint not null,
  fiscal_year int not null check (fiscal_year between 2000 and 2100),
  account_id bigint not null,
  branch_id bigint,
  month smallint not null check (month between 1 and 12),
  amount numeric(16, 2) not null check (abs(amount) < 10000000000000),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create unique index if not exists gl_budgets_uq on public.gl_budgets (organization_id, fiscal_year, account_id, (coalesce(branch_id, 0)), month);
create index if not exists gl_budgets_org_year on public.gl_budgets (organization_id, fiscal_year);

alter table public.gl_budgets enable row level security;
drop policy if exists gl_budgets_sel on public.gl_budgets;
create policy gl_budgets_sel on public.gl_budgets for select to authenticated
  using (organization_id in (select public.my_organizations()));
revoke all on public.gl_budgets from anon, authenticated;
grant select on public.gl_budgets to authenticated;
revoke all on sequence public.gl_budgets_id_seq from anon, authenticated;

-- حفظ خلايا الموازنة: p_rows = [{account_id, branch_id|null, month, amount}] (حتى 6000 خلية)
create or replace function public.gl_budget_save(p_org bigint, p_year int, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare cnt int; saved int := 0; removed int := 0;
begin
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  if not (public.is_admin() or public.has_perm('accounting', 'edit')) then
    raise exception 'no permission to edit budgets — لا تملك صلاحية تعديل الموازنات' using errcode = '42501';
  end if;
  if p_year is null or p_year < 2000 or p_year > 2100 then raise exception 'invalid year — سنة غير صالحة'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception 'rows must be an array — الخلايا مطلوبة'; end if;
  cnt := jsonb_array_length(p_rows);
  if cnt < 1 then raise exception 'nothing to save — لا توجد خلايا للحفظ'; end if;
  if cnt > 6000 then raise exception 'too many cells (max 6000) — الحد الأقصى 6000 خلية'; end if;

  drop table if exists pg_temp._bud_src;
  create temporary table _bud_src on commit drop as
    select (e ->> 'account_id')::bigint as a, nullif(e ->> 'branch_id', '')::bigint as b, (e ->> 'month')::int as m, round((nullif(e ->> 'amount', ''))::numeric, 2) as amt
    from jsonb_array_elements(p_rows) e;

  if exists (select 1 from _bud_src where a is null or m is null or m < 1 or m > 12 or (amt is not null and abs(amt) >= 10000000000000)) then
    raise exception 'invalid cell — خلية غير صالحة';
  end if;
  if exists (select 1 from _bud_src group by a, coalesce(b, 0), m having count(*) > 1) then
    raise exception 'duplicate cells — خلايا مكررة';
  end if;
  if exists (select 1 from _bud_src s where not exists (select 1 from public.gl_accounts x where x.id = s.a and x.organization_id = p_org and not coalesce(x.is_group, false))) then
    raise exception 'an account is not a postable account of this company — حساب غير تفصيلي أو لا يتبع المنشأة' using errcode = '42501';
  end if;
  if exists (select 1 from _bud_src s where s.b is not null and not exists (select 1 from public.shops sh where sh.id = s.b and sh.organization_id = p_org)) then
    raise exception 'a branch does not belong to this company — فرع لا يتبع المنشأة' using errcode = '42501';
  end if;

  delete from public.gl_budgets g using _bud_src s
    where g.organization_id = p_org and g.fiscal_year = p_year and g.account_id = s.a and coalesce(g.branch_id, 0) = coalesce(s.b, 0) and g.month = s.m;
  get diagnostics removed = row_count;
  insert into public.gl_budgets(organization_id, fiscal_year, account_id, branch_id, month, amount, updated_by)
    select p_org, p_year, a, b, m, amt, auth.uid() from _bud_src where amt is not null and amt <> 0;
  get diagnostics saved = row_count;
  perform public.gl__audit(p_org, null, 'budget_save', jsonb_build_object('year', p_year, 'replaced', removed), jsonb_build_object('year', p_year, 'cells', cnt, 'saved', saved), null);
  return jsonb_build_object('year', p_year, 'cells', cnt, 'saved', saved);
end $$;

revoke all on function public.gl_budget_save(bigint, int, jsonb) from public, anon;
grant execute on function public.gl_budget_save(bigint, int, jsonb) to authenticated;
