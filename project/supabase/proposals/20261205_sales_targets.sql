-- =============================================================
-- مقترح (غير مُطبَّق): أهداف المبيعات الشهرية ونسب العمولات للمناديب.
-- • جدول واحد جديد؛ لا يعدّل أي جدول/قيد قائم. العمولة تُحسب في الواجهة من الفواتير والمرتجعات (تقرير فقط، بلا قيود).
-- • الكتابة عبر دالتين فقط (حفظ/حذف). القراءة لأعضاء المنشأة.
-- • المندوب نص حر كما في الفاتورة (gl_sales_invoices.salesperson).
-- =============================================================
create table if not exists public.sales_targets (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id),
  branch_id bigint,                                  -- null = كل الفروع
  salesperson text not null,
  month date not null check (extract(day from month) = 1),
  target_amount numeric(18,2) not null default 0 check (target_amount >= 0),
  commission_pct numeric(6,3) not null default 0 check (commission_pct between 0 and 100),
  bonus_pct numeric(6,3) not null default 0 check (bonus_pct between 0 and 100),
  notes text,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists st_unique on public.sales_targets (organization_id, coalesce(branch_id, 0), lower(btrim(salesperson)), month);
create index if not exists st_org_month on public.sales_targets (organization_id, month);

alter table public.sales_targets enable row level security;
drop policy if exists st_select on public.sales_targets;
create policy st_select on public.sales_targets for select to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()));

-- p = {id?, branch_id?, salesperson, month, target_amount, commission_pct, bonus_pct, notes}
create or replace function public.save_sales_target(p_org bigint, p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_uid uuid := auth.uid(); v_id bigint := nullif(p->>'id','')::bigint; v_br bigint := nullif(p->>'branch_id','')::bigint;
  v_name text := btrim(coalesce(p->>'salesperson','')); v_month date := date_trunc('month', (p->>'month')::date)::date;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  if v_name = '' then raise exception 'Salesperson required' using errcode = '23514'; end if;
  if v_br is not null then
    if not exists (select 1 from public.shops s where s.id = v_br and s.organization_id = p_org) then raise exception 'Branch does not belong to the organization' using errcode = '23514'; end if;
    if not public.can_access_branch(v_br::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  end if;
  if v_id is null then
    insert into public.sales_targets (organization_id, branch_id, salesperson, month, target_amount, commission_pct, bonus_pct, notes)
    values (p_org, v_br, v_name, v_month, coalesce(nullif(p->>'target_amount','')::numeric,0), coalesce(nullif(p->>'commission_pct','')::numeric,0), coalesce(nullif(p->>'bonus_pct','')::numeric,0), nullif(btrim(coalesce(p->>'notes','')),''))
    returning id into v_id;
  else
    update public.sales_targets set branch_id = v_br, salesperson = v_name, month = v_month, target_amount = coalesce(nullif(p->>'target_amount','')::numeric,0),
      commission_pct = coalesce(nullif(p->>'commission_pct','')::numeric,0), bonus_pct = coalesce(nullif(p->>'bonus_pct','')::numeric,0), notes = nullif(btrim(coalesce(p->>'notes','')),''), updated_at = now()
     where id = v_id and organization_id = p_org;
    if not found then raise exception 'Target not found' using errcode = '23514'; end if;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
exception when unique_violation then raise exception 'A target for this salesperson, branch and month already exists' using errcode = '23505';
end $function$;

create or replace function public.delete_sales_target(p_org bigint, p_id bigint)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  delete from public.sales_targets where id = p_id and organization_id = p_org;
  if not found then raise exception 'Target not found' using errcode = '23514'; end if;
  return jsonb_build_object('ok', true);
end $function$;

revoke all on function public.save_sales_target(bigint, jsonb) from public, anon;
revoke all on function public.delete_sales_target(bigint, bigint) from public, anon;
grant execute on function public.save_sales_target(bigint, jsonb) to authenticated;
grant execute on function public.delete_sales_target(bigint, bigint) to authenticated;
