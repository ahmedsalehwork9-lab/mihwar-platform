-- =============================================================
-- مقترح: سجل المناديب (sales_reps). جدول جديد + دالتا حفظ/تفعيل. لا يعدّل أي جدول أو دالة قائمة.
-- • الربط بالفواتير والأهداف بالاسم (gl_sales_invoices.salesperson / sales_targets.salesperson) دون تعديل الفواتير التاريخية.
-- • الاسم فريد داخل المنشأة (بلا حساسية لحالة الأحرف/الفراغات) ولا يُعدَّل بعد الإنشاء؛ يُوقَف المندوب بدل حذفه.
-- • تعبئة أولية: أسماء المناديب الموجودة فعلًا في الفواتير والأهداف تُضاف للسجل (إدراج فقط).
-- =============================================================
create table if not exists public.sales_reps (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id),
  name text not null check (btrim(name) <> ''),
  phone text,
  branch_id bigint,                                  -- null = كل الفروع
  default_commission_pct numeric(6,3) not null default 0 check (default_commission_pct between 0 and 100),
  active boolean not null default true,
  notes text,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists sr_unique_name on public.sales_reps (organization_id, lower(btrim(name)));
create index if not exists sr_org on public.sales_reps (organization_id, active);

alter table public.sales_reps enable row level security;
drop policy if exists sr_select on public.sales_reps;
create policy sr_select on public.sales_reps for select to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()));

-- p = {id?, name, phone, branch_id, default_commission_pct, notes}
create or replace function public.save_sales_rep(p_org bigint, p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_uid uuid := auth.uid(); v_id bigint := nullif(p->>'id','')::bigint; v_br bigint := nullif(p->>'branch_id','')::bigint;
  v_name text := btrim(coalesce(p->>'name','')); v_pct numeric := coalesce(nullif(p->>'default_commission_pct','')::numeric, 0);
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  if v_name = '' then raise exception 'Name required' using errcode = '23514'; end if;
  if v_pct < 0 or v_pct > 100 then raise exception 'Invalid commission' using errcode = '23514'; end if;
  if v_br is not null then
    if not exists (select 1 from public.shops s where s.id = v_br and s.organization_id = p_org) then raise exception 'Branch does not belong to the organization' using errcode = '23514'; end if;
    if not public.can_access_branch(v_br::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  end if;
  if v_id is null then
    insert into public.sales_reps (organization_id, name, phone, branch_id, default_commission_pct, notes)
    values (p_org, v_name, nullif(btrim(coalesce(p->>'phone','')),''), v_br, v_pct, nullif(btrim(coalesce(p->>'notes','')),''))
    returning id into v_id;
  else
    -- الاسم لا يتغيّر (الربط بالفواتير بالاسم)
    update public.sales_reps set phone = nullif(btrim(coalesce(p->>'phone','')),''), branch_id = v_br, default_commission_pct = v_pct,
      notes = nullif(btrim(coalesce(p->>'notes','')),''), updated_at = now()
     where id = v_id and organization_id = p_org;
    if not found then raise exception 'Salesperson not found' using errcode = '23514'; end if;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'name', v_name);
exception when unique_violation then raise exception 'A salesperson with this name already exists' using errcode = '23505';
end $function$;

create or replace function public.set_sales_rep_active(p_org bigint, p_id bigint, p_active boolean)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  update public.sales_reps set active = coalesce(p_active, true), updated_at = now() where id = p_id and organization_id = p_org;
  if not found then raise exception 'Salesperson not found' using errcode = '23514'; end if;
  return jsonb_build_object('ok', true);
end $function$;

revoke all on function public.save_sales_rep(bigint, jsonb) from public, anon;
revoke all on function public.set_sales_rep_active(bigint, bigint, boolean) from public, anon;
grant execute on function public.save_sales_rep(bigint, jsonb) to authenticated;
grant execute on function public.set_sales_rep_active(bigint, bigint, boolean) to authenticated;

-- تعبئة أولية من الأسماء الموجودة (إدراج فقط؛ أول كتابة لكل اسم تُعتمد)
insert into public.sales_reps (organization_id, name)
select organization_id, min(btrim(salesperson)) from (
  select organization_id, salesperson from public.gl_sales_invoices where salesperson is not null and btrim(salesperson) <> ''
  union all
  select organization_id, salesperson from public.sales_targets where btrim(salesperson) <> ''
) x group by organization_id, lower(btrim(salesperson))
on conflict do nothing;
