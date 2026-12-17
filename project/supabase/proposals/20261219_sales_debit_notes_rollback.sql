-- ⚠ يحذف إشعارات المدين وقيودها يدويًا قبل التراجع إن وُجدت.
drop function if exists public.post_sales_debit_note(bigint, jsonb);
create or replace function public._entry_is_issued(p_entry bigint) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from gl_sales_invoices i where i.entry_id = p_entry and i.status = 'posted')
      or exists (select 1 from gl_sales_returns r where r.entry_id = p_entry and r.status = 'posted')
$$;
drop table if exists public.gl_sales_debit_notes;
drop table if exists public.gl_sales_debit_sequences;
