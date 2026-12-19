do $$ declare t text; begin
  foreach t in array array['gl_sales_invoices','gl_sales_quotations','gl_sales_returns','gl_purchase_invoices','gl_purchase_orders','gl_purchase_returns','gl_supplier_payments','products'] loop
    execute format('drop policy if exists perm_block_del on public.%I', t); end loop; end $$;
drop function if exists public.has_perm(text, text);
