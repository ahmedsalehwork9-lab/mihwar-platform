-- =====================================================================
-- إنشاء عميل/مورد وصنف جديد بشكل مانع للتكرار (للعمل بلا إنترنت).
--  يستعمل offline_op_log القائم. فقط إضافة صفوف جديدة؛ لا تعديل ولا حذف لأي بيانات قائمة.
--  الرجوع: 20261130_offline_entities_rollback.sql
-- =====================================================================
create or replace function public.create_party_idem(p_org bigint, p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_key uuid := nullif(p->>'idempotency_key','')::uuid;
  v_branch bigint := nullif(p->>'branch_id','')::bigint;
  v_type text := coalesce(nullif(p->>'type',''),'customer');
  v_name text := nullif(trim(p->>'name'),'');
  v_acc bigint := nullif(p->>'account_id','')::bigint;
  v_old record; v_id bigint;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode='42501'; end if;
  if v_key is null then raise exception 'idempotency_key is required' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('create_party_idem:'||p_org||':'||v_key,0));
  select * into v_old from public.offline_op_log where organization_id=p_org and op_key=v_key;
  if found then return jsonb_build_object('ok',true,'duplicate',true,'id',v_old.ref_id); end if;
  if v_name is null then raise exception 'Name is required' using errcode='23514'; end if;
  if v_type not in ('customer','supplier') then raise exception 'Invalid party type' using errcode='23514'; end if;
  if v_branch is not null then
    if not exists (select 1 from public.shops s where s.id=v_branch and s.organization_id=p_org) then raise exception 'Branch does not belong to this organization' using errcode='23514'; end if;
    if not public.can_access_branch(v_branch::integer) then raise exception 'Branch access denied' using errcode='42501'; end if;
  end if;
  if v_acc is not null and not exists (select 1 from public.gl_accounts a where a.id=v_acc and a.organization_id=p_org) then raise exception 'Account is invalid for this organization' using errcode='23514'; end if;
  insert into public.gl_parties (organization_id, branch_id, type, name, account_id, credit_days, phone, address, tax_number, notes, is_active)
  values (p_org, v_branch, v_type, v_name, v_acc, greatest(coalesce(nullif(p->>'credit_days','')::int,0),0),
          nullif(trim(p->>'phone'),''), nullif(trim(p->>'address'),''), nullif(trim(p->>'tax_number'),''), nullif(trim(p->>'notes'),''), true)
  returning id into v_id;
  insert into public.offline_op_log (organization_id, op_key, kind, ref_id) values (p_org, v_key, 'party', v_id);
  return jsonb_build_object('ok',true,'duplicate',false,'id',v_id);
end;
$function$;

create or replace function public.create_product_idem(p_org bigint, p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_key uuid := nullif(p->>'idempotency_key','')::uuid;
  v_shop bigint := nullif(p->>'shop_id','')::bigint;
  v_code text := nullif(trim(p->>'product_code'),'');
  v_name text := nullif(trim(p->>'product_name'),'');
  v_wh bigint := nullif(p->>'warehouse_id','')::bigint;
  v_old record; v_id bigint;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode='42501'; end if;
  if v_key is null then raise exception 'idempotency_key is required' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('create_product_idem:'||p_org||':'||v_key,0));
  select * into v_old from public.offline_op_log where organization_id=p_org and op_key=v_key;
  if found then return jsonb_build_object('ok',true,'duplicate',true,'id',v_old.ref_id); end if;
  if v_code is null or v_name is null then raise exception 'Product code and name are required' using errcode='23514'; end if;
  if v_shop is null or not exists (select 1 from public.shops s where s.id=v_shop and s.organization_id=p_org) then raise exception 'Branch does not belong to this organization' using errcode='23514'; end if;
  if not public.can_access_branch(v_shop::integer) then raise exception 'Branch access denied' using errcode='42501'; end if;
  if v_wh is not null and not exists (select 1 from public.warehouses w where w.id=v_wh and w.organization_id=p_org) then raise exception 'Warehouse is invalid for this organization' using errcode='23514'; end if;
  insert into public.products (shop_id, organization_id, product_code, product_name, brand, model, barcode, quantity, price, selling_price, margin_percent, category, warehouse_id, attributes, visibility_scope)
  values (v_shop, p_org, v_code, v_name, nullif(trim(p->>'brand'),''), nullif(trim(p->>'model'),''), nullif(trim(p->>'barcode'),''),
          round(coalesce(nullif(p->>'quantity','')::numeric,0))::integer, coalesce(nullif(p->>'price','')::numeric,0), nullif(p->>'selling_price','')::numeric,
          nullif(p->>'margin_percent','')::numeric, nullif(trim(p->>'category'),''), v_wh, coalesce(p->'attributes','{}'::jsonb), 'public')
  returning id into v_id;
  insert into public.offline_op_log (organization_id, op_key, kind, ref_id) values (p_org, v_key, 'product', v_id);
  return jsonb_build_object('ok',true,'duplicate',false,'id',v_id);
end;
$function$;
revoke all on function public.create_party_idem(bigint,jsonb) from public, anon;
revoke all on function public.create_product_idem(bigint,jsonb) from public, anon;
grant execute on function public.create_party_idem(bigint,jsonb) to authenticated;
grant execute on function public.create_product_idem(bigint,jsonb) to authenticated;
