-- تراجع كامل عن عزل الفروع (20261223160000_branch_scope). لا يمس أي بيانات.
do $$
declare t text;
begin
  foreach t in array array[
    'gl_sales_invoices','gl_sales_invoice_drafts','gl_sales_returns','gl_sales_quotations','gl_sales_debit_notes','gl_delivery_notes',
    'gl_purchase_invoices','gl_purchase_orders','gl_purchase_returns','gl_landed_costs','gl_supplier_payments',
    'gl_pos_shifts','gl_pos_parked','gl_treasuries','gl_stock_moves','warehouses','gl_journal_entries','gl_journal_lines'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists branch_scope on public.%I', t);
      execute format('drop trigger if exists trg_branch_scope on public.%I', t);
    end if;
  end loop;
end $$;
drop function if exists public.enforce_branch_scope();
drop function if exists public.branch_in_scope(bigint);
drop function if exists public.my_branch_scope();
