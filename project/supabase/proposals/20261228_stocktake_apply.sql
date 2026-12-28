-- اعتماد الجرد ذريًا: تعديل الأرصدة + حركات المخزون + القيد المحاسبي في معاملة واحدة (إما كلها أو لا شيء).
-- اليوم يتم الاعتماد من المتصفح على خطوات منفصلة فقد يتعدّل المخزون ويفشل القيد. هذه الدالة تحل ذلك.
-- لا جداول جديدة ولا تعديل على أي جدول. الواجهة تستعملها إن وُجدت وإلا ترجع للطريقة الحالية. التراجع: ..._rollback.sql.
-- p = {branch_id, date, no, reason, post_gl, inventory_account_id, counter_account_id, rows:[{product_id, actual}]}
create or replace function public.gl_stocktake_apply(p_org bigint, p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid(); v_branch bigint := nullif(p ->> 'branch_id', '')::bigint; v_date date := coalesce(nullif(p ->> 'date', '')::date, current_date);
  v_no text := nullif(btrim(coalesce(p ->> 'no', '')), ''); v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  v_post boolean := coalesce((p ->> 'post_gl')::boolean, false); v_inv bigint := nullif(p ->> 'inventory_account_id', '')::bigint; v_ctr bigint := nullif(p ->> 'counter_account_id', '')::bigint;
  v_wh bigint; r jsonb; pr record; v_actual numeric; v_delta numeric; v_surplus numeric := 0; v_short numeric := 0; v_val numeric;
  v_applied jsonb := '[]'::jsonb; v_failed jsonb := '[]'::jsonb; v_skipped int := 0; v_entry bigint; v_eno int; v_ey int;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  perform public.gl__assert_org(p_org);
  if public.is_read_only() then raise exception 'read-only account — حساب للقراءة فقط' using errcode = '42501'; end if;
  if not (public.is_admin() or public.has_perm('inventory', 'edit')) then raise exception 'no permission to apply a stock count — لا تملك صلاحية اعتماد الجرد' using errcode = '42501'; end if;
  if v_branch is null or not exists (select 1 from public.shops s where s.id = v_branch and s.organization_id = p_org) then raise exception 'branch required — الفرع مطلوب' using errcode = '23514'; end if;
  if not public.can_access_branch(v_branch::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  if v_no is null or v_reason is null then raise exception 'count number and reason are required — رقم الجرد والسبب مطلوبان' using errcode = '23514'; end if;
  if jsonb_typeof(p -> 'rows') is distinct from 'array' or jsonb_array_length(p -> 'rows') = 0 then raise exception 'No rows — لا توجد أصناف' using errcode = '23514'; end if;
  if jsonb_array_length(p -> 'rows') > 5000 then raise exception 'too many rows — عدد الأصناف كبير' using errcode = '23514'; end if;
  if v_post then
    if v_inv is null or v_ctr is null or v_inv = v_ctr
       or (select count(*) from public.gl_accounts a where a.id in (v_inv, v_ctr) and a.organization_id = p_org and not a.is_group and coalesce(a.is_active, true)) <> 2 then
      raise exception 'invalid adjustment accounts — حسابات التسوية غير صالحة' using errcode = '23514'; end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('stocktake:' || p_org || ':' || v_branch, 0));
  select w.id into v_wh from public.warehouses w where w.organization_id = p_org and w.branch_id = v_branch and w.is_active order by w.is_default desc, w.id limit 1;

  for r in select x from jsonb_array_elements(p -> 'rows') x loop
    v_actual := round(nullif(r ->> 'actual', '')::numeric, 3);
    if v_actual is null or v_actual < 0 then v_failed := v_failed || jsonb_build_object('id', nullif(r ->> 'product_id', '')::bigint, 'error', 'ERR_QTY_INVALID'); continue; end if;
    select pp.id, pp.product_name, pp.quantity, pp.price into pr from public.products pp where pp.id = nullif(r ->> 'product_id', '')::bigint and pp.shop_id = v_branch for update;
    if not found then v_failed := v_failed || jsonb_build_object('id', nullif(r ->> 'product_id', '')::bigint, 'error', 'ERR_NOT_IN_BRANCH'); continue; end if;
    v_delta := round(v_actual - coalesce(pr.quantity, 0), 3);
    if v_delta = 0 then v_skipped := v_skipped + 1; continue; end if;
    update public.products set quantity = v_actual where id = pr.id;
    insert into public.gl_stock_moves (organization_id, branch_id, warehouse_id, product_id, move_type, qty, unit_cost, ref_type, ref_id, notes, created_by)
      values (p_org, v_branch, v_wh, pr.id, 'adjust', v_delta, coalesce(pr.price, 0), 'stocktake', null, v_no || ': ' || v_reason, v_uid);
    v_val := round(v_delta * coalesce(pr.price, 0), 2);
    if v_delta > 0 then v_surplus := v_surplus + v_val; else v_short := v_short + abs(v_val); end if;
    v_applied := v_applied || jsonb_build_object('id', pr.id, 'name', pr.product_name, 'delta', v_delta, 'value', v_val);
  end loop;

  v_surplus := round(v_surplus, 2); v_short := round(v_short, 2);
  if v_post and (v_surplus > 0 or v_short > 0) then
    v_ey := extract(year from v_date)::integer;
    perform pg_advisory_xact_lock(hashtextextended('gl_entry_no:' || p_org || ':' || v_ey, 0));
    select coalesce(max(entry_no), 0) + 1 into v_eno from public.gl_journal_entries where organization_id = p_org and entry_year = v_ey;
    insert into public.gl_journal_entries (organization_id, entry_no, entry_year, date, description, branch_id, status, entry_type)
      values (p_org, v_eno, v_ey, v_date, 'تسوية جرد ' || v_no || ' — ' || v_reason, v_branch, 'draft', 'adjustment') returning id into v_entry;
    if v_surplus > 0 then
      insert into public.gl_journal_lines (entry_id, account_id, debit, credit, branch_id) values (v_entry, v_inv, v_surplus, 0, v_branch), (v_entry, v_ctr, 0, v_surplus, v_branch);
    end if;
    if v_short > 0 then
      insert into public.gl_journal_lines (entry_id, account_id, debit, credit, branch_id) values (v_entry, v_ctr, v_short, 0, v_branch), (v_entry, v_inv, 0, v_short, v_branch);
    end if;
    update public.gl_journal_entries set status = 'posted' where id = v_entry;
  end if;
  perform public.gl__audit(p_org, v_entry, 'stocktake_apply', null, jsonb_build_object('no', v_no, 'branch', v_branch, 'applied', jsonb_array_length(v_applied), 'skipped', v_skipped, 'failed', jsonb_array_length(v_failed)), v_reason);
  return jsonb_build_object('ok', true, 'applied', v_applied, 'failed', v_failed, 'skipped', v_skipped, 'entry_id', v_entry);
end $$;

revoke all on function public.gl_stocktake_apply(bigint, jsonb) from public, anon;
grant execute on function public.gl_stocktake_apply(bigint, jsonb) to authenticated;
