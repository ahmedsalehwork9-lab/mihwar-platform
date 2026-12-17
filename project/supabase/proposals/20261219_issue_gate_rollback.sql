drop trigger if exists trg_zz_issue_gate on public.gl_sales_invoices;
drop trigger if exists trg_zz_issue_gate on public.gl_sales_returns;
drop function if exists public.trg_issue_gate();
