-- =============================================================
-- مُطبَّق على قاعدة البيانات الحقيقية بتاريخ 2026-12-05 (migration discount_rules) بموافقة صريحة من المستخدم.
-- • جدول واحد جديد؛ لا يعدّل أي جدول أو قيد قائم. الخصم يُطبَّق في الكاشير كخصم فاتورة عادي (بلا قيود جديدة).
-- • الأصناف بكود الصنف (product_code) لأن معرّف الصنف يختلف بين الفروع.
-- • الكتابة عبر دالتين فقط (حفظ/حذف). القراءة لأعضاء المنشأة (الكاشير يقرأ القواعد الفعّالة).
-- =============================================================
create table if not exists public.discount_rules (
  id bigint generated always as identity primary key,
  organization_id bigint not null references public.organizations(id),
  branch_id bigint,                                   -- null = كل الفروع
  name text not null,
  kind text not null check (kind in ('item_qty','bundle','invoice_pct')),
  product_codes text[] not null default '{}',
  min_qty numeric(18,3) not null default 1 check (min_qty >= 0),
  min_total numeric(18,2) not null default 0 check (min_total >= 0),
  discount_pct numeric(6,3) not null default 0 check (discount_pct between 0 and 100),
  discount_amount numeric(18,2) not null default 0 check (discount_amount >= 0),
  starts_on date, ends_on date,
  active boolean not null default true,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create index if not exists dr_org on public.discount_rules (organization_id, active);

alter table public.discount_rules enable row level security;
drop policy if exists dr_select on public.discount_rules;
create policy dr_select on public.discount_rules for select to authenticated
  using (public.is_admin() or organization_id in (select public.my_organizations()));

-- p = {id?, branch_id?, name, kind, product_codes[], min_qty, min_total, discount_pct, discount_amount, starts_on?, ends_on?, active}
create or replace function public.save_discount_rule(p_org bigint, p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_uid uuid := auth.uid(); v_id bigint := nullif(p->>'id','')::bigint; v_br bigint := nullif(p->>'branch_id','')::bigint;
  v_name text := btrim(coalesce(p->>'name','')); v_kind text := p->>'kind';
  v_codes text[] := coalesce(array(select btrim(x) from jsonb_array_elements_text(coalesce(p->'product_codes','[]'::jsonb)) x where btrim(x) <> ''), '{}');
  v_pct numeric := coalesce(nullif(p->>'discount_pct','')::numeric, 0); v_amt numeric := coalesce(nullif(p->>'discount_amount','')::numeric, 0);
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  if v_name = '' then raise exception 'Name required' using errcode = '23514'; end if;
  if v_kind not in ('item_qty','bundle','invoice_pct') then raise exception 'Invalid kind' using errcode = '23514'; end if;
  if v_kind = 'item_qty' and array_length(v_codes,1) is distinct from 1 then raise exception 'One item code required' using errcode = '23514'; end if;
  if v_kind = 'bundle' and coalesce(array_length(v_codes,1),0) < 2 then raise exception 'Bundle needs two items' using errcode = '23514'; end if;
  if v_br is not null then
    if not exists (select 1 from public.shops s where s.id = v_br and s.organization_id = p_org) then raise exception 'Branch does not belong to the organization' using errcode = '23514'; end if;
    if not public.can_access_branch(v_br::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  elsif not (public.is_admin() or exists (select 1 from public.organizations o where o.id = p_org and o.owner_id = v_uid)) then
    -- قاعدة لكل الفروع: للإدارة/المالك فقط
    raise exception 'Organization-wide rule requires admin' using errcode = '42501';
  end if;
  if v_id is null then
    insert into public.discount_rules (organization_id, branch_id, name, kind, product_codes, min_qty, min_total, discount_pct, discount_amount, starts_on, ends_on, active)
    values (p_org, v_br, v_name, v_kind, v_codes, coalesce(nullif(p->>'min_qty','')::numeric,1), coalesce(nullif(p->>'min_total','')::numeric,0), v_pct, v_amt,
            nullif(p->>'starts_on','')::date, nullif(p->>'ends_on','')::date, coalesce(nullif(p->>'active','')::boolean, true)) returning id into v_id;
  else
    update public.discount_rules set branch_id = v_br, name = v_name, kind = v_kind, product_codes = v_codes,
      min_qty = coalesce(nullif(p->>'min_qty','')::numeric,1), min_total = coalesce(nullif(p->>'min_total','')::numeric,0), discount_pct = v_pct, discount_amount = v_amt,
      starts_on = nullif(p->>'starts_on','')::date, ends_on = nullif(p->>'ends_on','')::date, active = coalesce(nullif(p->>'active','')::boolean, true), updated_at = now()
    where id = v_id and organization_id = p_org;
    if not found then raise exception 'Rule not found' using errcode = 'P0002'; end if;
  end if;
  return jsonb_build_object('id', v_id);
end $function$;

create or replace function public.delete_discount_rule(p_org bigint, p_id bigint)
 returns void language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  delete from public.discount_rules where id = p_id and organization_id = p_org;
end $function$;

revoke all on function public.save_discount_rule(bigint, jsonb) from public, anon;
revoke all on function public.delete_discount_rule(bigint, bigint) from public, anon;
grant execute on function public.save_discount_rule(bigint, jsonb) to authenticated;
grant execute on function public.delete_discount_rule(bigint, bigint) to authenticated;
