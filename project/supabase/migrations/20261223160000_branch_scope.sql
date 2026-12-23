-- =====================================================================
-- عزل الفروع لموظف الفرع (20261223160000_branch_scope)
-- موظف الفرع = دور employee، وليس مالكًا لمنشأة، وليس عضو مجموعة (organization_members)، وليس مدير منصة.
-- هؤلاء يرون ويكتبون بيانات فروعهم فقط (user_branches + profiles.store_id).
-- المدير والمالك وموظف المجموعة وبقية الأدوار: بلا تقييد (السلوك الحالي كما هو).
--
-- الآلية (قابلة للتراجع بالكامل: sql/branch_scope_rollback.sql):
--  1) سياسة RESTRICTIVE باسم branch_scope فوق السياسات الحالية (لا تُعدَّل أي سياسة قائمة).
--  2) مشغّل BEFORE INSERT/UPDATE يمنع الكتابة على فرع خارج النطاق حتى عبر دوال الترحيل SECURITY DEFINER
--     (التي تتجاوز RLS). auth.uid() يبقى هو المستخدم المتصل داخل هذه الدوال.
-- لا يغيّر أي بيانات. العملاء والموردون (gl_parties) والحسابات (gl_accounts) خارج النطاق عمدًا (على مستوى المنشأة).
-- القيود التي بلا فرع (opening/general…) تبقى مرئية لغير المقيَّدين فقط.
-- =====================================================================

create or replace function public.my_branch_scope()
returns bigint[]
language sql stable security definer
set search_path to 'public'
as $$
  select case
    when auth.uid() is null then null                                                       -- نظام/خدمة
    when coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false) then null
    when (select p.role from public.profiles p where p.id = auth.uid()) is distinct from 'employee' then null
    when exists (select 1 from public.shops s where s.owner_id = auth.uid()) then null      -- مالك
    when exists (select 1 from public.organization_members m where m.user_id = auth.uid()) then null  -- موظف مجموعة
    else coalesce((
      select array_agg(distinct b) from (
        select ub.branch_id::bigint as b from public.user_branches ub where ub.user_id = auth.uid()
        union
        select p.store_id::bigint from public.profiles p where p.id = auth.uid() and p.store_id is not null
      ) x), '{}'::bigint[])
  end
$$;

create or replace function public.branch_in_scope(p_branch bigint)
returns boolean
language sql stable security definer
set search_path to 'public'
as $$
  select s is null or (p_branch is not null and p_branch = any(s)) from (select public.my_branch_scope() as s) q
$$;

create or replace function public.enforce_branch_scope()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare s bigint[];
begin
  s := public.my_branch_scope();
  if s is not null and new.branch_id is not null and not (new.branch_id = any(s)) then
    raise exception 'branch_out_of_scope: لا تملك صلاحية العمل على هذا الفرع' using errcode = '42501';
  end if;
  return new;
end
$$;

grant execute on function public.my_branch_scope() to authenticated;
grant execute on function public.branch_in_scope(bigint) to authenticated;

do $$
declare
  t text;
  pol_tables text[] := array[
    'gl_sales_invoices','gl_sales_invoice_drafts','gl_sales_returns','gl_sales_quotations','gl_sales_debit_notes','gl_delivery_notes',
    'gl_purchase_invoices','gl_purchase_orders','gl_purchase_returns','gl_landed_costs','gl_supplier_payments',
    'gl_pos_shifts','gl_pos_parked','gl_treasuries','gl_stock_moves','warehouses','gl_journal_entries','gl_journal_lines'];
  trg_tables text[] := array[
    'gl_sales_invoices','gl_sales_invoice_drafts','gl_sales_returns','gl_sales_quotations','gl_sales_debit_notes','gl_delivery_notes',
    'gl_purchase_invoices','gl_purchase_orders','gl_purchase_returns','gl_landed_costs','gl_supplier_payments',
    'gl_pos_shifts','gl_pos_parked','gl_journal_entries'];
begin
  foreach t in array pol_tables loop
    if to_regclass('public.' || t) is null then raise notice 'skip policy %: table missing', t; continue; end if;
    execute format('drop policy if exists branch_scope on public.%I', t);
    execute format($f$create policy branch_scope on public.%I as restrictive for all to authenticated
      using ((select public.my_branch_scope()) is null or branch_id = any (((select public.my_branch_scope()))::bigint[]))
      with check ((select public.my_branch_scope()) is null or branch_id is null or branch_id = any (((select public.my_branch_scope()))::bigint[]))$f$, t);
  end loop;
  foreach t in array trg_tables loop
    if to_regclass('public.' || t) is null then raise notice 'skip trigger %: table missing', t; continue; end if;
    execute format('drop trigger if exists trg_branch_scope on public.%I', t);
    execute format('create trigger trg_branch_scope before insert or update of branch_id on public.%I for each row execute function public.enforce_branch_scope()', t);
  end loop;
end $$;
