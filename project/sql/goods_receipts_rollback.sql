-- تراجع استلام البضاعة: يحذف الدالتين والجدول الجديدين فقط (يضيع سجل الاستلام؛ لا أثر على أوامر الشراء أو الفواتير أو المخزون).
drop function if exists public.gl_grn_create(bigint, bigint, date, jsonb, text);
drop function if exists public.gl_grn_cancel(bigint, bigint, text);
drop table if exists public.gl_goods_receipts;
