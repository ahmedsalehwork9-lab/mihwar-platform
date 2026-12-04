-- =============================================================
-- مقترح (غير مُطبَّق): تأكيد الكمية المستلمة فعليًا في التحويل بين الفروع.
-- • عمود received_qty لكل سطر وعمود received_total للتحويل (إضافة أعمدة فقط).
-- • receive_branch_transfer صار يقبل p_received = [{item_id, qty}] (اختياري؛ الافتراضي كامل الكمية المرسلة).
-- • الكمية الناقصة تعود لرصيد الفرع المرسِل بحركة transfer_return_in، والقيد (مدين مخزون المستلم / دائن مخزون المرسل) بقيمة المستلم فعليًا فقط.
-- • الدالة القديمة (معاملان) تُستبدل بدالة بثلاثة معاملات ثالثها اختياري، فتبقى الاستدعاءات القديمة تعمل.
-- لا يمسّ أي تحويل قائم: التحويلات المستلمة سابقًا تبقى received_qty = null.
-- =============================================================
alter table public.branch_stock_transfer_items add column if not exists received_qty numeric(18,3);
alter table public.branch_stock_transfers add column if not exists received_total numeric(18,2);
drop function if exists public.receive_branch_transfer(bigint, bigint);
create or replace function public.receive_branch_transfer(p_org bigint, p_id bigint, p_received jsonb default null)
 returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_uid uuid := auth.uid(); t record; it record; d record; v_dest bigint; v_newcost numeric;
  v_ia_from bigint; v_ia_to bigint; v_recv numeric; v_short numeric; v_rows jsonb := coalesce(p_received, '[]'::jsonb); v_year integer; v_eno integer; v_entry bigint; v_total numeric := 0;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_org is null or not (p_org in (select public.my_organizations())) then raise exception 'Organization access denied' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('bst_recv:' || p_org || ':' || p_id, 0));
  select * into t from public.branch_stock_transfers where id = p_id and organization_id = p_org for update;
  if not found then raise exception 'Transfer not found' using errcode = '23514'; end if;
  if t.status = 'received' then return jsonb_build_object('ok', true, 'duplicate', true, 'entry_id', t.entry_id); end if;
  if t.status <> 'sent' then raise exception 'Transfer is not awaiting receipt' using errcode = '23514'; end if;
  if not public.can_access_branch(t.to_branch::integer) then raise exception 'Branch access denied' using errcode = '42501'; end if;
  select coalesce(w.inventory_account_id, public.resolve_account(p_org, t.from_branch, 'inventory')) into v_ia_from from public.warehouses w where w.id = t.from_warehouse;
  select coalesce(w.inventory_account_id, public.resolve_account(p_org, t.to_branch, 'inventory')) into v_ia_to from public.warehouses w where w.id = t.to_warehouse;
  if v_ia_from is null or v_ia_to is null then raise exception 'Inventory account mapping is missing' using errcode = '23514'; end if;
  for it in select * from public.branch_stock_transfer_items where transfer_id = p_id order by id loop
    -- الكمية المستلمة فعليًا: من p_received (item_id, qty) أو كامل الكمية المرسلة عند عدم تحديدها
    select nullif(x->>'qty','')::numeric into v_recv from jsonb_array_elements(v_rows) x where (x->>'item_id')::bigint = it.id limit 1;
    if v_recv is null then v_recv := it.qty; end if;
    if v_recv < 0 or v_recv > it.qty then raise exception 'Received quantity must be between 0 and the sent quantity' using errcode = '23514'; end if;
    v_short := it.qty - v_recv;
    update public.branch_stock_transfer_items set received_qty = v_recv where id = it.id;
    -- النقص يعود لرصيد الفرع المرسِل (حركة transfer_return_in)
    if v_short > 0 then
      update public.products set quantity = coalesce(quantity,0) + v_short where id = it.product_id;
      insert into public.gl_stock_moves (organization_id, branch_id, warehouse_id, product_id, move_type, qty, unit_cost, ref_type, ref_id, notes, created_by)
        values (p_org, t.from_branch, t.from_warehouse, it.product_id, 'transfer_return_in', v_short, it.unit_cost, 'branch_stock_transfers', p_id, null, v_uid);
    end if;
    if v_recv = 0 then continue; end if;
    select pp.id, pp.quantity, pp.price into d from public.products pp
      where pp.shop_id = t.to_branch and pp.product_code = it.product_code and it.product_code is not null limit 1 for update;
    if found then
      v_dest := d.id;
      v_newcost := case when coalesce(d.quantity,0) + v_recv > 0
        then round((coalesce(d.quantity,0) * coalesce(d.price,0) + v_recv * it.unit_cost) / (coalesce(d.quantity,0) + v_recv), 4) else it.unit_cost end;
      update public.products set quantity = coalesce(quantity,0) + v_recv, price = v_newcost where id = v_dest;
    else
      -- صنف جديد بنفس الكود والاسم (كمية 0 ثم تُضاف الكمية)
      insert into public.products (shop_id, product_code, product_name, quantity, price, warehouse_id)
        values (t.to_branch, it.product_code, it.product_name, 0, it.unit_cost, t.to_warehouse) returning id into v_dest;
      update public.products set quantity = v_recv where id = v_dest;
    end if;
    update public.branch_stock_transfer_items set dest_product_id = v_dest where id = it.id;
    insert into public.gl_stock_moves (organization_id, branch_id, warehouse_id, product_id, move_type, qty, unit_cost, ref_type, ref_id, notes, created_by)
      values (p_org, t.to_branch, t.to_warehouse, v_dest, 'transfer_in', v_recv, it.unit_cost, 'branch_stock_transfers', p_id, null, v_uid);
    v_total := v_total + round(v_recv * it.unit_cost, 2);
  end loop;
  v_total := round(v_total, 2);
  if v_total > 0 then
    v_year := extract(year from now())::integer;
    perform pg_advisory_xact_lock(hashtextextended('gl_entry_no:' || p_org || ':' || v_year, 0));
    select coalesce(max(entry_no),0)+1 into v_eno from public.gl_journal_entries where organization_id = p_org and entry_year = v_year;
    insert into public.gl_journal_entries (organization_id, entry_no, entry_year, date, description, branch_id, status, entry_type, notes)
      values (p_org, v_eno, v_year, current_date, 'تحويل مخزني رقم ' || t.transfer_no || '/' || t.transfer_year, t.to_branch, 'draft', 'stock_transfer', t.notes) returning id into v_entry;
    insert into public.gl_journal_lines (entry_id, account_id, debit, credit, branch_id) values (v_entry, v_ia_to, v_total, 0, t.to_branch);
    insert into public.gl_journal_lines (entry_id, account_id, debit, credit, branch_id) values (v_entry, v_ia_from, 0, v_total, t.from_branch);
    update public.gl_journal_entries set status = 'posted' where id = v_entry;
  end if;
  update public.branch_stock_transfers set status = 'received', received_by = v_uid, received_at = now(), entry_id = v_entry, received_total = v_total where id = p_id;
  return jsonb_build_object('ok', true, 'duplicate', false, 'entry_id', v_entry, 'total_cost', v_total);
end; $function$;


grant execute on function public.receive_branch_transfer(bigint, bigint, jsonb) to authenticated;
