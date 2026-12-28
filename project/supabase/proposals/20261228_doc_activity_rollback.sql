-- تراجع سجل نشاط المستندات: يزيل التريغرات والدوال والجدول (يُفقد السجل المخزَّن). لا يمس المستندات.
do $$
declare r record;
begin
  for r in select * from (values ('gl_sales_invoices'), ('gl_purchase_invoices'), ('gl_sales_quotations'), ('gl_purchase_orders'), ('gl_goods_receipts'), ('gl_delivery_notes'), ('gl_goods_issues')) v(tbl) loop
    if to_regclass('public.' || r.tbl) is not null then execute format('drop trigger if exists gl_doc_activity_trg on public.%I', r.tbl); end if;
  end loop;
end $$;
drop function if exists public.gl_doc_activity_note(bigint, text, bigint, text, text);
drop function if exists public.gl__doc_activity();
drop trigger if exists gl_doc_activity_no_change on public.gl_doc_activity;
drop table if exists public.gl_doc_activity;
drop function if exists public.gl__doc_activity_no_change();
drop function if exists public.gl__actor_name(uuid);
